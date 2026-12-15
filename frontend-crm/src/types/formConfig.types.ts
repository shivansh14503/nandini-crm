// ─── Admin Form & Dropdown Customization ──────────────────────────────────────
// Mirrors backend-crm/src/modules/form-configs (GET /api/form-configs).

/** In Sales navbar order (leads → opportunities → quotations → organizations → contacts), then the other forms. */
export const CRM_MODULE_KEYS = [
    'leads',
    'opportunities',
    'quotations',
    'organizations',
    'contacts',
    'products',
    'tickets',
    'contracts',
    'development-projects',
    'activities',
    'referrals',
] as const;

export type CrmModuleKey = (typeof CRM_MODULE_KEYS)[number];

/** Modules with a fixed field list and no Form Builder form (backend form-configs/virtualForms.ts, CRM-476): reports cover them like a form's module. */
export const VIRTUAL_FORM_MODULES = ['sub-opportunities'] as const;
export type VirtualFormModule = (typeof VIRTUAL_FORM_MODULES)[number];
/** A module whose fields come from its form, or from a fixed list. */
export type FormModuleKey = CrmModuleKey | VirtualFormModule;
export const isVirtualFormModule = (module: string): module is VirtualFormModule => (VIRTUAL_FORM_MODULES as readonly string[]).includes(module);

export const CRM_MODULE_LABELS: Record<CrmModuleKey, string> = {
    leads: 'Leads',
    opportunities: 'Opportunities',
    quotations: 'Quotations',
    organizations: 'Organizations',
    contacts: 'Contacts',
    products: 'Product Catalog',
    tickets: 'Tickets',
    contracts: 'Contracts',
    'development-projects': 'Development Projects',
    activities: 'Activities',
    referrals: 'Referrals',
};

export type CrmModuleGroupKey = 'sales' | 'support' | 'activities' | 'inventory' | 'all';

export interface CrmModuleGroup {
    key: CrmModuleGroupKey;
    label: string;
    /** Forms of the group, in navbar order, with their navbar name. */
    modules: readonly { key: CrmModuleKey; label: string }[];
}

/** The CRM modules grouped as in the top navbar (components/layout/Navbar.tsx). Covers every CRM_MODULE_KEYS entry. */
export const CRM_MODULE_GROUPS: readonly CrmModuleGroup[] = [
    {
        key: 'sales',
        label: 'Sales',
        modules: [
            { key: 'leads', label: 'Leads' },
            { key: 'opportunities', label: 'Opportunities' },
            { key: 'quotations', label: 'Quotations' },
            { key: 'organizations', label: 'Organizations' },
            { key: 'contacts', label: 'Contacts' },
        ],
    },
    {
        key: 'support',
        label: 'Support',
        modules: [
            { key: 'tickets', label: 'Tickets' },
            { key: 'contracts', label: 'Contracts' },
            { key: 'development-projects', label: 'Development Projects' },
        ],
    },
    { key: 'activities', label: 'Activities', modules: [{ key: 'activities', label: 'All Activities' }] },
    { key: 'inventory', label: 'Inventory', modules: [{ key: 'products', label: 'Product Catalog' }] },
    {
        key: 'all',
        label: 'All',
        modules: [
            { key: 'referrals', label: 'Referrals' },
        ],
    },
];

/** Navbar group of a module. */
export const moduleGroupOf = (module: CrmModuleKey): CrmModuleGroup =>
    CRM_MODULE_GROUPS.find((g) => g.modules.some((m) => m.key === module)) ?? CRM_MODULE_GROUPS[0];

/** Navbar name of a module (e.g. products → "Product Catalog"). */
export const moduleNavLabel = (module: CrmModuleKey): string =>
    moduleGroupOf(module).modules.find((m) => m.key === module)?.label ?? CRM_MODULE_LABELS[module];

/** Control types an admin can pick for a custom field. */
export const CUSTOM_FIELD_TYPES = [
    'text',
    'textarea',
    'number',
    'amount',
    'percentage',
    'phone',
    'email',
    'date',
    'select',
    'multiselect',
    'checkbox',
    'uppercase',
    'pincode',
    /** A record of another module (`validationRules.linkModule`), stored as `{ id, label }` (Jira CRM-395). */
    'recordlink',
] as const;

export type CustomFieldType = (typeof CUSTOM_FIELD_TYPES)[number];

/**
 * Modules a custom "Record link" field may point to (CRM-395; every module with a record page since CRM-397, Documents
 * included). Chosen when the field is created (`validationRules.linkModule`) and fixed after that; records are picked
 * through `GET /api/lookups/record-targets`. Mirrors the backend's `RECORD_LINK_TARGET_MODULES` (recordLinkFields.ts).
 */
