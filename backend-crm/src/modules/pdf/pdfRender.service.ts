import type { ApprovalModule } from '../approvals/approval.constants.js';
import { assertApproved } from '../approvals/approval.engine.js';
import { createHash } from 'node:crypto';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { companySettingsService } from '../company-settings/companySettings.service.js';
import { formatDay, type DisplayFormats } from '../company-formats/core/displayFormats.js';
import { loadFileNameFormat } from '../document-series/documentFileNames.setting.js';
import { financialYearLabel } from '../document-series/documentSeries.service.js';
import { buildFileName, FILE_NAME_DOCUMENT_INFO } from '../document-series/file-names/fileNames.js';
import type { ContextBuildInput, PdfModuleAdapter, RecordMeta } from './contexts/contextTypes.js';
import { collectDocumentAssetKeys, collectRecordAssetKeys, DOCUMENT_VERSION, pdfInfoOf, showRulesOf, withIssuerBranding, type PdfDocument } from './document/index.js';
import { showRuleEvaluator } from './showRules.js';
import { finishPdf } from './finishPdf.js';
import { letterheadOf } from './letterhead.js';
import { businessNow, businessToday } from '../../validators/notInPast.js';
import { buildPdfRenderInput } from './document.js';
import { buildFieldRegistry, loadCustomFieldMeta, type PdfCustomFields } from './fieldRegistry.js';
import { PDF_MODULE_ADAPTERS } from './moduleAdapters.js';
import type { PdfContext, PdfFieldDefinition, PdfModule } from './pdf.types.js';
import { pdfAssetService } from './pdfAsset.service.js';
import { assertDocumentValid, documentOf, pdfTemplateService } from './pdfTemplate.service.js';
import { contextQuerySchema, previewBodySchema } from './pdfTemplate.validator.js';
import { getPdfRenderer } from './renderer/puppeteerRenderer.js';

/**
 * Template + record → PDF. Steps: resolve template → (cache lookup) → context → renderDocument (header / body /
 * footer HTML) → wrap → Chromium → (cache store) → audit.
 */

export interface RenderedPdf {
    buffer: Buffer;
    fileName: string;
}

