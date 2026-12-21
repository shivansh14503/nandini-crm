import type { DropdownCategoryDto, FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { formFieldsOf } from '../form-configs/virtualForms.js';
import { HttpError } from '../../utils/httpError.js';
import { distinctFieldLabels } from '../conditions/core/conditions.js';
import type { MassModuleKey } from './massAction.modules.js';

/**
 * Which fields "Set a field" of a mass update (DAT-03) may change, and the value checks done once when a run starts.
 * Pure (unit tested in massAction.fields.test.ts). Every record is still written through its module's service, which
 * validates the value again with the record's own rules.
 */

/** Field types a mass update can set (lookups, date-times and files need their own write paths). */
export const MASS_FIELD_TYPES: ReadonlySet<string> = new Set([
    'select',
    'multiselect',
    'checkbox',
    'date',
    'text',
    'uppercase',
    'textarea',
    'number',
    'amount',
    'percentage',
    'email',
    'phone',
    'pincode',
]);

/**
 * Built-in fields no module may mass-set, whatever their type:
 * - record numbers (Document Series, unique);
 * - Assigned To (that is "Change owner");
 * - the record's name and the names / numbers that identify it or are written through to linked records
 *   (contact and referral names, organization names, unique mobile numbers and tax ids);
 * - linked-record copies (organization / contact names and their phone / email);
 * - address blocks (country / state are ISO codes that go together) and email lists.
 */
const COMMON_DENYLIST = [
    'leadCode',
    'opportunityCode',
    'quotationCode',
    'accountCode',
    'contactCode',
    'productCode',
    'ticketNumber',
    'contractNumber',
    'documentNo',
    'assignedTo',
    'name',
    'organizationName',
    'productName',
    'contact',
    'contactNumber',
    'contactEmail',
    'mobile',
    'emailAddress',
    'gstNumber',
    'panNumber',
    'tanNumber',
    'cinNo',
    'msmeRegnNumber',
    'primaryCountry',
    'primaryState',
    'primaryCity',
    'primaryPostalCode',
    'primaryAddress',
    'otherCountry',
    'otherState',
    'otherCity',
    'otherPostalCode',
    'otherAddress',
    'billingCountry',
    'billingState',
    'billingCity',
    'billingPostalCode',
    'billingAddress',
    'shippingCountry',
    'shippingState',
    'shippingCity',
    'shippingPostalCode',
    'shippingAddress',
    'accountAddress',
] as const;

/**
 * Modules whose fields "Set a field" may set: the Mass Update modules, and for workflows development projects
 * (CRM-638) and sub-opportunities (CRM-640).
 */
export type SettableModuleKey = MassModuleKey | 'development-projects' | 'sub-opportunities';

/**
 * Built-in fields with side effects or system meaning, per module. Extend a list (with the reason) when a field
 * turns out to need its own write path.
 */
export const MASS_FIELD_DENYLIST: Readonly<Record<SettableModuleKey, readonly string[]>> = {
    leads: [
        ...COMMON_DENYLIST,
        // Status closes leads and drives the follow-up; Rating is system-set; a Customer Response records a follow-up
        // (with its Remarks); the next follow-up moves the follow-up activity.
        'status',
        'rating',
        'ratingReason',
        'customerResponse',
        'remarks',
        'nextFollowupDate',
        'nextFollowupTime',
        // Lead Source is paired with Referred By / Partner Company.
        'leadSource',
    ],
    contacts: [
        ...COMMON_DENYLIST,
        // Making a contact primary demotes every other primary contact of its organization (one per organization).
        'isPrimaryContact',
    ],
    organizations: [
        ...COMMON_DENYLIST,
        // Customer Type is paired with Nature of Partner; Lead Source with its referral details.
        'customerType',
        'natureOfPartner',
        'leadSource',
    ],
    opportunities: [
        ...COMMON_DENYLIST,
        // Stages close the deal and move quotations; categories must keep the line items in them; a Customer
        // Response records a follow-up; the next follow-up moves the follow-up activity.
        'salesStage',
        'quoteStage',
        'productCategory',
        'customerResponse',
        'remarks',
        'nextFollowupDate',
        'nextFollowupTime',
        // Lead Source is paired with Referred By / Partner Company.
        'leadSource',
        // Amounts worked out from the line items, the commission pair and the payee bank details checked together.
        'actualBeforeTax',
        // Each deal's advance is checked against its own Actual (Before Tax) (Field Rules, CRM-388).
        'advanceAmount',
        'commission',
        'commissionAmount',
        'commissionType',
        'accountName',
        'accountNo',
        'bankName',
        'ifscCode',
        // The opportunity's document (Documents module) is written from these together.
        'addDocument',
        'documentDate',
        'documentFile',
    ],
    quotations: [
        ...COMMON_DENYLIST,
        // Quotation Date + Validity give Valid Until; the issuing company picks the numbering and PDF letterhead;
        // terms templates fill their description text; the stage follows the opportunity.
        'quotationDate',
        'validationPeriod',
        'validUntil',
        'company',
        'quoteStage',
        'termsAndCondition',
        'paymentTerms',
        // Totals worked out from the line items.
        'subtotal',
        'totalTax',
        'grandTotal',
        // Copied from the linked opportunity (opportunityId): its name; and the Product Category, which the line items
        // follow (CRM-253), so it changes on the quotation form only.
        'opportunity',
        'productCategory',
        // Shown from the linked organization, not stored on the quotation (CRM-242).
        'tradeName',
    ],
    contracts: [
        ...COMMON_DENYLIST,
        // Amounts of the contract and its bill; the period sets the end and renewal dates.
        'contractValue',
        'billAmount',
        'contractPeriod',
    ],
    tickets: [...COMMON_DENYLIST],
    referrals: [...COMMON_DENYLIST],
    activities: [
        ...COMMON_DENYLIST,
        // Times, attendees and status drive calendar sync and the follow-up of the lead / opportunity.
        'startAt',
        'endAt',
        'allDay',
        'attendees',
        'status',
        'customerResponse',
    ],
    products: [
        ...COMMON_DENYLIST,
        // Prices are per product, and so is a product's own discount limit (Maximum Discount itself can be set).
        'cost',
        'mrp',
        'msp',
        'maxDiscountPercent',
        // Making a product Inactive needs a reason (and the Sales admin area), which "Set a field" can't send.
        'status',
    ],
    // Workflows only (CRM-638): Mass Update doesn't offer development projects.
    'development-projects': [
        ...COMMON_DENYLIST,
        // The checklist lines and the files have their own write paths; Advance Amount goes with Advance Received
        // (Field Rules, CRM-607).
        'requirements',
        'advanceReceived',
        'advanceAmount',
        'sampleDataFiles',
        'lastRunningTdlFiles',
        'excelTemplateFiles',
    ],
    // Workflows only (CRM-640): a sub-opportunity's own fields are Invoice No and Invoice Date (its lines aren't a
    // field); Status moves by Mark as Closed Won, and the totals follow the lines.
    'sub-opportunities': [
        'status',
        'closedWonAt',
        'closedWonBy',
        'totalAmount',
        'totalDiscount',
        'subtotal',
        'lumpSumDiscount',
        'actualBeforeTax',
        'totalTax',
        'roundOffAmount',
        'grandTotal',
    ],
};

/** One field "Set a field" offers (GET /api/admin/mass-actions/fields). */
export interface MassFieldDto {
    key: string;
    label: string;
    fieldType: string;
    isCustom: boolean;
    isRequired: boolean;
    dropdownCategoryKey: string | null;
}

/** The module's form fields a mass update may set: active and on the form, of a settable type, not denylisted. */
export function massSettableFieldDefs(module: SettableModuleKey, configs: FormConfigsPayload): FormFieldDefinitionDto[] {
    const denied = new Set(MASS_FIELD_DENYLIST[module]);
    return formFieldsOf(configs, module)
        .filter((f) => !f.isDeleted && f.isActive && f.isVisibleInForm && MASS_FIELD_TYPES.has(f.fieldType))
        .filter((f) => !(f.isSystem && denied.has(f.fieldKey)))
        .sort((a, b) => a.label.localeCompare(b.label));
}

export function massSettableFields(module: SettableModuleKey, configs: FormConfigsPayload): MassFieldDto[] {
    const defs = massSettableFieldDefs(module, configs);
    // Two fields named alike (billing and shipping Country) carry their section.
    const labels = distinctFieldLabels(defs);
    return defs
        .map((f) => ({
            key: f.fieldKey,
            label: labels.get(f.fieldKey) ?? f.label,
            fieldType: f.fieldType,
            isCustom: !f.isSystem,
            isRequired: f.isRequired,
            dropdownCategoryKey: f.dropdownCategoryKey,
        }))
        .sort((a, b) => a.label.localeCompare(b.label));
}

/** The label of the module's owner field ("Assigned To", "Contract Manager"); null when it has none (products). */
export function ownerLabelOf(module: SettableModuleKey, configs: FormConfigsPayload, hasOwner: boolean): string | null {
    if (!hasOwner) return null;
    const field = formFieldsOf(configs, module).find((f) => f.fieldKey === 'assignedTo' && !f.isDeleted);
    return field?.label?.trim() || 'Assigned To';
}

// ── Values ───────────────────────────────────────────────────────────────────

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const AMOUNT_PATTERN = /^\d+(\.\d{1,2})?$/;
/** The validator's cap on short text (long text has none). */
const MAX_TEXT = 500;

const isCalendarDay = (value: string) => DAY_PATTERN.test(value) && new Date(`${value}T00:00:00.000Z`).toISOString().slice(0, 10) === value;

const valueError = (message: string) =>
    new HttpError(message, 400, { code: 'VALIDATION_ERROR', errors: [{ message, path: ['value'] }] });

function categoryOf(field: FormFieldDefinitionDto, configs: FormConfigsPayload): DropdownCategoryDto | undefined {
    if (field.dropdownCategoryId) return configs.categories.find((c) => c.id === field.dropdownCategoryId);
    return field.dropdownCategoryKey ? configs.categories.find((c) => c.key === field.dropdownCategoryKey) : undefined;
}

/** The value a cleared field gets: an empty list, unticked, or null. */
export function clearedValue(field: Pick<FormFieldDefinitionDto, 'fieldType'>): unknown {
    if (field.fieldType === 'multiselect') return [];
    if (field.fieldType === 'checkbox') return false;
    return null;
}

const isEmpty = (value: unknown) =>
    value === undefined || value === null || value === false || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);