export const RECORD_LINK_TARGETS = [
    { module: 'leads', label: 'Lead', moduleLabel: 'Leads' },
    { module: 'opportunities', label: 'Opportunity', moduleLabel: 'Opportunities' },
    { module: 'sub-opportunities', label: 'Sub-opportunity', moduleLabel: 'Sub-opportunities' },
    { module: 'quotations', label: 'Quotation', moduleLabel: 'Quotations' },
    { module: 'organizations', label: 'Organization', moduleLabel: 'Organizations' },
    { module: 'contacts', label: 'Contact', moduleLabel: 'Contacts' },
    { module: 'products', label: 'Product', moduleLabel: 'Product Catalog' },
    { module: 'tickets', label: 'Ticket', moduleLabel: 'Tickets' },
    { module: 'contracts', label: 'Contract', moduleLabel: 'Contracts' },
    { module: 'development-projects', label: 'Development Project', moduleLabel: 'Development Projects' },
    { module: 'activities', label: 'Activity', moduleLabel: 'Activities' },
    { module: 'referrals', label: 'Referral', moduleLabel: 'Referrals' },
    { module: 'documents', label: 'Document', moduleLabel: 'Documents' },
] as const;

export type RecordLinkTarget = (typeof RECORD_LINK_TARGETS)[number];
export type RecordLinkTargetModule = RecordLinkTarget['module'];

/** The module a "Record link" field points to, from its validation rules. */
export const recordLinkTargetOf = (field: { fieldType: string; validationRules?: Record<string, unknown> | null }): RecordLinkTarget | undefined =>
    field.fieldType === 'recordlink' ? RECORD_LINK_TARGETS.find((t) => t.module === field.validationRules?.linkModule) : undefined;

/** Built-in fields can also be lookups, date + time pickers or file uploads. */
export type FieldType = CustomFieldType | 'lookup' | 'datetime' | 'file';

export const FIELD_TYPE_LABELS: Record<FieldType, string> = {
    text: 'Text',
    textarea: 'Text Area',
    number: 'Number',
    amount: 'Amount',
    percentage: 'Percentage',
    phone: 'Phone',
    email: 'Email',
    date: 'Date',
    select: 'Select',
    multiselect: 'Multi-Select',
    checkbox: 'Checkbox',
    uppercase: 'Uppercase Code',
    pincode: 'PIN Code',
    recordlink: 'Record Link',
    lookup: 'Lookup',
    datetime: 'Date & Time',
    file: 'File Upload',
};

export type ConfigFieldSize = 'xs' | 'sm' | 'md' | 'lg' | 'full';
/** Convert Lead's own width of a field: a size, or `'auto'` for none (null there means "as on the record's form"). */
export type ConvertFieldSize = ConfigFieldSize | 'auto';

export interface DropdownOptionDto {
    id: string;
    categoryId: string;
    value: string;
    label: string;
    /** Extra data, e.g. `{ description }` for quotation terms templates. */
    meta: Record<string, unknown> | null;
    sortOrder: number;
    isActive: boolean;
    /** Drives backend logic: can't be archived or renamed (label edits are fine). */
    isSystem: boolean;
    /**
     * Pre-selected on new records (a single-choice field takes the first one in order). A dropdown without one
     * leaves the field empty, so its placeholder shows.
     */
    isDefault: boolean;
}

export interface DropdownCategoryDto {
    id: string;
    key: string;
    label: string;
    /** Owning module, or `shared`. */
    module: CrmModuleKey | 'shared';
    description: string;
    isSystem: boolean;
    /** CRM screens read it directly by key (lead conversion, quick create, quotations). */
    appRequired: boolean;
    /** Its options are fixed (the API only accepts these values, e.g. Yes / No): no options can be added. */
    fixedOptions: boolean;
    /** Why it can't be deleted, or null when an admin may delete it (built-in or not). */
    lockReason: string | null;
    options: DropdownOptionDto[];
    /** Fields whose options come from this category. */
    usedBy: { module: string; fieldKey: string; label: string }[];
}

/**
 * Where a field's value links to (Jira CRM-380): the record's key holding the linked record's id, and that record's
 * module, fixed (`module`) or read from the record (`moduleKey`, an activity's Related To).
 */
export interface RecordLinkSpec {
    /** The record's key holding the linked id; with `inValue`, the key inside the field's own `{ id, label }` value. */
    idKey: string;
    /** A custom "Record link" field (CRM-395): the id is in the field's value, not a key of the record. */
    inValue?: boolean;
    module?: RecordLinkTargetModule;
    moduleKey?: string;
}

