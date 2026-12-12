import { fillCodeFields } from './codes.js';
import { getFieldText, type RenderContext } from './render.js';
import type { PdfDocument } from './schema.js';

/**
 * Document properties of a printed PDF (CRM-434): the title, author and subject a PDF viewer shows (and uses as the tab
 * title), each a text with `{path}` fields. A template that sets none prints the module's defaults.
 */
export const PDF_INFO_KEYS = ['title', 'author', 'subject'] as const;
export type PdfInfoKey = (typeof PDF_INFO_KEYS)[number];
export type PdfInfo = Partial<Record<PdfInfoKey, string>>;

/** Per module (`QUOTATION`, `CONTRACT`…): what a template prints when it sets nothing. */
export const DEFAULT_PDF_INFO: Record<string, Required<Pick<PdfInfo, 'title' | 'author'>>> = {
    QUOTATION: { title: 'Quotation {quotation.code} · {customer.organizationName}', author: '{company.companyName}' },
    CONTRACT: { title: 'Contract {contract.contractNumber} · {customer.organizationName}', author: '{company.companyName}' },
    OPPORTUNITY: { title: 'Opportunity {opportunity.opportunityCode} · {customer.organizationName}', author: '{company.companyName}' },
    LEAD: { title: 'Lead {lead.leadCode} · {lead.name} · {lead.organizationName}', author: '{company.companyName}' },
    ORGANIZATION: { title: 'Organization {organization.accountCode} · {organization.organizationName}', author: '{company.companyName}' },
    CONTACT: { title: 'Contact {contact.contactCode} · {contact.name} · {contact.organizationName}', author: '{company.companyName}' },
    TICKET: { title: 'Ticket {ticket.ticketNumber} · {customer.organizationName}', author: '{company.companyName}' },
    DEVELOPMENT_PROJECT: { title: 'Development Project {developmentProject.projectNumber} · {customer.organizationName}', author: '{company.companyName}' },
};

/** The text with its fields filled in as printed, without the separators an empty field leaves behind. */
export function fillInfoText(text: string, ctx: RenderContext): string {
    return fillCodeFields(text, (path) => getFieldText(ctx, path, undefined))
        .replace(/\s+/g, ' ')
        .replace(/^[\s·,–-]+|[\s·,–-]+$/g, '')
        .replace(/\s+([·,])\s+(?=[·,])/g, ' ')
        .trim();
}

/** The properties a PDF of this document prints with for the record in `ctx`; an empty result leaves the property out. */
export function pdfInfoOf(doc: PdfDocument, module: string, ctx: RenderContext): PdfInfo {
    const defaults: PdfInfo = DEFAULT_PDF_INFO[module] ?? {};
    const info: PdfInfo = {};
    for (const key of PDF_INFO_KEYS) {
        const text = doc.theme.pdfInfo?.[key] ?? defaults[key];
        const filled = text ? fillInfoText(text, ctx) : '';
        if (filled) info[key] = filled;
    }
    return info;
}
