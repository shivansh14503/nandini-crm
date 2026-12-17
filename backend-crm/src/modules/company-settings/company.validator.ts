import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { MAX_COMPANY_CODE } from '../document-series/numbering/numbering.js';
import { IFSC_REGEX, optionalEmail, optionalGst, optionalPan, optionalPhone, optionalText, PIN_CODE_REGEX, requiredText } from '../../validators/common.js';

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

/** An optional code checked against a pattern, uppercased ('' / null → undefined). */
const optionalCode = (pattern: RegExp, message: string, transform: (value: string) => string = (value) => value) =>
    z.preprocess(
        blankToUndefined,
        z
            .string()
            .trim()
            .transform(transform)
            .refine((value) => pattern.test(value), { message })
            .optional(),
    );

/** A company's Number code (`{company}` in document numbers). */
export const NUMBER_CODE_REGEX = new RegExp(`^[A-Za-z0-9]{1,${MAX_COMPANY_CODE}}$`);
/** A UPI ID (VPA): handle@provider, e.g. nandini@hdfcbank. */
export const UPI_ID_REGEX = /^[A-Za-z0-9._-]{2,256}@[A-Za-z][A-Za-z0-9.-]{1,63}$/;
/** A SWIFT / BIC code: 8 or 11 characters (bank, country, location, optional branch). */
export const SWIFT_CODE_REGEX = /^[A-Z]{4}[A-Z]{2}[A-Z0-9]{2}([A-Z0-9]{3})?$/;
/** Most bank accounts a company keeps. */
export const MAX_BANK_ACCOUNTS = 20;

/**
 * One of a company's bank accounts (Jira CRM-350). Account Name, Bank Name, Account No, IFSC Code and Bank Address are
 * required (CRM-351); the rest are optional. `id` names an account being kept (omitted = a new one). Same labels and limits as the Organization's
 * bank fields.
 */
export const bankAccountSchema = z.object({
    id: z.string().trim().max(50).optional(),
    accountName: requiredText('Account Name', L.organizationName),
    bankName: requiredText('Bank Name', L.personName),
    accountNo: z
        .string({ error: 'Account No is required.' })
        .trim()
        .min(1, { message: 'Account No is required.' })
        .regex(/^[A-Za-z0-9]{6,18}$/, { message: `Account No must be 6 to ${L.bankAccount} letters or digits, without spaces.` })
        .transform((value) => value.toUpperCase()),
    ifscCode: z
        .string({ error: 'IFSC Code is required.' })
        .trim()
        .min(1, { message: 'IFSC Code is required.' })
        .transform((value) => value.toUpperCase())
        .refine((value) => IFSC_REGEX.test(value), { message: 'Must be a valid 11-character IFSC code (e.g. SBIN0001234).' }),
    typeOfAccount: optionalText('Type Of Account', 30),
    bankAddress: requiredText('Bank Address', L.address),
    upiId: optionalCode(UPI_ID_REGEX, 'Enter a UPI ID such as nandini@hdfcbank.', (value) => value.toLowerCase()),
    swiftCode: optionalCode(SWIFT_CODE_REGEX, 'Must be an 8 or 11-character SWIFT code (e.g. HDFCINBBXXX).', (value) => value.toUpperCase()),
    isDefault: z.boolean().default(false),
    isActive: z.boolean().default(true),
});

/**
 * POST /api/company-settings/companies and PUT …/companies/:id (Admin › Company Details, Jira CRM-195). Every field
 * but the name is optional; State is an Indian state or union territory (resolved against the address master).
 */
const optionalAssetKey = z.preprocess(blankToUndefined, z.string().trim().regex(/^[\w.-]{1,80}$/, { message: 'Invalid image.' }).optional());

export const saveCompanySchema = z.object({
    companyName: requiredText('Company Name', L.organizationName),
    gstNumber: optionalGst,
    pan: optionalPan,
    phone: optionalPhone('Phone'),
    email: optionalEmail,
    website: optionalWebsite,
    address: optionalText('Address', L.address),
    city: optionalText('City', L.shortText),
    state: optionalText('State', L.shortText),
    postalCode: optionalPinCode,
    /** The code `{company}` writes in document numbers (CRM-602): letters and digits; unique among the companies. */
    numberCode: optionalCode(NUMBER_CODE_REGEX, `Number code can have up to ${MAX_COMPANY_CODE} letters and digits, without spaces.`, (value) => value.toUpperCase()),
    /** Branding for the company's PDFs (CRM-417): uploaded image keys and a hex colour; blank = the template's. */
    logoAssetKey: optionalAssetKey,
    sealAssetKey: optionalAssetKey,
    brandColor: z.preprocess(blankToUndefined, z.string().trim().regex(/^#[0-9a-fA-F]{6}$/, { message: 'Enter a colour such as #1D4ED8.' }).transform((value) => value.toLowerCase()).optional()),
    /**
     * Every bank account, in order (it replaces the stored list); omitted = the accounts stay as they are. The server
     * keeps one active account the default: the one marked, else the first active one.
     */
    bankAccounts: z
        .array(bankAccountSchema)
        .max(MAX_BANK_ACCOUNTS, { message: `A company can keep at most ${MAX_BANK_ACCOUNTS} bank accounts.` })
        .superRefine((accounts, ctx) => {
            const seen = new Map<string, number>();
            accounts.forEach((account, index) => {
                const key = `${account.ifscCode}|${account.accountNo}`;
                if (seen.has(key)) ctx.addIssue({ code: 'custom', path: [index, 'accountNo'], message: 'This account is already in the list.' });
                else seen.set(key, index);
            });
        })
        .optional(),
});

/** PUT /api/pdf-templates/:id/companies (Jira CRM-358): the companies whose quotations print with the template. */
export const templateCompaniesSchema = z.object({
    companyIds: z.array(z.string().trim().min(1).max(50)).max(200, { message: 'At most 200 companies.' }),
});

/** PATCH …/companies/:id/status. */
export const companyStatusSchema = z.object({ isActive: z.boolean({ error: 'isActive must be true or false.' }) });

export type SaveCompanyInput = z.infer<typeof saveCompanySchema>;
export type BankAccountInput = z.infer<typeof bankAccountSchema>;