export interface FormFieldDefinitionDto {
    id: string;
    module: CrmModuleKey;
    /**
     * RHF name for built-in fields (the column they map to, which never changes); snake_case key inside `customFields`
     * for custom fields, derived from the label by the API (and following it). Internal: shown read-only only to
     * admins in the form builder's field editor (for debugging), never on forms.
     */
    fieldKey: string;
    label: string;
    fieldType: FieldType;
    tabKey: string;
    /** Name of an admin-created tab (null on built-in tabs). */
    tabLabel?: string | null;
    sectionKey: string;
    sectionLabel: string;
    /** Built-in fields: the section the hand-built form renders them in (null for custom fields). */
    defaultSectionKey?: string | null;
    /** Built-in fields: the tab the hand-built form renders them on (null for custom fields). */
    defaultTabKey?: string | null;
    sortOrder: number;
    fieldSize: ConfigFieldSize | null;
    /** null → the form's built-in text. */
    placeholder: string | null;
    /** null → the form's built-in text. */
    hint: string | null;
    defaultValue: string | null;
    isRequired: boolean;
    /** Can't be hidden or made optional. */
    isCoreLocked: boolean;
    /** Built-in field (fixed tab / section / type). */
    isSystem: boolean;
    isActive: boolean;
    isVisibleInForm: boolean;
    isVisibleInDrawer: boolean;
    /**
     * A click on the value opens the linked record's page in a new tab, in lists, drawers and record pages (Jira
     * CRM-380). Only fields with a `recordLink` offer it; missing = off.
     */
    opensRecordInNewTab?: boolean;
    /** The record the field links to (backend RECORD_LINK_FIELDS), or null / missing when it links to none. */
    recordLink?: RecordLinkSpec | null;
    /** Contacts / organizations / opportunities: shown on the Convert Lead form (independent of isVisibleInForm). */
    isVisibleInConvert: boolean;
    /**
     * Convert Lead's own settings (Form Builder › Convert Lead), which leave the record's form as it is. null / missing →
     * the record's form setting applies, so changes made there reach Convert Lead. Read them through
     * `convertSettingsOf` (utils/convertLeadFields.ts).
     */
    convertIsRequired?: boolean | null;
    /** A size, `'auto'` (no width), or null → `fieldSize`. */
    convertFieldSize?: ConvertFieldSize | null;
    /** Convert Lead order (null → the field keeps the place it has on the record's form). */
    convertSortOrder?: number | null;
    /** Convert Lead section (see ConvertSectionDef); null → the field's section on the record's form. */
    convertSectionKey?: string | null;
    dropdownCategoryId: string | null;
    dropdownCategoryKey: string | null;
    validationRules: Record<string, unknown> | null;
    /** A built-in field an admin deleted (kept as an inactive, hidden tombstone). */
    isDeleted?: boolean;
    /**
     * This form's copy of a shared field (Form Builder field editor, CRM-471): its label, key, type, dropdown, texts,
     * default and checks are the shared field's, on every form; placement, width, Required and visibility are this form's.
     */
    sharedFieldId?: string | null;
}

/** A field defined once and placed on several forms (CRM-471). The forms it is on: the fields with its id. */
export interface SharedFieldDto {
    id: string;
    fieldKey: string;
    label: string;
    fieldType: FieldType;
    placeholder: string | null;
    hint: string | null;
    defaultValue: string | null;
    dropdownCategoryKey: string | null;
    validationRules: Record<string, unknown> | null;
    /** Links built-in fields (CRM-535): only label, placeholder, hint and default value are shared; it can't go on other forms. */
    isBuiltIn?: boolean;
}

export interface ModuleTabDefinition {
    key: string;
    label: string;
    /** Admin-created tab (stored through the fields placed on it), shown after the form's built-in tabs. */
    isCustom?: boolean;
}

export interface FormConfigsPayload {
    categories: DropdownCategoryDto[];
    fieldsByModule: Record<CrmModuleKey, FormFieldDefinitionDto[]>;
    moduleTabs: Record<CrmModuleKey, ModuleTabDefinition[]>;
    /** Module settings by module, then key (e.g. `leads.ratingNewLead`); missing = default. */
    moduleSettings?: Partial<Record<CrmModuleKey, Record<string, unknown>>>;
    /** Shared fields (CRM-471), by label. */
    sharedFields?: SharedFieldDto[];
    /** Fixed fields of the modules without a form (CRM-476). */
    virtualFieldsByModule?: Partial<Record<VirtualFormModule, FormFieldDefinitionDto[]>>;
}

/** A section of a module form, as configured. */
export interface ConfiguredSection {
    sectionKey: string;
    sectionLabel: string;
    tabKey: string;
    fields: FormFieldDefinitionDto[];
}

// ── Admin request bodies ─────────────────────────────────────────────────────

export interface CreateCategoryPayload {
    /** The API derives the dropdown's key from it. */
    label: string;
    module: CrmModuleKey | 'shared';
    description?: string;
    options?: string[];
}

