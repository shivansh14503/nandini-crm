import type { DupAction, DupModule, MatchMethod, OnUpdate, TargetScope } from './rules.js';

/**
 * What a duplicate rule (DAT-01, Jira CRM-258) can match: the fields a rule may be on, the columns each kind of value
 * can be matched against, and which modules a module's rules may compare with. Pure: no imports from outside `core/`,
 * because `npm run sync:duplicates` copies this folder to frontend-crm/src/lib/duplicates for the admin page.
 */

/** The kind of value a field holds; `exact` and `fuzzyName` rules take the kind of the rule's field. */
export type ValueKind =
    | 'phone'
    | 'email'
    | 'gstNumber'
    | 'pan'
    | 'companyName'
    | 'personName'
    | 'productName'
    | 'hsnCode'
    | 'manufacturer'
    /** An opportunity's or sub-opportunity's Invoice No (CRM-477). */
    | 'invoiceNo'
    /** Any other form field (CRM-462): compared with the same field of the same module by `value` rules. */
    | 'value';

/**
 * How a `value` rule's field holds its value (CRM-462), from its Form Builder type: text (any case), a number, a date,
 * a ticked box, a set of picked options, a linked record (custom Record Link fields) or a phone number (E.164).
 */
export type ValueType = 'text' | 'number' | 'date' | 'yesNo' | 'options' | 'record' | 'phone';

export interface CatalogField {
    label: string;
    kind: ValueKind;
    /** The match methods a rule on this field may use. */
    methods: MatchMethod[];
    /** Form fields outside the fixed catalog (`value` rules): how the value is held. */
    valueType?: ValueType;
    /** A Form Builder custom field (its value is in the record's custom data). */
    custom?: boolean;
}

/** One module's rule fields by key. */
export type ModuleFieldCatalog = Record<string, CatalogField>;
/** Every module's rule fields: the fixed catalog plus the forms' other fields (`buildRuleFieldCatalog`). */
export type RuleFieldCatalog = Record<DupModule, ModuleFieldCatalog>;

/**
 * The fields with their own comparison (phone, email, GST Number, PAN, names), per module. Every other field of a module's
 * form can have a "Same value" rule too (CRM-462, `buildRuleFieldCatalog`).
 */
export const FIELD_CATALOG: Record<DupModule, Record<string, CatalogField>> = {
    leads: {
        mobile: { label: 'Mobile', kind: 'phone', methods: ['phone'] },
        otherPhone: { label: 'Other phone', kind: 'phone', methods: ['phone'] },
        emailAddress: { label: 'Email', kind: 'email', methods: ['email'] },
        gstNumber: { label: 'GST Number', kind: 'gstNumber', methods: ['gstNumber'] },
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
        gstNumber: { label: 'GST Number', kind: 'gstNumber', methods: ['gstNumber'] },
        panNumber: { label: 'PAN', kind: 'pan', methods: ['pan'] },
        corporateEmails: { label: 'Corporate emails', kind: 'email', methods: ['email'] },
    },
    referrals: {
        mobile: { label: 'Mobile', kind: 'phone', methods: ['phone'] },
        emailAddress: { label: 'Email', kind: 'email', methods: ['email'] },
        name: { label: 'Name', kind: 'personName', methods: ['exact', 'fuzzyName'] },
    },
    products: {
        productName: { label: 'Product name', kind: 'productName', methods: ['exact', 'fuzzyName'] },
        // CRM-456: the product's other short typed fields. Product code is numbered by the CRM; dropdowns, Yes / No fields
        // and prices are shared by many products by design, and long text (description, terms) isn't a matching key.
        hsnCode: { label: 'HSN code', kind: 'hsnCode', methods: ['exact'] },
        manufacturer: { label: 'Manufacturer', kind: 'manufacturer', methods: ['exact'] },
    },
    // CRM-477: only the Invoice No, which an opportunity and its sub-opportunities share (FIXED_FIELDS_ONLY).
    opportunities: {
        invoiceNo: { label: 'Invoice No', kind: 'invoiceNo', methods: ['exact'] },
    },
    'sub-opportunities': {
        invoiceNo: { label: 'Invoice No', kind: 'invoiceNo', methods: ['exact'] },
    },
};