/**
 * The value to write, in the shape the record's form sends (option values, `YYYY-MM-DD`, numbers as text), or a
 * 400 `VALIDATION_ERROR` on `value`. `null` (or an empty list) clears the field, refused for a required one.
 * `today` (`YYYY-MM-DD`, business timezone): custom date fields can't be set to a past day, as on the form.
 */
export function normalizeMassValue(field: FormFieldDefinitionDto, raw: unknown, configs: FormConfigsPayload, today: string): unknown {
    const { label } = field;
    const clearing = raw === null || raw === undefined || (typeof raw === 'string' && raw.trim() === '') || (Array.isArray(raw) && raw.length === 0);
    if (clearing) {
        if (field.isRequired) throw valueError(`${label} is required, so it can't be cleared.`);
        return clearedValue(field);
    }
    const options = () => {
        const category = categoryOf(field, configs);
        return category ? new Map(category.options.filter((o) => o.isActive).map((o) => [o.value, o.label])) : null;
    };
    switch (field.fieldType) {
        case 'select': {
            if (typeof raw !== 'string') throw valueError(`${label} must be one of its options.`);
            const value = raw.trim();
            const active = options();
            if (active && !active.has(value)) throw valueError(`${label}: "${value}" is not an available option.`);
            if (value.length > MAX_TEXT) throw valueError(`${label} cannot exceed ${MAX_TEXT} characters.`);
            return value;
        }
        case 'multiselect': {
            if (!Array.isArray(raw) || !raw.every((v) => typeof v === 'string' && v.trim())) throw valueError(`${label} must be a list of its options.`);
            const values = [...new Set(raw.map((v: string) => v.trim()))];
            const active = options();
            const invalid = active ? values.filter((v) => !active.has(v)) : [];
            if (invalid.length > 0) throw valueError(`${label}: "${invalid.join('", "')}" ${invalid.length === 1 ? 'is not an available option' : 'are not available options'}.`);
            return values;
        }
        case 'checkbox':
            if (typeof raw !== 'boolean') throw valueError(`${label} must be Yes or No.`);
            if (!raw && field.isRequired) throw valueError(`${label} is required, so it can't be cleared.`);
            return raw;
        case 'date': {
            if (typeof raw !== 'string' || !isCalendarDay(raw.trim())) throw valueError(`${label} must be a date (YYYY-MM-DD).`);
            const day = raw.trim();
            if (!field.isSystem && day < today) throw valueError(`${label} cannot be in the past.`);
            return day;
        }
        case 'number':
        case 'amount':
        case 'percentage': {
            const n = typeof raw === 'number' ? raw : typeof raw === 'string' && raw.trim() ? Number(raw.trim()) : Number.NaN;
            if (!Number.isFinite(n)) throw valueError(`${label} must be a number.`);
            if (field.fieldType !== 'number' && (n < 0 || !AMOUNT_PATTERN.test(String(n)))) {
                throw valueError(`${label} must be a non-negative amount with up to 2 decimals.`);
            }
            if (field.fieldType === 'percentage' && n > 100) throw valueError(`${label} must be between 0 and 100.`);
            return String(n);
        }
        default: {
            if (typeof raw !== 'string' && typeof raw !== 'number') throw valueError(`${label} must be text.`);
            let value = String(raw).trim();
            if (field.fieldType !== 'textarea' && value.length > MAX_TEXT) throw valueError(`${label} cannot exceed ${MAX_TEXT} characters.`);
            if (field.fieldType === 'email' && !EMAIL_PATTERN.test(value)) throw valueError(`${label} must be a valid email address.`);
            if (field.fieldType === 'uppercase') value = value.toUpperCase();
            return value;
        }
    }
}

