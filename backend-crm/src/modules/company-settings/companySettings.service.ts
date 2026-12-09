import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import { importMemo } from '../../services/importScope.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { resolveSubdivision } from '../cities/addressPlaces.js';
import { recalculateLineItemTotals } from '../shared/lineItemTotals.recalculate.js';
import { sameState } from '../shared/lineItemMath.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { ENV } from '../../config/env.js';
import { ASSET_MAX_BYTES } from '../pdf/pdfTemplate.validator.js';
import { decodeBase64, detectImageMime } from '../pdf/pdfAsset.service.js';
import { scanUpload } from '../files/uploadScan.js';
import { companyLogoUploadSchema, saveCompanySettingsSchema } from './companySettings.validator.js';

/**
 * Company details (Admin › Company Details): one row, id = 1; no row = nothing set yet.
 *   - The Company State decides how line items charge GST (Jira CRM-111): IGST to customers in another state, CGST + SGST
 *     to customers in the same state; plain GST while it isn't set. It follows the principal company's State.
 *   - The financial year start month (ORG-01, default April) that Document Series, forecasts and reports read.
 *   - The company logo (ORG-01): the app header, the sign-in page, emails and PDFs without a template logo show it,
 *     served without sign-in at COMPANY_LOGO_PATH with its upload time as the version (`?v=`).
 * The row (without the logo's bytes) is read through a guarded Redis key (opportunity / quotation saves and PDFs read
 * it); the logo's bytes are kept in each process for the version they were read at.
 */

const SETTINGS_ID = 1;
const LOCK_KEY = 'company-settings';
/** `cache:lookups:company-settings`: the stored row (or null), JSON, guarded, 1 h. */
export const COMPANY_SETTINGS_CACHE_KEY = CACHE_KEYS.lookups('company-settings');
const CACHE_TTL_SECONDS = 3600;
/** Where the logo is served without sign-in (companyBranding.public.routes.ts). */
export const COMPANY_LOGO_PATH = '/api/public/company/logo';
export const DEFAULT_FY_START_MONTH = 4;

type Db = TransactionClient | typeof prisma;

interface CompanySettingsRow {
    companyState: string;
    fyStartMonth: number;
    logoMimeType: string | null;
    logoFileName: string | null;
    /** ISO; null = no logo. */
    logoUpdatedAt: string | null;
    updatedBy: string | null;
    updatedAt: string;
}

/** The uploaded logo, '' / null when there is none. */
export interface CompanyLogoDto {
    /** App path of the image with its version (`/api/public/company/logo?v=…`). */
    url: string;
    fileName: string;
    updatedAt: string;
}

/** GET / PUT /api/company-settings (`CompanySettings` in frontend-crm/src/types/companySettings.types.ts). */
export interface CompanySettingsDto {
    /** '' while not set. */
    companyState: string;
    /** 1-12 (4 = April). */
    fyStartMonth: number;
    /** The business time zone (a server setting, BUSINESS_TIMEZONE): shown, not changed here. */
    timeZone: string;
    logo: CompanyLogoDto | null;
    updatedBy: string | null;
    updatedAt: string | null;
}

async function readRow(db: Db): Promise<CompanySettingsRow | null> {
    const row = await db.companySettings.findUnique({
        where: { id: SETTINGS_ID },
        select: { companyState: true, fyStartMonth: true, logoMimeType: true, logoFileName: true, logoUpdatedAt: true, updatedBy: true, updatedAt: true },
    });
    return row
        ? {
              companyState: row.companyState,
              fyStartMonth: row.fyStartMonth,
              logoMimeType: row.logoMimeType,
              logoFileName: row.logoFileName,
              logoUpdatedAt: row.logoUpdatedAt?.toISOString() ?? null,
              updatedBy: row.updatedBy,
              updatedAt: row.updatedAt.toISOString(),
          }
        : null;
}

const cachedRow = () => cacheService.getOrSetGuarded(COMPANY_SETTINGS_CACHE_KEY, CACHE_TTL_SECONDS, () => readRow(prisma));

/** The logo's version in URLs and cache keys: its upload time in ms. */
const logoVersion = (updatedAt: string) => String(new Date(updatedAt).getTime());
export const companyLogoUrl = (updatedAt: string) => `${COMPANY_LOGO_PATH}?v=${logoVersion(updatedAt)}`;