/** `attachment; filename="QT-1_acme.pdf"; filename*=UTF-8''QT-1_acme.pdf` */
export function contentDisposition(disposition: 'inline' | 'attachment', fileName: string): string {
    const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/["\\;]/g, '_');
    return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

const sha256 = (value: string) => createHash('sha256').update(value).digest('hex');

/**
 * Redis key of a rendered PDF: `pdf:{MODULE}:{sha256}` of everything the bytes depend on (template version, record
 * version, custom fields, company formats), so a change to any of them misses the cache instead of serving old bytes.
 */
export function pdfCacheKey(module: PdfModule, parts: readonly unknown[]): string {
    return `pdf:${module}:${sha256(JSON.stringify(parts))}`;
}

/**
 * Image key of the company logo (Admin › Company Details, ORG-01) in a document rendered without a logo of its own. Not
 * a valid asset key (`:`), so it never meets an uploaded one.
 */
export const COMPANY_LOGO_ASSET_KEY = 'company:logo';

/**
 * The document as it is printed: one without a logo of its own (Document settings) takes the company logo, when one is
 * uploaded. Returns the document unchanged otherwise.
 */
export function withCompanyLogo(document: PdfDocument, companyLogoDataUri: string): PdfDocument {
    if (document.theme.logoAssetKey || !companyLogoDataUri) return document;
    return { ...document, theme: { ...document.theme, logoAssetKey: COMPANY_LOGO_ASSET_KEY } };
}

/** Context input + the data: URIs of every image the document uses (the company logo under COMPANY_LOGO_ASSET_KEY). */
async function prepareInput(module: PdfModule, document: PdfDocument, user: AuthUser, customFields: PdfCustomFields, formats: DisplayFormats, companyLogoDataUri: string) {
    const keys = collectDocumentAssetKeys(document).filter((key) => key !== COMPANY_LOGO_ASSET_KEY);
    const assets: Record<string, string> = keys.length ? await pdfAssetService.loadDataUris(keys) : {};
    if (companyLogoDataUri) assets[COMPANY_LOGO_ASSET_KEY] = companyLogoDataUri;
    const input: ContextBuildInput = {
        registry: buildFieldRegistry(module, customFields),
        theme: document.theme,
        logoDataUri: document.theme.logoAssetKey ? (assets[document.theme.logoAssetKey] ?? '') : '',
        customFields: customFields.record,
        productCustomFields: customFields.product,
        generatedBy: user.username,
        timeZone: ENV.BUSINESS_TIMEZONE,
        formats,
    };
    return { input, assets };
}

/**
 * `fileTitle`: the record's file name (without `.pdf`), the PDF's title when the template sets none (CRM-578); a
 * preview on sample data has none and is titled "Preview".
 */
async function renderToPdf(module: PdfModule, document: PdfDocument, context: PdfContext, fields: readonly PdfFieldDefinition[], documentAssets: Record<string, string>, fileTitle: string | null, meta: { templateId: string; recordId?: string }): Promise<Buffer> {
    // Images the record picks (its sales person's signature, CRM-428) load once the context says which.
    const recordKeys = collectRecordAssetKeys(document, context).filter((key) => !(key in documentAssets));
    const assets = recordKeys.length ? { ...documentAssets, ...(await pdfAssetService.loadDataUris(recordKeys)) } : documentAssets;
    const assetSrc = (key: string) => assets[key] ?? null;
    const info = pdfInfoOf(document, module, context, fileTitle ?? undefined);
    const pdf = await getPdfRenderer().renderPdf({ ...buildPdfRenderInput(document, context, assetSrc, info.title ?? 'Preview', showRuleEvaluator(context, fields)), meta });
    return finishPdf(pdf, { letterhead: letterheadOf(document, assetSrc), info });
}

/**
 * The name (without `.pdf`) a record's file is saved under: the admin's File names pattern for its kind of document
 * (Admin › Document Series › File names, CRM-572) with the record's values, the template's name, today's date in the
 * company date format and its financial year. The same name for a download, a print and an email attachment.
 */
export async function recordFileBaseName(adapter: Pick<PdfModuleAdapter, 'fileNameDocument'>, meta: Pick<RecordMeta, 'fileName'>, templateName: string, formats: DisplayFormats): Promise<string> {
    const document = adapter.fileNameDocument;
    const [format, fy] = await Promise.all([loadFileNameFormat(document), financialYearLabel(new Date())]);
    return buildFileName(document, format, {
        ...meta.fileName,
        document: FILE_NAME_DOCUMENT_INFO[document].label,
        template: templateName,
        date: formatDay(businessToday(), formats),
        fy,
    });
}

/** The template a record prints with (the one asked for, else its preferred / the module's first active) and its meta. */
async function resolveRecordPrint(params: { module: PdfModule; recordId: string; templateId?: string; user: AuthUser; adapter: PdfModuleAdapter }) {
    // Printing is an action on the record: only someone who may edit it prints (CRM-489).
    const metaRead = params.adapter.loadRecordMeta(params.recordId, params.user, 'edit');
    const [row, meta] = await Promise.all([
        params.templateId
            ? pdfTemplateService.resolveTemplate(params.module, params.templateId)
            : metaRead.then((m) => pdfTemplateService.resolveTemplate(params.module, undefined, m.preferredTemplateIds)),
        metaRead,
    ]);
    return { row, meta };
}

// ─── Redis cache (optional, fail-open) ──────────────────────────────────────────

async function cacheGet(key: string): Promise<Buffer | null> {
    if (ENV.PDF.CACHE_TTL_SECONDS === 0 || !isRedisReady()) return null;
    try {
        return await redis.getBuffer(key);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'PDF cache read failed');
        return null;
    }
}

async function cacheSet(key: string, buffer: Buffer): Promise<void> {
    if (ENV.PDF.CACHE_TTL_SECONDS === 0 || !isRedisReady()) return;
    try {
        await redis.set(key, buffer, 'EX', ENV.PDF.CACHE_TTL_SECONDS);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'PDF cache write failed');
    }
}

/** The CRM module of each PDF module, for its approval hold. */
const APPROVAL_MODULE_OF_PDF: Readonly<Record<PdfModule, ApprovalModule>> = {
    QUOTATION: 'quotations',
    CONTRACT: 'contracts',
    OPPORTUNITY: 'opportunities',
    LEAD: 'leads',
    ORGANIZATION: 'organizations',
    CONTACT: 'contacts',
    TICKET: 'tickets',
    DEVELOPMENT_PROJECT: 'development-projects',
};