/** Whether a record's current value already is the target (so the record is skipped as "Already set"). */
export function sameMassValue(fieldType: string, current: unknown, target: unknown): boolean {
    if (isEmpty(target)) return fieldType === 'checkbox' ? current !== true && current !== 'true' : isEmpty(current);
    if (isEmpty(current)) return false;
    switch (fieldType) {
        case 'multiselect': {
            const a = Array.isArray(current) ? current.map((v) => String(v).trim()) : [String(current).trim()];
            const b = (target as string[]).map((v) => v.trim());
            return a.length === b.length && b.every((v) => a.includes(v));
        }
        case 'checkbox':
            return (current === true || current === 'true') === target;
        case 'number':
        case 'amount':
        case 'percentage':
            return Number(String(current).replace(/,/g, '')) === Number(target);
        case 'date':
            return String(current).slice(0, 10) === target;
        default:
            return String(current).trim() === String(target).trim();
    }
}

/** The value as the history list shows it (option labels, Yes / No), at most 80 characters. */
export function massValueLabel(field: FormFieldDefinitionDto, value: unknown, configs: FormConfigsPayload): string {
    const labels = new Map((categoryOf(field, configs)?.options ?? []).map((o) => [o.value, o.label]));
    let text: string;
    if (Array.isArray(value)) text = value.map((v) => labels.get(String(v)) ?? String(v)).join(', ');
    else if (typeof value === 'boolean') text = value ? 'Yes' : 'No';
    else text = labels.get(String(value)) ?? String(value ?? '');
    return text.length > 80 ? `${text.slice(0, 77)}...` : text;
}

