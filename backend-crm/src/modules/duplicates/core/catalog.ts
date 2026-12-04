import type { DupAction, DupModule, MatchMethod, OnUpdate, TargetScope } from './rules.js';

/**
 * What a duplicate rule (DAT-01, Jira CRM-258) can match: the fields a rule may be on, the columns each kind of value
 * can be matched against, and which modules a module's rules may compare with. Pure: no imports from outside `core/`,
 * because `npm run sync:duplicates` copies this folder to frontend-crm/src/lib/duplicates for the admin page.
 */

/** The kind of value a field holds; `exact` and `fuzzyName` rules take the kind of the rule's field. */
export type ValueKind = 'phone' | 'email' | 'gstin' | 'pan' | 'companyName' | 'personName' | 'productName';

export interface CatalogField {
    label: string;
    kind: ValueKind;
    /** The match methods a rule on this field may use. */
    methods: MatchMethod[];
}

/** The fields a rule may be **on** (the saved record's field), per module. Custom fields aren't allowed in v1. */
export const FIELD_CATALOG: Record<DupModule, Record<string, CatalogField>> = {
    leads: {
        mobile: { label: 'Mobile', kind: 'phone', methods: ['phone'] },
        otherPhone: { label: 'Other phone', kind: 'phone', methods: ['phone'] },
        emailAddress: { label: 'Email', kind: 'email', methods: ['email'] },
        gstNumber: { label: 'GSTIN', kind: 'gstin', methods: ['gstin'] },
        organizationName: { label: 'Organization name', kind: 'companyName', methods: ['companyName', 'fuzzyName'] },
        name: { label: 'Name', kind: 'personName', methods: ['exact', 'fuzzyName'] },
    },
    contacts: {
        mobile: { label: 'Mobile', kind: 'phone', methods: ['phone'] },
        officePhone: { label: 'Office phone', kind: 'phone', methods: ['phone'] },
        emailAddress: { label: 'Email', kind: 'email', methods: ['email'] },
        name: { label: 'Name', kind: 'personName', methods: ['exact', 'fuzzyName'] },
    },
    organizations: {
        organizationName: { label: 'Organization name', kind: 'companyName', methods: ['exact', 'companyName', 'fuzzyName'] },
        tradeName: { label: 'Trade name', kind: 'companyName', methods: ['exact', 'companyName'] },
        gstNumber: { label: 'GSTIN', kind: 'gstin', methods: ['gstin'] },
        panNumber: { label: 'PAN', kind: 'pan', methods: ['pan'] },
        corporateEmails: { label: 'Corporate emails', kind: 'email', methods: ['email'] },
    },
    partnerCompanies: {
        partnerName: { label: 'Partner name', kind: 'companyName', methods: ['exact', 'companyName', 'fuzzyName'] },
        gstNumber: { label: 'GSTIN', kind: 'gstin', methods: ['gstin'] },
        panNumber: { label: 'PAN', kind: 'pan', methods: ['pan'] },
    },
    referrals: {
        mobile: { label: 'Mobile', kind: 'phone', methods: ['phone'] },
        emailAddress: { label: 'Email', kind: 'email', methods: ['email'] },
        name: { label: 'Name', kind: 'personName', methods: ['exact', 'fuzzyName'] },
    },
    products: {
        productName: { label: 'Product name', kind: 'productName', methods: ['exact'] },
    },
};

/**
 * The columns a kind of value can be matched **against**, per target module. Partner emails are left out: they sit in
 * `emailAddressJson`, which has no index.
 */
export const TARGET_FIELDS: Record<ValueKind, Partial<Record<DupModule, string[]>>> = {
    phone: { leads: ['mobile', 'otherPhone'], contacts: ['mobile', 'officePhone'], referrals: ['mobile'] },
    email: { leads: ['emailAddress'], contacts: ['emailAddress'], organizations: ['corporateEmails'], referrals: ['emailAddress'] },
    gstin: { leads: ['gstNumber'], organizations: ['gstNumber'], partnerCompanies: ['gstNumber'] },
    pan: { organizations: ['panNumber'], partnerCompanies: ['panNumber'] },
    companyName: { organizations: ['organizationName', 'tradeName'], partnerCompanies: ['partnerName'] },
    personName: { leads: ['name'], contacts: ['name'], referrals: ['name'] },
    productName: { products: ['productName'] },
};

/** The modules a module's rules may compare with: leads and contacts look at each other (and organizations). */
export const ALLOWED_TARGET_MODULES: Record<DupModule, DupModule[]> = {
    leads: ['leads', 'contacts', 'organizations'],
    contacts: ['contacts', 'leads', 'organizations'],
    organizations: ['organizations'],
    partnerCompanies: ['partnerCompanies'],
    referrals: ['referrals'],
    products: ['products'],
};

/** The kind of value a method compares: its own, or (exact, fuzzyName) the kind of the rule's field. */
export function valueKindOf(method: MatchMethod, fieldKind: ValueKind): ValueKind {
    switch (method) {
        case 'phone':
        case 'email':
        case 'gstin':
        case 'pan':
        case 'companyName':
            return method;
        default:
            return fieldKind;
    }
}

export const MODULE_LABELS: Record<DupModule, string> = {
    leads: 'Leads',
    contacts: 'Contacts',
    organizations: 'Organizations',
    partnerCompanies: 'Partner companies',
    referrals: 'Referrals',
    products: 'Products',
};

/** One record of a module, lower-case, for sentences ("a contact you can't open"). */
export const MODULE_NOUNS: Record<DupModule, { noun: string; article: 'a' | 'an' }> = {
    leads: { noun: 'lead', article: 'a' },
    contacts: { noun: 'contact', article: 'a' },
    organizations: { noun: 'organization', article: 'an' },
    partnerCompanies: { noun: 'partner company', article: 'a' },
    referrals: { noun: 'referral', article: 'a' },
    products: { noun: 'product', article: 'a' },
};

export const METHOD_LABELS: Record<MatchMethod, string> = {
    exact: 'Exact text',
    phone: 'Phone number',
    email: 'Email address',
    gstin: 'GSTIN',
    pan: 'PAN',
    companyName: 'Company name',
    fuzzyName: 'Similar name',
};

/** How a method compares, completing "Compares X with Y: …". */
export const METHOD_DESCRIPTIONS: Record<MatchMethod, string> = {
    exact: 'same text, ignoring case',
    phone: 'same number in E.164 format',
    email: 'same address, ignoring case',
    gstin: 'same GSTIN, ignoring spaces and case',
    pan: 'same PAN, ignoring spaces and case',
    companyName: 'same company name, treating "Pvt Ltd" and "Private Limited" alike',
    fuzzyName: 'similar names (a score of 0.75 or more)',
};

export const ACTION_LABELS: Record<DupAction, string> = { block: 'Block', warn: 'Warn', allow: 'Allow' };

/** What each action does to a save, for the admin page. */
export const ACTION_DESCRIPTIONS: Record<DupAction, string> = {
    block: 'the save is refused',
    warn: 'the user sees the match and can save anyway; the save is audited',
    allow: 'shown while typing only; never stops a save',
};

export const ON_UPDATE_LABELS: Record<OnUpdate, string> = {
    whenChanged: 'Only when the value changes',
    always: 'On every save',
    never: 'Never',
};

export const SCOPE_LABELS: Record<TargetScope, string> = { live: 'Live records', open: 'Open leads', all: 'Including deleted' };

/** The label of a target column: the catalog label of that module's field, else the key. */
export function targetFieldLabel(module: DupModule, field: string): string {
    return FIELD_CATALOG[module][field]?.label ?? field;
}
