/** Months by number - 1 (the financial year start month is 1-12). */
export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'] as const;

/** The uploaded company logo (ORG-01). */
export interface CompanyLogo {
    /** App path with its version (`/api/public/company/logo?v=…`). */
    url: string;
    fileName: string;
    updatedAt: string;
}

/** Mirrors backend-crm/src/modules/company-settings (GET / PUT /api/company-settings). */
export interface CompanySettingsDto {
    /** Our company's state (an Indian state or union territory); '' while not set. Decides IGST vs CGST + SGST. */
    companyState: string;
    /** Month the financial year starts, 1-12 (4 = April): Document Series, forecasts and reports read it (ORG-01). */
    fyStartMonth: number;
    /** The business time zone (a server setting): shown, not changed. */
    timeZone: string;
    /** null = the built-in logo. */
    logo: CompanyLogo | null;
    updatedBy: string | null;
    updatedAt: string | null;
}

/** PUT /api/company-settings. */
export interface SaveCompanySettingsPayload {
    fyStartMonth: number;
}

/** PUT /api/company-settings/logo: PNG / JPEG / WebP as base64, at most 1 MB. */
export interface CompanyLogoUpload {
    fileName: string;
    mimeType: 'image/png' | 'image/jpeg' | 'image/webp';
    data: string;
}

/** GET /api/public/company/branding (no sign-in). */
export interface CompanyBranding {
    /** '' = the built-in logo. */
    logoUrl: string;
}

/** principal: the head office (exactly one; its State is the Company State); branch: any other company of ours. */
export type CompanyKind = 'principal' | 'branch';

/**
 * One of a company's bank accounts (Jira CRM-350). A quotation PDF's Bank Details block prints the issuing company's
 * default account or all its active ones. Same field names and labels as the Organization's bank fields. Blank = ''.
 */
export interface CompanyBankAccount {
    id: string;
    accountName: string;
    bankName: string;
    accountNo: string;
    ifscCode: string;
    typeOfAccount: string;
    bankAddress: string;
    upiId: string;
    swiftCode: string;
    /** Exactly one active account is the default while the company has an active account (the server keeps it so). */
    isDefault: boolean;
    isActive: boolean;
}

/** An account in a save: `id` keeps a stored account; omitted adds one. */
export type SaveBankAccountPayload = Omit<CompanyBankAccount, 'id'> & { id?: string };

/**
 * One of our companies (GET /api/company-settings/companies, Jira CRM-195). Each is an option of the quotation's
 * Issuing Company field; a quotation PDF prints the details of the company it is issued from. Blank fields are ''.
 */
export interface Company {
    id: string;
    kind: CompanyKind;
    companyName: string;
    gstin: string;
    pan: string;
    phone: string;
    email: string;
    website: string;
    address: string;
    city: string;
    /** An Indian state or union territory; the principal company's is the Company State. */
    state: string;
    postalCode: string;
    /** The Quotation PDF template its quotations print with unless the user picks another (CRM-355); null = the default. */
    quotationPdfTemplateId: string | null;
    isActive: boolean;
    sortOrder: number;
    /** In the admin's order, inactive ones included. */
    bankAccounts: CompanyBankAccount[];
    updatedBy: string | null;
    updatedAt: string;
}

/** POST / PUT body: '' clears an optional field; `bankAccounts` replaces the whole list in that order. */
export type SaveCompanyPayload = Pick<Company, 'companyName' | 'gstin' | 'pan' | 'phone' | 'email' | 'website' | 'address' | 'city' | 'state' | 'postalCode'> & {
    /** '' = the default template. */
    quotationPdfTemplateId: string;
    bankAccounts: SaveBankAccountPayload[];
};

/** The PDF template a quotation issued from `company` prints with unless the user picks another (matched by name like the server's findIssuer); null = the default. */
export function companyQuotationPdfTemplate(companies: readonly Company[] | null | undefined, company: string | null | undefined): string | null {
    const name = (company ?? '').trim().toLowerCase();
    if (!name) return null;
    return companies?.find((c) => c.companyName.trim().toLowerCase() === name)?.quotationPdfTemplateId ?? null;
}