// ── Bulk update dialog (CRM-467) ─────────────────────────────────────────────

/** The owner field's key: a Bulk update changes it like "Change owner" (SEC-07 checked), in the same save. */
export const OWNER_FIELD_KEY = 'assignedTo';

/** One field of a list's Bulk update dialog, in the form's order, with its section. */
export interface BulkFieldDto extends MassFieldDto {
    /** `user` for the owner field (Assigned To, Contract Manager…). */
    fieldType: string;
    sectionKey: string;
    sectionLabel: string;
    /** Taken out of the dialog by an admin (Form Builder › Bulk Actions); listed so that tab can switch it back on. */
    hidden: boolean;
}

/**
 * The fields a list's Bulk update can set, in the form's order (tab, then position) with their section: the owner
 * field (modules that have one) and every mass-settable field (`massSettableFieldDefs`: the same keys, labels and
 * checks as the form; fields with side effects, unique values and record numbers are never offered). `hidden`: the
 * admin's Form Builder › Bulk Actions choice (`hiddenFields`).
 */
export function bulkUpdateFields(module: MassModuleKey, configs: FormConfigsPayload, hasOwner: boolean, hiddenFields: ReadonlySet<string>): BulkFieldDto[] {
    const fields = configs.fieldsByModule[module] ?? [];
    const settable = new Set(massSettableFieldDefs(module, configs).map((f) => f.fieldKey));
    const owner = hasOwner ? fields.find((f) => f.fieldKey === OWNER_FIELD_KEY && !f.isDeleted && f.isActive && f.isVisibleInForm) : undefined;
    const tabOrder = new Map((configs.moduleTabs?.[module] ?? []).map((t, i) => [t.key, i]));
    const picked = fields
        .filter((f) => f === owner || (!f.isDeleted && settable.has(f.fieldKey)))
        .sort((a, b) => (tabOrder.get(a.tabKey) ?? 999) - (tabOrder.get(b.tabKey) ?? 999) || a.sortOrder - b.sortOrder);
    const labels = distinctFieldLabels(picked);
    return picked.map((f) => ({
        key: f.fieldKey,
        label: labels.get(f.fieldKey) ?? f.label,
        fieldType: f === owner ? 'user' : f.fieldType,
        isCustom: !f.isSystem,
        isRequired: f.isRequired,
        dropdownCategoryKey: f === owner ? null : f.dropdownCategoryKey,
        sectionKey: f.sectionKey,
        sectionLabel: f.sectionLabel,
        hidden: hiddenFields.has(f.fieldKey),
    }));
}