const toDto = (row: CompanySettingsRow | null): CompanySettingsDto => ({
    companyState: row?.companyState ?? '',
    fyStartMonth: row?.fyStartMonth ?? DEFAULT_FY_START_MONTH,
    timeZone: ENV.BUSINESS_TIMEZONE,
    logo: row?.logoUpdatedAt ? { url: companyLogoUrl(row.logoUpdatedAt), fileName: row.logoFileName ?? '', updatedAt: row.logoUpdatedAt } : null,
    updatedBy: row?.updatedBy ?? null,
    updatedAt: row?.updatedAt ?? null,
});

/** The month the financial year starts (1-12), read inside `db` (Document Series numbers a record in its transaction). */
export async function financialYearStartMonth(db: Db = prisma): Promise<number> {
    const row = await db.companySettings.findUnique({ where: { id: SETTINGS_ID }, select: { fyStartMonth: true } });
    return row?.fyStartMonth ?? DEFAULT_FY_START_MONTH;
}

export interface CompanyLogo {
    data: Buffer;
    mimeType: string;
    /** The upload time in ms, as in the URL's `?v=`. */
    version: string;
}

/** The logo bytes this process holds, for the version they were read at. */
let logoMemo: CompanyLogo | null = null;

async function audit(tx: TransactionClient, existed: boolean, user: AuthUser, changes: Record<string, { from: unknown; to: unknown }>): Promise<void> {
    await auditService.record(tx, { entityType: 'CompanySettings', entityId: 'company-settings', action: existed ? 'UPDATE' : 'CREATE', changedBy: user.username, changes });
}

