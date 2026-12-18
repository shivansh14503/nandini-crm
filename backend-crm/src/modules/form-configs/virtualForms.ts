import type { CrmModuleKey } from './formConfig.defaults.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from './formConfig.service.js';

/**
 * Modules with a fixed set of fields but no Form Builder form (Jira CRM-476): a sub-opportunity shows its parent's
 * form and only adds its own number, status, invoice and totals. Reports read them through the same pieces as a
 * form's fields (`formFieldsOf`: export columns, filter fields, groupings, totals), so a report on sub-opportunities
 * works like one on any other module. Admins can't add, move or relabel these fields.
 */

export const VIRTUAL_FORM_MODULES = ['sub-opportunities'] as const;
export type VirtualFormModule = (typeof VIRTUAL_FORM_MODULES)[number];
/** A module whose fields come from its form, or from the fixed list here. */
export type FormModuleKey = CrmModuleKey | VirtualFormModule;

export const isVirtualFormModule = (module: string): module is VirtualFormModule => (VIRTUAL_FORM_MODULES as readonly string[]).includes(module);

type FieldSpec = [fieldKey: string, label: string, fieldType: string, section: string];

const SECTION_DETAILS = 'Sub-opportunity Details';
const SECTION_TOTALS = 'Totals';

/** A sub-opportunity's own fields, in the order reports offer them (the record page's labels). */
const SUB_OPPORTUNITY_FIELDS: readonly FieldSpec[] = [
    ['status', 'Status', 'text', SECTION_DETAILS],
    ['invoiceNo', 'Invoice No', 'text', SECTION_DETAILS],
    ['invoiceDate', 'Invoice Date', 'date', SECTION_DETAILS],
    ['closedWonAt', 'Closed Won On', 'datetime', SECTION_DETAILS],
    ['closedWonBy', 'Closed Won By', 'text', SECTION_DETAILS],
    ['cancelledAt', 'Cancelled On', 'datetime', SECTION_DETAILS],
    ['cancelledBy', 'Cancelled By', 'text', SECTION_DETAILS],
    ['cancellationReason', 'Cancellation Reason', 'textarea', SECTION_DETAILS],
    ['totalAmount', 'Gross Amount', 'amount', SECTION_TOTALS],
    ['totalDiscount', 'Discount', 'amount', SECTION_TOTALS],
    ['subtotal', 'Total Taxable Amount', 'amount', SECTION_TOTALS],
    ['lumpSumDiscount', 'Lump Sum Discount', 'amount', SECTION_TOTALS],
    ['actualBeforeTax', 'Actual (Before Tax)', 'amount', SECTION_TOTALS],
    ['totalTax', 'GST', 'amount', SECTION_TOTALS],
    ['roundOffAmount', 'Round Off', 'amount', SECTION_TOTALS],
    ['grandTotal', 'Grand Total', 'amount', SECTION_TOTALS],
];

const TAB = { key: 'basic', label: 'BASIC' } as const;

function toField(module: VirtualFormModule, [fieldKey, label, fieldType, section]: FieldSpec, sortOrder: number): FormFieldDefinitionDto {
    const sectionKey = section.toLowerCase().replace(/[^a-z0-9]+/g, '_');
    return {
        id: `${module}:${fieldKey}`,
        module,
        fieldKey,
        label,
        fieldType,
        tabKey: TAB.key,
        tabLabel: TAB.label,
        sectionKey,
        sectionLabel: section,
        defaultSectionKey: sectionKey,
        defaultTabKey: TAB.key,
        sortOrder,
        fieldSize: null,
        placeholder: null,
        hint: null,
        defaultValue: null,
        isRequired: false,
        isCoreLocked: true,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isVisibleInDrawer: true,
        opensRecordInNewTab: false,
        recordLink: null,
        isVisibleInConvert: false,
        convertIsRequired: null,
        convertFieldSize: null,
        convertSortOrder: null,
        convertSectionKey: null,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        validationRules: null,
        isDeleted: false,
        sharedFieldId: null,
    };
}

/** Each virtual module's fields, as form fields. Treat as read-only. */
export const VIRTUAL_FORM_FIELDS: Readonly<Record<VirtualFormModule, readonly FormFieldDefinitionDto[]>> = {
    'sub-opportunities': SUB_OPPORTUNITY_FIELDS.map((spec, i) => toField('sub-opportunities', spec, i + 1)),
};

/** A module's fields: its form's (from the configuration), or a virtual module's fixed list. */
export function formFieldsOf(configs: Pick<FormConfigsPayload, 'fieldsByModule'>, module: FormModuleKey): readonly FormFieldDefinitionDto[] {
    return isVirtualFormModule(module) ? VIRTUAL_FORM_FIELDS[module] : (configs.fieldsByModule[module] ?? []);
}

/** A module's tabs: its form's, or a virtual module's one tab. */
export function formTabsOf(configs: Pick<FormConfigsPayload, 'moduleTabs'>, module: FormModuleKey): readonly { key: string; label: string; isCustom?: boolean }[] {
    return isVirtualFormModule(module) ? [TAB] : (configs.moduleTabs[module] ?? []);
}
