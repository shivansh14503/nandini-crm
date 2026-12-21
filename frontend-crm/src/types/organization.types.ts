// ─── Organization Types ───────────────────────────────────────────────────────

export type NatureOfBusiness =
    | 'Agriculture & Food Processing'
    | 'Apparel & Textiles'
    | 'Association / Society / NGO / Trust'
    | 'Automobile & Auto Components'
    | 'Biotechnology & Pharmaceuticals'
    | 'CA Firm / Accounting & Taxation'
    | 'Chemicals'
    | 'Communications & Telecommunications'
    | 'Construction & Real Estate'
    | 'Consulting & Professional Services'
    | 'Distributor / Trading / Wholesale'
    | 'E-commerce / Online Business'
    | 'Education & Training'
    | 'Electronics & Electricals'
    | 'Energy & Utilities'
    | 'Engineering'
    | 'Entertainment & Recreation'
    | 'Environmental Services'
    | 'Finance & Banking'
    | 'Government / Public Sector'
    | 'Healthcare & Medical'
    | 'Hospitality / Hotel / Restaurant'
    | 'Import / Export'
    | 'Insurance'
    | 'Jewellery & Gems'
    | 'Logistics & Warehousing'
    | 'Machinery & Industrial Equipment'
    | 'Manufacturing'
    | 'Media / Advertising / Marketing'
    | 'Printing / Packaging / Publishing'
    | 'Retail'
    | 'Technology / IT & Software'
    | 'Transportation & Logistics'
    // Open fallback keeps legacy stored/mock values compiling.
    | (string & Record<never, never>);

export type AccountStatus = 'Active' | 'Inactive';

export type TypeOfEntity =
    | 'Association'
    | 'Government'
    | 'HUF'
    | 'LLP'
    | 'NGO'
    | 'Partnership'
    | 'Private Limited'
    | 'Proprietorship'
    | 'PSU'
    | 'Public Limited'
    | 'RWA'
    | 'Section 8 Company'
    | 'Society'
    | 'Trust'
    // Open fallback keeps legacy stored/mock values compiling.
    | (string & Record<never, never>);

export type CustomerType =
    | 'BMW'
    | 'CEAT'
    | 'End User'
    | 'GAIA'
    | 'IFFCO'
    | 'Luxottica'
    | 'Partner'
    | 'Samsung'
    | 'Usha'
    | 'Valvoline'
    | 'ValvolineSFDC'
    // Open fallback keeps legacy stored/mock values compiling.
    | (string & Record<never, never>);

export type AnnualTurnover =
    | 'Less than 1.5 crore'
    | '1.5 crore to 5 crore'
    | '5 crore to 10 crore'
    | 'Greater than 10 crore'
    // Open fallback keeps legacy stored/mock values compiling.
    | (string & Record<never, never>);

export type NumberOfEmployees =
    | 'Less than 20'
    | '21 To 50'
    | '51 To 100'
    | '101 To 250'
    | '251 To 500'
    | '501 To 1000'
    | '1001 & Above'
    // Open fallback keeps legacy stored/mock values compiling.
    | (string & Record<never, never>);

/** A value of the lead form's Lead Source dropdown (`shared_lead_source`), which organizations share. */
export type SourceOfLead = string;

export interface CorporateEmail {
    id: string;
    email: string;
    isPrimary: boolean;
    isOptedOut: boolean;
    /** Set by the server's automatic check after save (read-only): `valid` | `risky` | `invalid`; null = not checked. */
    verificationStatus?: 'valid' | 'risky' | 'invalid' | null;
    verificationReason?: string | null;
    verifiedAt?: string | null;
    /**
     * Client-only (never sent as part of the record): the field check found this address can't receive email.
     * The form schemas refuse to save while it is set; editing the address clears it.
     */
    undeliverableMessage?: string | null;
}

export interface OrganizationFormData {
    /** Admin-defined custom field values, keyed by FormFieldDefinition.fieldKey. */
    customFields?: Record<string, unknown>;

    organizationName: string;
    /** Always equal to organizationName (read-only in the form). */
    mailingName: string;
    /** Defaults to organizationName until the user edits it. */
    tradeName?: string;
    natureOfBusiness: NatureOfBusiness | '';
    accountStatus: AccountStatus | '';
    /** Why the organization was set to Inactive (collected via CommonActionModal). */
    inactivityReason?: string;
    typeOfEntity: TypeOfEntity | '';
    customerType: CustomerType | '';
    /** Partner organizations only (Customer Type = Partner): the Nature of Partner list. */
    natureOfPartner: string;
    sapCodeTallyId: string;
    showroomBranchCode: string;
    leadSource: SourceOfLead | '';
    /** As on leads (CRM-657): shown, and required, when Lead Source is CA or Reference: the referral's name. */
    referredBy?: string;
    /** Id of the Referral picked as Referred By; empty for a typed name the server matched to none. */
    referredById?: string;
    /** Shown, and required, when Lead Source is Partner: a partner organization's name. */
    partnerCompany?: string;
    memberOf: string;
    numberOfEmployees: NumberOfEmployees | '';
    annualTurnover: AnnualTurnover | '';
    addDescriptionAndScope: string;
    accountVerified: boolean;
    /** ISO timestamp of when accountVerified was switched on. */
    verifiedAt?: string;
    /** Username of whoever switched accountVerified on. */
    verifiedBy?: string;
    /** Active AMC entitlement. */
    activeAmc?: boolean;
    /** Active cloud hosting. */
    activeCloud?: boolean;
    provideSupport: 'Yes' | 'No';
    /** Username of the account executive who owns this organization. */
    assignedTo?: string;
    /** @deprecated Emails are managed on Contacts; kept optional so older records still load. */
    corporateEmails?: CorporateEmail[];

    // Billing Address
    billingAddress?: string;
    billingCity?: string;
    billingState?: string;
    billingPostalCode?: string;
    billingCountry?: string;

    // Shipping Address
    shippingAddress?: string;
    shippingCity?: string;
    shippingState?: string;
    shippingPostalCode?: string;
    shippingCountry?: string;
    copyAddressFromBilling?: boolean;

    // Tax & Bank Details
    registrationType?: 'Registered' | 'Unregistered' | string;
    panNumber?: string;
    msmeRegnNumber?: string;
    accountName?: string;
    bankName?: string;
    ifscCode?: string;
    gstNumber?: string;
    cinNo?: string;
    tanNumber?: string;
    accountNo?: string;
    typeOfAccount?: string;
    bankAddress?: string;
}

export interface Organization extends OrganizationFormData {
    id: string;
    accountCode: string;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    updatedBy?: string;
}

export interface ExtendedOrganization extends Organization {
    assignedTo?: string;
    isRecentlyViewed?: boolean;
    isMyAccount?: boolean;
}

export interface CreateOrganizationResponse {
    success: boolean;
    data: Organization;
    message: string;
}

export interface OrganizationListResponse {
    success: boolean;
    data: Organization[];
    total: number;
    page: number;
    limit: number;
}

/** Nature of Partner options of a partner organization (Customer Type Partner); the admin's partner_nature list. */
export const NATURE_OF_PARTNER_OPTIONS = [
    'ISODA',
    'TALLY-REFERRAL PARTNER',
    'TALLY-3STAR',
    'TALLY-3STAR PARTNER',
    'TALLY-5STAR-SS',
    'TALLY-5STARSI',
    'TALLY-AP',
    'Other',
] as const;
