/**
 * Quotation settings (admin plan SAL-01, Jira CRM-297; Admin › Quotation Settings). Mirrors backend
 * modules/quotation-settings (contractSync.test.ts checks the setting key and the default).
 */

export const QUOTATION_SETTINGS_KEY = 'sales.quotationSettings';

/** One issuing company's defaults, by id (option ids of the quotation's dropdowns; null = none). */
export interface CompanyQuotationDefaults {
    pdfTemplateId: string | null;
    validationPeriodId: string | null;
    termsTemplateId: string | null;
    paymentTermsId: string | null;
}

/** The stored `sales.quotationSettings` setting (what Admin › Quotation Settings edits). */
export interface QuotationSettings {
    /** Round Off on a new opportunity's form (its quotations keep the opportunity's). */
    roundOff: boolean;
    /** By company id (Admin › Company Details). */
    companies: Record<string, CompanyQuotationDefaults>;
}

export const defaultQuotationSettings = (): QuotationSettings => ({ roundOff: true, companies: {} });

/** One active company's defaults as current option values (GET /api/quotation-settings). */
export interface CompanyQuotationDefaultsDto {
    companyId: string;
    companyName: string;
    pdfTemplateId: string | null;
    validationPeriod: string | null;
    termsTemplate: string | null;
    paymentTerms: string | null;
}

/** GET /api/quotation-settings: what new opportunities and quotations start with. */
export interface QuotationSettingsDto {
    roundOff: boolean;
    companies: CompanyQuotationDefaultsDto[];
}

/** The defaults of the quotation's Issuing Company (matched by name like the server's findIssuer), or null. */
export function companyQuotationDefaults(settings: QuotationSettingsDto | null | undefined, company: string | null | undefined): CompanyQuotationDefaultsDto | null {
    const name = (company ?? '').trim().toLowerCase();
    if (!name || !settings) return null;
    return settings.companies.find((c) => c.companyName.trim().toLowerCase() === name) ?? null;
}
