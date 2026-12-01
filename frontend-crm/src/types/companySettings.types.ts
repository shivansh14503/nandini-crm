/** Mirrors backend-crm/src/modules/company-settings (GET / PUT /api/company-settings). */
export interface CompanySettingsDto {
    /** Our company's state (an Indian state or union territory); '' while not set. Decides IGST vs CGST + SGST. */
    companyState: string;
    updatedBy: string | null;
    updatedAt: string | null;
}

export interface SaveCompanySettingsPayload {
    companyState: string;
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