export interface UpdateCategoryPayload {
    /** An admin-created dropdown's key follows it (the API derives it). */
    label?: string;
    description?: string | null;
    /** Owning module, or `shared`. */
    module?: CrmModuleKey | 'shared';
}

export interface CreateOptionPayload {
    /** The option's name, which is also the value records store. */
    value: string;
    meta?: Record<string, unknown> | null;
}

export interface UpdateOptionPayload {
    /** Renames the option; the stored value (and records storing it) follow. Refused for system options. */
    label?: string;
    meta?: Record<string, unknown> | null;
    isDefault?: boolean;
}

export interface CreateFieldPayload {
    module: CrmModuleKey;
    /** The API derives the field's key from it (snake_case). */
    label: string;
    fieldType: CustomFieldType;
    tabKey: string;
    /** Name of the tab when it is an admin-created one (ignored on built-in tabs). */
    tabLabel?: string;
    sectionKey?: string;
    sectionLabel: string;
    fieldSize?: ConfigFieldSize | null;
    placeholder?: string;
    hint?: string;
    defaultValue?: string;
    isRequired?: boolean;
    isVisibleInForm?: boolean;
    isVisibleInDrawer?: boolean;
    dropdownCategoryKey?: string;
    newOptions?: string[];
    /** "Record link" fields: `{ linkModule }`, the module whose records the field holds (CRM-395). */
    validationRules?: Record<string, unknown>;
    /** Places this shared field on the form (CRM-471): the API takes its label, type, options, texts and checks from it. */
    sharedFieldId?: string;
}

/** A new shared field (CRM-471), placed on forms afterwards with CreateFieldPayload.sharedFieldId. */
export interface CreateSharedFieldPayload {
    /** The API derives its key from it, the same on every form. */
    label: string;
    fieldType: CustomFieldType;
    placeholder?: string;
    hint?: string;
    defaultValue?: string;
    dropdownCategoryKey?: string;
    newOptions?: string[];
    validationRules?: Record<string, unknown>;
}

export interface UpdateFieldPayload {
    /** A custom field's key follows it: the API moves stored values, filters and PDF paths along. */
    label?: string;
    /** Custom select / multi-select fields only: switches between the two. */
    fieldType?: 'select' | 'multiselect';
    /** Custom fields only. */
    tabKey?: string;
    tabLabel?: string;
    sectionKey?: string;
    sectionLabel?: string;
    fieldSize?: ConfigFieldSize | null;
    placeholder?: string | null;
    hint?: string | null;
    defaultValue?: string | null;
    isRequired?: boolean;
    isVisibleInForm?: boolean;
    isVisibleInDrawer?: boolean;
    /** Fields with a `recordLink` only: a click opens the linked record in a new tab (CRM-380). */
    opensRecordInNewTab?: boolean;
    /** Shown on Convert Lead (contacts / organizations / opportunities). */
    isVisibleInConvert?: boolean;
    /** Convert Lead's own "required" / width; null → back to the record's form setting. */
    convertIsRequired?: boolean | null;
    convertFieldSize?: ConvertFieldSize | null;
    /** The field's section on Convert Lead; null → its section on the record's form. */
    convertSectionKey?: string | null;
    dropdownCategoryKey?: string | null;
    /** The field's rules JSON (its checks, Form Builder › Validations, CRM-449); a Record link keeps its module. */
    validationRules?: Record<string, unknown> | null;
}

/**
 * One of Convert Lead's own sections of a contact / organization / opportunity, stored in that module's setting
 * `convertSections`: a renamed or deleted section of the record's form (by its key), or one made on Convert Lead
 * (`custom`). Sections not listed show as on the record's form. Mirrors convertSectionsSchema in the API.
 */
export interface ConvertSectionDef {
    key: string;
    label: string;
    /** Made on Convert Lead (not a section of the record's form). */
    custom?: boolean;
    /** A section of the record's form that Convert Lead doesn't show (its fields were moved to another one). */
    deleted?: boolean;
}

/** `Compliance & Legal` → `compliance_legal`: key of an admin-created tab (the API accepts ^[a-z][a-z0-9_]{1,39}$). */
export function tabKeyFromLabel(label: string): string {
    const slug = sectionKeyFromLabel(label).slice(0, 36).replace(/_+$/, '');
    if (!slug) return 'custom_tab';
    const key = /^[a-z]/.test(slug) ? slug : `tab_${slug}`;
    return key.length < 2 ? `${key}_tab` : key;
}

/** `PIPELINE & FOLLOW-UP` → `pipeline_follow_up` (same rule as the backend). */
export function sectionKeyFromLabel(label: string): string {
    return label
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 80);
}
