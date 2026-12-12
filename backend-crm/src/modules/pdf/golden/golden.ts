import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_DISPLAY_FORMATS } from '../../company-formats/core/displayFormats.js';
import type { ContextBuildInput } from '../contexts/contextTypes.js';
import { assembleContractContext, SAMPLE_CONTRACT, sampleContractSource } from '../contexts/contractContext.js';
import { assembleQuotationContext, sampleCustomValues, type QuotationSource } from '../contexts/quotationContext.js';
import { buildPdfRenderInput, getChosenFontFaceCss, getFontFaceCss } from '../document.js';
import { DOCUMENT_VERSION, documentSchema, renderDocument, savedItemContentSchema, type PdfDocument, type RenderContext } from '../document/index.js';
import { buildFieldRegistry, type CustomFieldMeta } from '../fieldRegistry.js';
import { PDF_MODULE_ADAPTERS } from '../moduleAdapters.js';
import { showRuleEvaluator } from '../showRules.js';
import { PDF_MODULES, type PdfContext, type PdfFieldRegistry, type PdfModule, type PdfSampleKey } from '../pdf.types.js';
import { SAMPLE_QUOTATION, sampleQuotationSource } from '../sampleContext.js';
import { STARTER_TEMPLATES, SYSTEM_TEMPLATES } from '../systemTemplates/index.js';

/**
 * Golden render corpus (CRM-365): every template in `golden/templates/` (stored v1 JSON, never upgraded on disk, so each
 * run walks the same upgrade path a stored template does) and every live system template, rendered against fixed
 * records in both modes. The output is hashed and compared with `golden/expected.json` by golden.test.ts, so a change
 * to the renderer, the schema upgrades or the record context that alters any printed byte fails the tests.
 *
 *   npm run pdf:golden                 compare (what the test does) and list what changed
 *   npm run pdf:golden -- --dump DIR   write every rendered output to DIR (run at two commits and diff the folders)
 *   npm run pdf:golden -- --update     accept the current output as expected (only after reviewing the dump diff)
 *
 * Real templates join the corpus through `npm run pdf:export-templates` (scripts/exportPdfTemplates.ts); copy its files
 * here and run --update on a commit whose renderer is known good.
 */

export const GOLDEN_DIR = path.dirname(fileURLToPath(import.meta.url));
export const TEMPLATES_DIR = path.join(GOLDEN_DIR, 'templates');
export const EXPECTED_FILE = path.join(GOLDEN_DIR, 'expected.json');

const CUSTOM_FIELDS: CustomFieldMeta[] = [{ fieldKey: 'cf_po_number', label: 'PO Number', fieldType: 'text' }];
/** Custom fields of the line items' products (`productCustom.<fieldKey>` columns). */
const PRODUCT_FIELDS: CustomFieldMeta[] = [
    { fieldKey: 'warranty', label: 'Warranty', fieldType: 'text' },
    { fieldKey: 'list_price', label: 'List Price', fieldType: 'amount' },
];
/** The day date tests of show / hide rules count from (the sample quotation is dated 2026-11-05, valid until 2026-12-05). */
const RULES_TODAY = '2026-11-20';
/** Modules whose line items carry products (their custom fields are `productCustom.<fieldKey>` columns). */
const withProducts = (module: PdfModule) => module === 'QUOTATION' || module === 'OPPORTUNITY';
const REGISTRIES = Object.fromEntries(
    PDF_MODULES.map((module) => [module, buildFieldRegistry(module, { record: CUSTOM_FIELDS, product: withProducts(module) ? PRODUCT_FIELDS : [] })]),
) as Record<PdfModule, PdfFieldRegistry>;
/** `meta.generatedAt` is the print time; fixed so the hash doesn't change by the minute. */
const GENERATED_AT = '09 Dec 2026, 10:00 AM';
/** Every image key gets a fixed data URI except this one (an image whose upload was deleted). */
const MISSING_ASSET = 'missing-asset';
const COMPANY_LOGO_DATA_URI = 'data:image/png;base64,Q09NUEFOWS1MT0dP';

const assetSrc = (key: string): string | null => (key === MISSING_ASSET ? null : `data:image/png;base64,${Buffer.from(key).toString('base64')}`);
const fieldLabelOf = (registry: PdfFieldRegistry) => (fieldPath: string): string => registry.fields.find((f) => f.path === fieldPath)?.label ?? fieldPath;

// ─── Records ────────────────────────────────────────────────────────────────────

const SAMPLE_SOURCE: Omit<QuotationSource, 'totals'> = {
    ...SAMPLE_QUOTATION,
    // The first two products fill the product custom fields; the service leaves them empty.
    lineItems: SAMPLE_QUOTATION.lineItems.map((item, i) => (item.product ? { ...item, product: { ...item.product, customValues: i < 2 ? { warranty: `${i + 1} year onsite`, list_price: 41000 - i * 27000 } : {} } } : item)),
    customValues: sampleCustomValues(CUSTOM_FIELDS),
};

