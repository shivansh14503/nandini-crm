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
    isActive: boolean;
    sortOrder: number;
    updatedBy: string | null;
    updatedAt: string;
}

/** POST / PUT body: '' clears an optional field. */
export type SaveCompanyPayload = Pick<Company, 'companyName' | 'gstin' | 'pan' | 'phone' | 'email' | 'website' | 'address' | 'city' | 'state' | 'postalCode'>;