export const companySettingsService = {
    /** GET (any signed-in user). */
    async get(): Promise<CompanySettingsDto> {
        return toDto(await cachedRow());
    },

    /**
     * The company's state ('' when not set). Never throws: a read failure counts as not set (plain GST), so a save or a
     * PDF never fails on it.
     */
    async companyState(): Promise<string> {
        try {
            // An import reads it once, not once per row (CRM-170).
            return (await importMemo('companySettings:row', cachedRow))?.companyState ?? '';
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Company settings could not be read; GST is shown unsplit');
            return '';
        }
    },

    /**
     * The uploaded logo, or null (none, or it can't be read: callers then show the built-in logo or none). Never
     * throws.
     */
    async logo(): Promise<CompanyLogo | null> {
        try {
            const row = await cachedRow();
            if (!row?.logoUpdatedAt) return null;
            const version = logoVersion(row.logoUpdatedAt);
            if (logoMemo?.version === version) return logoMemo;
            const stored = await prisma.companySettings.findUnique({ where: { id: SETTINGS_ID }, select: { logoData: true, logoMimeType: true, logoUpdatedAt: true } });
            if (!stored?.logoData || !stored.logoMimeType || !stored.logoUpdatedAt) return null;
            logoMemo = { data: Buffer.from(stored.logoData), mimeType: stored.logoMimeType, version: logoVersion(stored.logoUpdatedAt.toISOString()) };
            return logoMemo;
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Company logo could not be read');
            return null;
        }
    },

    /** The logo as a data: URI for PDFs, '' when there is none. */
    async logoDataUri(): Promise<{ dataUri: string; version: string }> {
        const logo = await this.logo();
        return logo ? { dataUri: `data:${logo.mimeType};base64,${logo.data.toString('base64')}`, version: logo.version } : { dataUri: '', version: '' };
    },

    /** The logo's absolute address for emails (APP_PUBLIC_URL), '' when there is none. Never throws. */
    async logoEmailUrl(): Promise<string> {
        try {
            const row = await cachedRow();
            return row?.logoUpdatedAt ? `${ENV.MAIL.APP_PUBLIC_URL}${companyLogoUrl(row.logoUpdatedAt)}` : '';
        } catch {
            return '';
        }
    },

    /** The logo's app path for the sign-in page and the app header (no sign-in), '' when there is none. */
    async branding(): Promise<{ logoUrl: string }> {
        const row = await cachedRow();
        return { logoUrl: row?.logoUpdatedAt ? companyLogoUrl(row.logoUpdatedAt) : '' };
    },

    /** PUT (admin): the financial year start month. */
    async save(body: unknown, user: AuthUser): Promise<CompanySettingsDto> {
        const { fyStartMonth } = saveCompanySettingsSchema.parse(body);
        const row = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await readRow(tx);
            const previous = before?.fyStartMonth ?? DEFAULT_FY_START_MONTH;
            if (before && previous === fyStartMonth) return before;
            await tx.companySettings.upsert({
                where: { id: SETTINGS_ID },
                create: { id: SETTINGS_ID, fyStartMonth, updatedBy: user.username },
                update: { fyStartMonth, updatedBy: user.username },
            });
            if (previous !== fyStartMonth) await audit(tx, Boolean(before), user, { fyStartMonth: { from: previous, to: fyStartMonth } });
            return readRow(tx);
        });
        await cacheService.invalidate(COMPANY_SETTINGS_CACHE_KEY);
        return toDto(row);
    },

    /** PUT /logo (admin): `{ fileName, mimeType, data (base64) }`, PNG / JPEG / WebP up to 1 MB, checked by its bytes. */
    async saveLogo(body: unknown, user: AuthUser): Promise<CompanySettingsDto> {
        const input = companyLogoUploadSchema.parse(body);
        const data = decodeBase64(input.data);
        const fail = (message: string, path = 'data') => HttpError.badRequest(message, [{ message, path: [path] }]);
        if (data.length === 0) throw fail('The image is empty.');
        if (data.length > ASSET_MAX_BYTES) throw fail('The logo can be at most 1 MB.');
        const detected = detectImageMime(data);
        if (!detected) throw fail('Only PNG, JPEG or WebP images are allowed.');
        if (detected !== input.mimeType) throw fail(`The file content is ${detected}, not ${input.mimeType}.`, 'mimeType');
        await scanUpload(data, { kind: 'company-logo', fileName: input.fileName, username: user.username });
        const values = { logoData: new Uint8Array(data), logoMimeType: detected, logoFileName: input.fileName, logoUpdatedAt: new Date(), updatedBy: user.username };
        const row = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await readRow(tx);
            await tx.companySettings.upsert({ where: { id: SETTINGS_ID }, create: { id: SETTINGS_ID, ...values }, update: values });
            await audit(tx, Boolean(before), user, { logo: { from: before?.logoFileName ?? null, to: input.fileName } });
            return readRow(tx);
        });
        await cacheService.invalidate(COMPANY_SETTINGS_CACHE_KEY);
        return toDto(row);
    },

    /** DELETE /logo (admin): back to the built-in logo. */
    async removeLogo(user: AuthUser): Promise<CompanySettingsDto> {
        const row = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await readRow(tx);
            if (!before?.logoUpdatedAt) return before;
            await tx.companySettings.update({
                where: { id: SETTINGS_ID },
                data: { logoData: null, logoMimeType: null, logoFileName: null, logoUpdatedAt: null, updatedBy: user.username },
            });
            await audit(tx, true, user, { logo: { from: before.logoFileName, to: null } });
            return readRow(tx);
        });
        logoMemo = null;
        await cacheService.invalidate(COMPANY_SETTINGS_CACHE_KEY);
        return toDto(row);
    },

    /**
     * Sets the Company State (company.service.ts: the principal company's State). The state is stored by its name in
     * the address master ('haryana' → 'Haryana'). Records saved without a company state (plain GST) take the IGST /
     * CGST + SGST split from it at once; records saved with one keep theirs until they are next saved.
     */
    async setCompanyState(state: string, user: AuthUser): Promise<void> {
        let companyState = '';
        if (state.trim()) {
            const subdivision = await resolveSubdivision(state.trim(), 'IN');
            if (!subdivision) {
                const message = 'Pick an Indian state or union territory.';
                throw HttpError.badRequest(message, [{ path: ['state'], message }]);
            }
            companyState = subdivision.subdivisionName;
        }
        const changed = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [LOCK_KEY]);
            const before = await readRow(tx);
            const previous = before?.companyState ?? '';
            if (before && previous === companyState) return false;
            await tx.companySettings.upsert({
                where: { id: SETTINGS_ID },
                create: { id: SETTINGS_ID, companyState, updatedBy: user.username },
                update: { companyState, updatedBy: user.username },
            });
            if (previous !== companyState) await audit(tx, Boolean(before), user, { companyState: { from: previous || null, to: companyState || null } });
            return !sameState(previous, companyState);
        });
        await cacheService.invalidate(COMPANY_SETTINGS_CACHE_KEY);
        if (changed && companyState) {
            // Records saved while no state was set get their split now (in batches, after the setting is committed).
            const updated = await recalculateLineItemTotals({ companyState, onlyWithoutGstType: true });
            if (updated.opportunities + updated.quotations > 0) {
                logger.info(updated, 'GST split applied to records saved without a company state');
                await Promise.all([cacheService.invalidateEntityCaches('opportunities'), cacheService.invalidateEntityCaches('quotations')]);
            }
        }
    },
};