/** The records every template is rendered against: the preview samples. Add one only together with an --update of expected.json. */
export const GOLDEN_CONTEXTS: Record<string, QuotationSource> = {
    sample: sampleQuotationSource(SAMPLE_SOURCE, 'standard'),
    multiPage: sampleQuotationSource(SAMPLE_SOURCE, 'long'),
    usd: sampleQuotationSource(SAMPLE_SOURCE, 'foreign'),
    noBank: sampleQuotationSource(SAMPLE_SOURCE, 'noBank'),
    sparse: sampleQuotationSource(SAMPLE_SOURCE, 'sparse'),
};

/** The contracts every Contract template is rendered against (CRM-433); a contract has no foreign-currency sample. */
const CONTRACT_CONTEXTS = {
    sample: sampleContractSource(SAMPLE_CONTRACT, sampleCustomValues(CUSTOM_FIELDS), 'standard'),
    multiPage: sampleContractSource(SAMPLE_CONTRACT, sampleCustomValues(CUSTOM_FIELDS), 'long'),
    noBank: sampleContractSource(SAMPLE_CONTRACT, sampleCustomValues(CUSTOM_FIELDS), 'noBank'),
    sparse: sampleContractSource(SAMPLE_CONTRACT, sampleCustomValues(CUSTOM_FIELDS), 'sparse'),
};

/** The samples every template of the other record modules is rendered against (CRM-442). */
const RECORD_SAMPLES: Record<string, PdfSampleKey> = { sample: 'standard', multiPage: 'long', noBank: 'noBank', sparse: 'sparse' };

function buildInput(module: PdfModule, doc: PdfDocument): ContextBuildInput {
    return {
        registry: REGISTRIES[module],
        theme: doc.theme,
        logoDataUri: doc.theme.logoAssetKey ? (doc.theme.logoAssetKey === 'company:logo' ? COMPANY_LOGO_DATA_URI : (assetSrc(doc.theme.logoAssetKey) ?? '')) : '',
        customFields: CUSTOM_FIELDS,
        productCustomFields: withProducts(module) ? PRODUCT_FIELDS : [],
        generatedBy: 'golden',
        timeZone: 'Asia/Kolkata',
        formats: DEFAULT_DISPLAY_FORMATS,
    };
}

/** A module's golden records, each a context builder for a template's document. */
function goldenRecords(module: PdfModule): [record: string, build: (doc: PdfDocument) => RenderContext][] {
    const fixed = (ctx: PdfContext): RenderContext => ({ ...ctx, meta: { ...ctx.meta, generatedAt: GENERATED_AT } }) as unknown as RenderContext;
    if (module === 'CONTRACT') return Object.entries(CONTRACT_CONTEXTS).map(([record, source]) => [record, (doc) => fixed(assembleContractContext(source, buildInput(module, doc)))]);
    // The record modules of CRM-442 print their preview samples (none of them has a currency of its own).
    if (module !== 'QUOTATION') {
        const adapter = PDF_MODULE_ADAPTERS[module];
        return Object.entries(RECORD_SAMPLES).map(([record, sample]) => [record, (doc) => fixed(adapter.buildSampleContext(buildInput(module, doc), sample))]);
    }
    return Object.entries(GOLDEN_CONTEXTS).map(([record, source]) => [record, (doc) => fixed(assembleQuotationContext(source, buildInput(module, doc)))]);
}

// ─── Templates ──────────────────────────────────────────────────────────────────

export interface GoldenTemplate {
    name: string;
    module: PdfModule;
    /** Parsed (upgraded) document, as the server prints it. */
    document: PdfDocument;
}

/** A saved (library) item is rendered inside an empty page with the default margins. */
function savedItemShell(content: unknown): PdfDocument {
    const item = savedItemContentSchema.parse(content);
    const section = item.kind === 'section' ? item.section : { id: 'golden-s', style: {}, columns: [{ id: 'golden-c', widthPct: 100, style: {}, blocks: [item.block] }] };
    return documentSchema.parse({
        version: DOCUMENT_VERSION,
        page: { size: 'A4', orientation: 'portrait', margins: { top: 20, right: 15, bottom: 20, left: 15, header: 8, footer: 8 } },
        theme: SYSTEM_TEMPLATES[0].build().theme,
        header: [],
        body: [section],
        footer: [],
    });
}

/** Factories make random ids on every build: number them in order so a render that prints an id stays the same. */
function withStableIds(value: unknown): unknown {
    let next = 0;
    const walk = (node: unknown): unknown => {
        if (Array.isArray(node)) return node.map(walk);
        if (!node || typeof node !== 'object') return node;
        return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, k === 'id' && typeof v === 'string' ? `g${++next}` : walk(v)]));
    };
    return walk(value);
}