/**
 * Modules whose rules are on the fixed catalog only, without "Same value" rules on their other form fields: an
 * opportunity's other fields are shared by many deals by design, and a sub-opportunity has no form of its own.
 */
export const FIXED_FIELDS_ONLY: ReadonlySet<DupModule> = new Set(['opportunities', 'sub-opportunities']);

/** The columns a kind of value can be matched **against**, per target module. */
export const TARGET_FIELDS: Record<ValueKind, Partial<Record<DupModule, string[]>>> = {
    phone: { leads: ['mobile', 'otherPhone'], contacts: ['mobile', 'officePhone'], referrals: ['mobile'] },
    email: { leads: ['emailAddress'], contacts: ['emailAddress'], organizations: ['corporateEmails'], referrals: ['emailAddress'] },
    gstNumber: { leads: ['gstNumber'], organizations: ['gstNumber'] },
    pan: { organizations: ['panNumber'] },
    companyName: { organizations: ['organizationName', 'tradeName'] },
    personName: { leads: ['name'], contacts: ['name'], referrals: ['name'] },
    productName: { products: ['productName'] },
    hsnCode: { products: ['hsnCode'] },
    manufacturer: { products: ['manufacturer'] },
    invoiceNo: { opportunities: ['invoiceNo'], 'sub-opportunities': ['invoiceNo'] },
    // A `value` rule compares its own field of its own module (`allowedTargetFields`).
    value: {},
};

/** The modules a module's rules may compare with: leads and contacts look at each other (and organizations). */
export const ALLOWED_TARGET_MODULES: Record<DupModule, DupModule[]> = {
    leads: ['leads', 'contacts', 'organizations'],
    contacts: ['contacts', 'leads', 'organizations'],
    organizations: ['organizations'],
    referrals: ['referrals'],
    products: ['products'],
    opportunities: ['opportunities', 'sub-opportunities'],
    'sub-opportunities': ['sub-opportunities', 'opportunities'],
};

/** The kind of value a method compares: its own, or (exact, fuzzyName) the kind of the rule's field. */
export function valueKindOf(method: MatchMethod, fieldKind: ValueKind): ValueKind {
    switch (method) {
        case 'phone':
        case 'email':
        case 'gstNumber':
        case 'pan':
        case 'companyName':
            return method;
        default:
            return fieldKind;
    }
}

/**
 * The columns of `targetModule` a rule on `field` (of `module`, `fieldDef`) compared by `method` may look at. A `value`
 * rule looks at the same field of the same module only.
 */
export function allowedTargetFields(module: DupModule, field: string, fieldDef: CatalogField, method: MatchMethod, targetModule: DupModule): string[] {
    if (method === 'value') return targetModule === module ? [field] : [];
    return TARGET_FIELDS[valueKindOf(method, fieldDef.kind)][targetModule] ?? [];
}

// ── Form fields (CRM-462) ────────────────────────────────────────────────────

/** A form field as the Form Builder defines it (what `buildRuleFieldCatalog` needs of it). */
export interface FormFieldInfo {
    fieldKey: string;
    label: string;
    fieldType: string;
    /** Built-in (a column of the record); false for a Form Builder custom field. */
    isSystem: boolean;
}

/** A form field no rule can be on, and why (the admin page lists it greyed out with the reason). */
export interface UnavailableField {
    key: string;
    label: string;
    reason: string;
}

/** Form field types whose values can't be compared, and why. */
export const UNMATCHABLE_FIELD_TYPES: Readonly<Record<string, string>> = {
    file: "An uploaded file can't be compared with other records' files.",
};

/** How a form field type holds its value, for `value` rules; null when it can't be compared. */
export function valueTypeOf(fieldType: string): ValueType | null {
    switch (fieldType) {
        case 'number':
        case 'amount':
        case 'percentage':
            return 'number';
        case 'date':
        case 'datetime':
            return 'date';
        case 'checkbox':
            return 'yesNo';
        case 'multiselect':
            return 'options';
        case 'recordlink':
            return 'record';
        case 'phone':
            return 'phone';
        default:
            return fieldType in UNMATCHABLE_FIELD_TYPES ? null : 'text';
    }
}