export const pdfRenderService = {
    /** A record's PDF with one of `module`'s templates. */
    async renderRecordPdf(params: { module: PdfModule; recordId: string; templateId?: string; user: AuthUser }): Promise<RenderedPdf> {
        const { module, recordId, user } = params;
        // A record that isn't approved prints only once it is, when its approval process holds the PDF (AUT-03, CRM-653).
        await assertApproved(APPROVAL_MODULE_OF_PDF[module], recordId, 'pdf');
        const adapter = PDF_MODULE_ADAPTERS[module];
        const [{ row, meta }, customFields, formats, companyLogo] = await Promise.all([
            resolveRecordPrint({ ...params, adapter }),
            loadCustomFieldMeta(module),
            companyFormatsService.load(),
            companySettingsService.logoDataUri(),
        ]);
        const document = withCompanyLogo(withIssuerBranding(documentOf(row), meta.branding), companyLogo.dataUri);
        const baseName = await recordFileBaseName(adapter, meta, row.name, formats);
        const fileName = `${baseName}.pdf`;

        // The published version (CRM-366: saving a draft or renaming doesn't change what prints) and the document schema.
        const cacheKey = pdfCacheKey(module, [
            row.id,
            row.publishedVersionNo,
            DOCUMENT_VERSION,
            recordId,
            meta.updatedAt.toISOString(),
            [customFields.record, customFields.product].map((list) => list.map((c) => `${c.fieldKey}:${c.label}:${c.fieldType}`)),
            formats,
            companyLogo.version,
            meta.branding ?? null,
            meta.signatureAssetKey ?? null,
            // The PDF's title is its file name (CRM-578): a new File names pattern, date or financial year is a new PDF.
            baseName,
            // Date tests of show / hide rules ("valid until is within the next 7 days") count from today.
            showRulesOf(document).length ? businessNow().slice(0, 10) : null,
        ]);
        const cached = await cacheGet(cacheKey);
        let buffer: Buffer;
        if (cached) {
            buffer = cached;
            logger.info({ templateId: row.id, recordId, bytes: buffer.length }, 'PDF served from cache');
        } else {
            const { input, assets } = await prepareInput(module, document, user, customFields, formats, companyLogo.dataUri);
            const context = await adapter.buildContext(recordId, input);
            buffer = await renderToPdf(module, document, context, input.registry.fields, assets, baseName, { templateId: row.id, recordId });
            await cacheSet(cacheKey, buffer);
        }

        void auditService.enqueue({
            entityType: adapter.auditEntityType,
            entityId: recordId,
            action: 'PDF_GENERATED',
            changedBy: user.username,
            changes: { templateId: row.id, templateName: row.name, templateVersion: row.publishedVersionNo, bytes: buffer.length, cached: Boolean(cached) },
        });
        return { buffer, fileName };
    },

    /**
     * The file name `renderRecordPdf` would give the record's PDF now (same template choice), without rendering it: what
     * the email composer shows as the attachment.
     */
    async recordPdfFileName(params: { module: PdfModule; recordId: string; templateId?: string; user: AuthUser }): Promise<string> {
        const adapter = PDF_MODULE_ADAPTERS[params.module];
        const [{ row, meta }, formats] = await Promise.all([resolveRecordPrint({ ...params, adapter }), companyFormatsService.load()]);
        return `${await recordFileBaseName(adapter, meta, row.name, formats)}.pdf`;
    },

    /** PDF of an unsaved builder document; sample data when no record is picked. */
    async renderPreview(body: unknown, user: AuthUser): Promise<Buffer> {
        const { module, document, recordId, sample } = previewBodySchema.parse(body);
        const customFields = await loadCustomFieldMeta(module);
        assertDocumentValid(document, buildFieldRegistry(module, customFields));
        const adapter = PDF_MODULE_ADAPTERS[module];
        // Previewing against a real record reads it, so it gets the same 404 / 403 checks as a download.
        const meta = recordId ? await adapter.loadRecordMeta(recordId, user) : null;
        const [formats, companyLogo] = await Promise.all([companyFormatsService.load(), companySettingsService.logoDataUri()]);
        const printed = withCompanyLogo(withIssuerBranding(document, meta?.branding), companyLogo.dataUri);
        const { input, assets } = await prepareInput(module, printed, user, customFields, formats, companyLogo.dataUri);
        const context = recordId ? await adapter.buildContext(recordId, input) : adapter.buildSampleContext(input, sample);
        return renderToPdf(module, printed, context, input.registry.fields, assets, null, { templateId: 'preview', ...(recordId ? { recordId } : {}) });
    },

    /**
     * The record context the builder canvas renders blocks with (sample data without a record). Company details
     * come from the builder's own theme, so the logo is left empty here (the canvas loads it by URL).
     */
    async editorContext(query: unknown, user: AuthUser): Promise<PdfContext> {
        const { module, recordId, sample } = contextQuerySchema.parse(query ?? {});
        const customFields = await loadCustomFieldMeta(module);
        const adapter = PDF_MODULE_ADAPTERS[module];
        if (recordId) await adapter.loadRecordMeta(recordId, user);
        const input: ContextBuildInput = {
            registry: buildFieldRegistry(module, customFields),
            theme: { accentColor: '#1d4ed8', textColor: '#1f2937', fontSize: 10, lineHeight: 1.4, companyName: '', companyAddress: '', companyPhone: '', companyEmail: '', companyGstNumber: '', companyWebsite: '' },
            logoDataUri: '',
            customFields: customFields.record,
            productCustomFields: customFields.product,
            generatedBy: user.username,
            timeZone: ENV.BUSINESS_TIMEZONE,
            formats: await companyFormatsService.load(),
        };
        return recordId ? adapter.buildContext(recordId, input) : adapter.buildSampleContext(input, sample);
    },
};