/** The stored fixtures (sorted by file name) followed by the live system templates and starters (CRM-432). */
export function loadGoldenTemplates(): GoldenTemplate[] {
    const files = readdirSync(TEMPLATES_DIR)
        .filter((f) => f.endsWith('.json'))
        .sort();
    const stored = files.map((file): GoldenTemplate => {
        const raw = JSON.parse(readFileSync(path.join(TEMPLATES_DIR, file), 'utf8')) as { name?: string; module?: PdfModule; kind?: string; document?: unknown; content?: unknown };
        const name = `file:${file.replace(/\.json$/, '')}`;
        const module = raw.module ?? 'QUOTATION';
        if (raw.kind === 'savedItem') return { name, module, document: savedItemShell(raw.content) };
        return { name, module, document: documentSchema.parse(raw.document) };
    });
    // The live factories (JSON round trip = what the seed stores), so a factory change that alters a print shows too.
    const live = (prefix: string, templates: readonly { key: string; module: PdfModule; build: () => PdfDocument }[]) =>
        templates.map((t): GoldenTemplate => ({ name: `${prefix}:${t.key}`, module: t.module, document: documentSchema.parse(withStableIds(JSON.parse(JSON.stringify(t.build())))) }));
    return [...stored, ...live('system', SYSTEM_TEMPLATES), ...live('starter', STARTER_TEMPLATES)];
}

// ─── Rendering ──────────────────────────────────────────────────────────────────

/** The document as printed: one without a logo of its own takes the company logo (pdfRender.service withCompanyLogo). */
const printed = (doc: PdfDocument): PdfDocument => (doc.theme.logoAssetKey ? doc : { ...doc, theme: { ...doc.theme, logoAssetKey: 'company:logo' } });

const goldenAssetSrc = (key: string): string | null => (key === 'company:logo' ? COMPANY_LOGO_DATA_URI : assetSrc(key));

export interface GoldenOutput {
    /** `<template>/<record>/<mode>` */
    key: string;
    /** What is hashed: the Chromium input (pdf) or the builder canvas HTML (editor). */
    output: unknown;
}

const without = (html: string, css: string, mark: string): string => (css ? html.replace(css, mark) : html);

/** Every template × record × mode. Font files are left out of the pdf HTML (the same in every render, ~150 KB a font). */
export function renderGoldenOutputs(): GoldenOutput[] {
    const fontCss = getFontFaceCss();
    const outputs: GoldenOutput[] = [];
    for (const template of loadGoldenTemplates()) {
        const registry = REGISTRIES[template.module];
        for (const [record, contextOf] of goldenRecords(template.module)) {
            const pdfDoc = printed(template.document);
            const pdfCtx = contextOf(pdfDoc);
            const pdfInput = buildPdfRenderInput(pdfDoc, pdfCtx, goldenAssetSrc, 'Golden', showRuleEvaluator(pdfCtx as unknown as PdfContext, registry.fields, RULES_TODAY));
            const chosenCss = getChosenFontFaceCss(pdfDoc.theme);
            const bare = (html: string | undefined) => (html === undefined ? html : without(without(html, fontCss, '/* fonts */'), chosenCss, '/* chosen fonts */'));
            outputs.push({ key: `${template.name}/${record}/pdf`, output: { ...pdfInput, html: bare(pdfInput.html), headerHtml: bare(pdfInput.headerHtml), footerHtml: bare(pdfInput.footerHtml) } });
            const editorCtx = contextOf(template.document);
            outputs.push({ key: `${template.name}/${record}/editor`, output: renderDocument(template.document, editorCtx, { mode: 'editor', assetSrc, fieldLabel: fieldLabelOf(registry) }) });
        }
    }
    return outputs;
}

export const hashOutput = (output: unknown): string => createHash('sha256').update(JSON.stringify(output)).digest('hex').slice(0, 16);

export function goldenHashes(outputs: GoldenOutput[] = renderGoldenOutputs()): Record<string, string> {
    return Object.fromEntries(outputs.map((o) => [o.key, hashOutput(o.output)]));
}

export function readExpected(): Record<string, string> {
    return JSON.parse(readFileSync(EXPECTED_FILE, 'utf8')) as Record<string, string>;
}

export interface GoldenDiff {
    changed: string[];
    missing: string[];
    extra: string[];
}

/** `missing` = expected but no longer rendered; `extra` = rendered but not in expected.json. */
export function diffGolden(actual: Record<string, string>, expected: Record<string, string>): GoldenDiff {
    const changed = Object.keys(actual).filter((k) => k in expected && expected[k] !== actual[k]);
    const missing = Object.keys(expected).filter((k) => !(k in actual));
    const extra = Object.keys(actual).filter((k) => !(k in expected));
    return { changed, missing, extra };
}