/**
 * Every module's rule fields: the fixed catalog, then each other field of the module's form (built-in or custom, in
 * form order) as a "Same value" field, plus the form fields no rule can be on. Pure: the server builds it from the
 * form configuration, the admin page from the same configuration it loads.
 */
export function buildRuleFieldCatalog(formFields: Partial<Record<DupModule, readonly FormFieldInfo[]>>): {
    fields: RuleFieldCatalog;
    unavailable: Record<DupModule, UnavailableField[]>;
} {
    const fields = {} as RuleFieldCatalog;
    const unavailable = {} as Record<DupModule, UnavailableField[]>;
    for (const key of Object.keys(FIELD_CATALOG) as DupModule[]) {
        const own: ModuleFieldCatalog = { ...FIELD_CATALOG[key] };
        const out: UnavailableField[] = [];
        for (const field of FIXED_FIELDS_ONLY.has(key) ? [] : (formFields[key] ?? [])) {
            if (own[field.fieldKey]) continue;
            const valueType = valueTypeOf(field.fieldType);
            if (!valueType) {
                out.push({ key: field.fieldKey, label: field.label, reason: UNMATCHABLE_FIELD_TYPES[field.fieldType] });
                continue;
            }
            own[field.fieldKey] = { label: field.label, kind: 'value', methods: ['value'], valueType, ...(field.isSystem ? {} : { custom: true }) };
        }
        fields[key] = own;
        unavailable[key] = out;
    }
    return { fields, unavailable };
}

export const MODULE_LABELS: Record<DupModule, string> = {
    leads: 'Leads',
    contacts: 'Contacts',
    organizations: 'Organizations',
    referrals: 'Referrals',
    products: 'Product Catalog',
    opportunities: 'Opportunities',
    'sub-opportunities': 'Sub-opportunities',
};

/** One record of a module, lower-case, for sentences ("a contact you can't open"). */
export const MODULE_NOUNS: Record<DupModule, { noun: string; article: 'a' | 'an' }> = {
    leads: { noun: 'lead', article: 'a' },
    contacts: { noun: 'contact', article: 'a' },
    organizations: { noun: 'organization', article: 'an' },
    referrals: { noun: 'referral', article: 'a' },
    products: { noun: 'product', article: 'a' },
    opportunities: { noun: 'opportunity', article: 'an' },
    'sub-opportunities': { noun: 'sub-opportunity', article: 'a' },
};

export const METHOD_LABELS: Record<MatchMethod, string> = {
    exact: 'Exact text',
    phone: 'Phone number',
    email: 'Email address',
    gstNumber: 'GST Number',
    pan: 'PAN',
    companyName: 'Company name',
    fuzzyName: 'Similar name',
    value: 'Same value',
};

/** How a method compares, completing "Compares X with Y: …". */
export const METHOD_DESCRIPTIONS: Record<MatchMethod, string> = {
    exact: 'same text, ignoring case',
    phone: 'same number in E.164 format',
    email: 'same address, ignoring case',
    gstNumber: 'same GST Number, ignoring spaces and case',
    pan: 'same PAN, ignoring spaces and case',
    companyName: 'same company name, treating "Pvt Ltd" and "Private Limited" alike',
    fuzzyName: 'similar names (a score of 0.75 or more)',
    value: 'the same value',
};

/** How a `value` rule compares, per kind of field (completes "Compares X with Y: …"). */
export const VALUE_TYPE_DESCRIPTIONS: Record<ValueType, string> = {
    text: 'same text, ignoring case and spaces at the ends',
    number: 'same number',
    date: 'same date',
    yesNo: 'both ticked',
    options: 'same options picked',
    record: 'same linked record',
    phone: 'same number in E.164 format',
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

export const SCOPE_LABELS: Record<TargetScope, string> = { live: 'Live records', open: 'Open leads' };

/** The label of a target column: the catalog label of that module's field, else the key. */
export function targetFieldLabel(module: DupModule, field: string, catalog: Partial<RuleFieldCatalog> = FIELD_CATALOG): string {
    return catalog[module]?.[field]?.label ?? FIELD_CATALOG[module][field]?.label ?? field;
}
