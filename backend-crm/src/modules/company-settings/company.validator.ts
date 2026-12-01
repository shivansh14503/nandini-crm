import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { optionalEmail, optionalGst, optionalPan, optionalPhone, optionalText, PIN_CODE_REGEX, requiredText } from '../../validators/common.js';

/** A blank optional value: '' / null / whitespace → undefined (stored as NULL). */
const blankToUndefined = (value: unknown) => (value === null || (typeof value === 'string' && value.trim() === '') ? undefined : value);

const optionalPinCode = z.preprocess(
    blankToUndefined,
    z.string().trim().regex(PIN_CODE_REGEX, { message: 'Must be a valid 6-digit PIN code.' }).optional(),
);

const optionalWebsite = z.preprocess(
    blankToUndefined,
    z
        .string()
        .trim()
        .max(L.url, { message: `Website cannot exceed ${L.url} characters.` })
        .refine((value) => /^(https?:\/\/)?[^\s/.]+(\.[^\s/.]+)+(\/\S*)?$/i.test(value), { message: 'Enter a website such as www.example.com.' })
        .optional(),
);

/**
 * POST /api/company-settings/companies and PUT …/companies/:id (Admin › Company Details, Jira CRM-195). Every field
 * but the name is optional; State is an Indian state or union territory (resolved against the address master).
 */
export const saveCompanySchema = z.object({
    companyName: requiredText('Company Name', L.organizationName),
    gstin: optionalGst,
    pan: optionalPan,
    phone: optionalPhone('Phone'),
    email: optionalEmail,
    website: optionalWebsite,
    address: optionalText('Address', L.address),
    city: optionalText('City', L.shortText),
    state: optionalText('State', L.shortText),
    postalCode: optionalPinCode,
});

/** PATCH …/companies/:id/status. */
export const companyStatusSchema = z.object({ isActive: z.boolean({ error: 'isActive must be true or false.' }) });

export type SaveCompanyInput = z.infer<typeof saveCompanySchema>;
