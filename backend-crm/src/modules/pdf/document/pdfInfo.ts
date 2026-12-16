import { fillCodeFields } from './codes.js';
import { getFieldText, type RenderContext } from './render.js';
import type { PdfDocument } from './schema.js';

/**
 * Document properties of a printed PDF (CRM-434): the title, author and subject a PDF viewer shows (and uses as the tab
 * title), each a text with `{path}` fields. A template that sets none prints the module's defaults; with no title of
 * its own a record's PDF is titled with its file name (Admin › Document Series › File names, CRM-578), which the
 * renderer passes in.
 */
export const PDF_INFO_KEYS = ['title', 'author', 'subject'] as const;
export type PdfInfoKey = (typeof PDF_INFO_KEYS)[number];
export type PdfInfo = Partial<Record<PdfInfoKey, string>>;

/** Per module (`QUOTATION`, `CONTRACT`…): what a template prints when it sets nothing (the title is the file name). */
export const DEFAULT_PDF_INFO: Record<string, Required<Pick<PdfInfo, 'author'>>> = {
    QUOTATION: { author: '{company.companyName}' },
    CONTRACT: { author: '{company.companyName}' },
    OPPORTUNITY: { author: '{company.companyName}' },
    LEAD: { author: '{company.companyName}' },
    ORGANIZATION: { author: '{company.companyName}' },
    CONTACT: { author: '{company.companyName}' },
    TICKET: { author: '{company.companyName}' },
    DEVELOPMENT_PROJECT: { author: '{company.companyName}' },
};

/** The text with its fields filled in as printed, without the separators an empty field leaves behind. */
export function fillInfoText(text: string, ctx: RenderContext): string {
    return fillCodeFields(text, (path) => getFieldText(ctx, path, undefined))
        .replace(/\s+/g, ' ')
        .replace(/^[\s·,–-]+|[\s·,–-]+$/g, '')
        .replace(/\s+([·,])\s+(?=[·,])/g, ' ')
        .trim();
}

/**
 * The properties a PDF of this document prints with for the record in `ctx`; an empty result leaves the property out.
 * `fileTitle`: the title when the template prints none (the record's file name without `.pdf`).
 */
export function pdfInfoOf(doc: PdfDocument, module: string, ctx: RenderContext, fileTitle?: string): PdfInfo {
    const defaults: PdfInfo = DEFAULT_PDF_INFO[module] ?? {};
    const info: PdfInfo = {};
    for (const key of PDF_INFO_KEYS) {
        const text = doc.theme.pdfInfo?.[key] ?? defaults[key];
        const filled = text ? fillInfoText(text, ctx) : '';
        if (filled) info[key] = filled;
    }
    // Taken as it is: a file name has no fields to fill.
    if (!info.title && fileTitle) info.title = fileTitle;
    return info;
}
