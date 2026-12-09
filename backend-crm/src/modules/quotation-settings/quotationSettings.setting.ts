import { z } from 'zod';
import { defineSetting } from '../settings/settings.registry.js';

/**
 * Quotation settings (admin plan SAL-01, Jira CRM-297; Admin › Quotation Settings, Sales setup area): whether a new
 * opportunity's form starts with Round Off on, and per issuing company (Admin › Company Details) the PDF template its
 * quotations print with and the Validation Period, Terms & Condition template and Payment Terms a new quotation
 * starts with. Options and templates are kept by id, so renaming them keeps the defaults; an id that no longer names
 * an active option or template reads as no default. Frontend `types/quotationSettings.types.ts` mirrors it.
 */

const id = z.string().trim().min(1).max(50);

export const companyQuotationDefaultsSchema = z
    .object({
        pdfTemplateId: id.nullable(),
        validationPeriodId: id.nullable(),
        termsTemplateId: id.nullable(),
        paymentTermsId: id.nullable(),
    })
    .strict();
export type CompanyQuotationDefaults = z.infer<typeof companyQuotationDefaultsSchema>;

export const quotationSettingsSchema = z
    .object({
        /** Round Off on a new opportunity's form (a quotation keeps its opportunity's). API creates keep the built-in true. */
        roundOff: z.boolean(),
        /** By company id (Company.id). A company not listed has no defaults of its own. */
        companies: z.record(id, companyQuotationDefaultsSchema).refine((value) => Object.keys(value).length <= 200, { message: 'At most 200 companies.' }),
    })
    .strict();
export type QuotationSettings = z.infer<typeof quotationSettingsSchema>;

export const QUOTATION_SETTINGS = defineSetting<QuotationSettings>({
    key: 'sales.quotationSettings',
    area: 'sales',
    label: 'Quotation settings',
    schema: quotationSettingsSchema,
    defaultValue: () => ({ roundOff: true, companies: {} }),
});
