import { formatDay, formatMoney, formatNumber, formatWallClock, type DisplayFormats } from '../../company-formats/core/displayFormats.js';
import { formattedTextToPlain } from '../../pdf/document/formattedText.js';

/**
 * Merge fields (admin plan F-04, docs/system-design.md §3.10): the `{{…}}` tags an admin writes into email, WhatsApp,
 * SMS, notification and workflow texts, and the one renderer that fills them in.
 *
 * A tag is a dotted path into the merge data, with an optional fallback after a bar:
 * `{{lead.name}}`, `{{owner.firstName}}`, `{{contact.firstName | there}}`. The catalog of one module lists every
 * path it offers, built from the Form Builder (labels, keys and custom fields follow the admin's form), then the
 * related records, the assigned user, the sender, the company and the system values.
 *
 * Values are written in Company Formats (dates, times, numbers, money), dropdown values show their option label and
 * usernames the person's name. A tag the catalog doesn't know stays in the text exactly as typed, so a typo is
 * visible in the message rather than silently dropped; a known field with no value becomes the fallback (or nothing).
 *
 * Pure apart from `Intl`: the frontend gets an exact copy (frontend-crm/src/lib/merge-fields, written by
 * `npm run sync:merge-fields`; contractSync.test.ts fails while the copies differ), so previews match what is sent.
 */

// ─── Model ──────────────────────────────────────────────────────────────────────

/** How a value is written. `user` is a username shown as the person's name. */
export const MERGE_VALUE_KINDS = ['text', 'longText', 'number', 'money', 'percent', 'date', 'datetime', 'boolean', 'options', 'user'] as const;
export type MergeValueKind = (typeof MERGE_VALUE_KINDS)[number];

export interface MergeOption {
    value: string;
    label: string;
}

export interface MergeField {
    /** The path written between the braces: `lead.name`. */
    key: string;
    label: string;
    kind: MergeValueKind;
    /** Option labels of a dropdown field (`options`). */
    options?: readonly MergeOption[];
}

export interface MergeFieldGroup {
    /** The first segment of its fields' keys: `lead`, `organization`, `owner`, `company`. */
    key: string;
    label: string;
    fields: MergeField[];
}

export interface MergeCatalog {
    module: string;
    groups: MergeFieldGroup[];
}

/** One module's record group key and label (the tag prefix: `{{lead.name}}`), and the field holding its record No. */
export const MERGE_MODULES: Readonly<Record<string, { key: string; label: string; codeField?: string }>> = {
    leads: { key: 'lead', label: 'Lead', codeField: 'leadCode' },
    opportunities: { key: 'opportunity', label: 'Opportunity', codeField: 'opportunityCode' },
    quotations: { key: 'quotation', label: 'Quotation', codeField: 'quotationCode' },
    organizations: { key: 'organization', label: 'Organization', codeField: 'accountCode' },
    contacts: { key: 'contact', label: 'Contact', codeField: 'contactCode' },
    products: { key: 'product', label: 'Product', codeField: 'productCode' },
    tickets: { key: 'ticket', label: 'Ticket', codeField: 'ticketNumber' },
    contracts: { key: 'contract', label: 'Contract', codeField: 'contractNumber' },
    'development-projects': { key: 'developmentProject', label: 'Development Project', codeField: 'projectNumber' },
    activities: { key: 'activity', label: 'Activity' },
    referrals: { key: 'referral', label: 'Referral' },
    // Workflow texts only (CRM-640): its own fields are the fixed list of a sub-opportunity (no Form Builder form).
    'sub-opportunities': { key: 'subOpportunity', label: 'Sub-opportunity', codeField: 'subOpportunityCode' },
};

export interface MergeRelation {
    /** Group key and tag prefix: `{{organization.name}}`. */
    key: string;
    label: string;
    /** The related record's module (its fields come from that module's form). */
    module: string;
    /** The record field holding the related record's id. */
    idField: string;
}

/** Records a module's texts can reach through the record (one level, by id). */
export const MERGE_RELATIONS: Readonly<Record<string, readonly MergeRelation[]>> = {
    opportunities: [
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
    ],
    quotations: [
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
        { key: 'opportunity', label: 'Opportunity', module: 'opportunities', idField: 'opportunityId' },
    ],
    contacts: [{ key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' }],
    tickets: [
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
    ],
    contracts: [
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
        { key: 'opportunity', label: 'Opportunity', module: 'opportunities', idField: 'opportunityId' },
    ],
    'development-projects': [
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
    ],
    activities: [
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
    ],
    // The parent opportunity, and its organization and contact (the record carries their ids, CRM-640).
    'sub-opportunities': [
        { key: 'opportunity', label: 'Opportunity', module: 'opportunities', idField: 'opportunityId' },
        { key: 'organization', label: 'Organization', module: 'organizations', idField: 'organizationId' },
        { key: 'contact', label: 'Contact', module: 'contacts', idField: 'contactId' },
    ],
};

/** A CRM user's fields, under `owner` (the record's Assigned To) and `sender` (who sends the text). */
export const USER_MERGE_FIELDS: readonly { key: string; label: string }[] = [
    { key: 'fullName', label: 'Full Name' },
    { key: 'firstName', label: 'First Name' },
    { key: 'lastName', label: 'Last Name' },
    { key: 'email', label: 'Email' },
    { key: 'phone', label: 'Mobile' },
    { key: 'officePhone', label: 'Office Phone' },
    { key: 'jobTitle', label: 'Job Title' },
    { key: 'department', label: 'Department' },
];

/** The principal company's fields (Admin › Company Details), under `company`. */
export const COMPANY_MERGE_FIELDS: readonly { key: string; label: string }[] = [
    { key: 'name', label: 'Company Name' },
    { key: 'phone', label: 'Phone' },
    { key: 'email', label: 'Email' },
    { key: 'website', label: 'Website' },
    { key: 'address', label: 'Address' },
    { key: 'city', label: 'City' },
    { key: 'state', label: 'State' },
    { key: 'postalCode', label: 'Postal Code' },
    { key: 'gstNumber', label: 'GST Number' },
    { key: 'pan', label: 'PAN' },
];

export const SYSTEM_MERGE_FIELDS: readonly MergeField[] = [
    { key: 'system.today', label: 'Today', kind: 'date' },
    { key: 'system.now', label: 'Date and Time Now', kind: 'datetime' },
    { key: 'system.appName', label: 'App Name', kind: 'text' },
];

// ─── Catalog ────────────────────────────────────────────────────────────────────

/** The parts of a Form Builder field the catalog needs (backend FormFieldDefinitionDto / frontend the same type). */
export interface MergeFormField {
    fieldKey: string;
    label: string;
    fieldType: string;
    isActive: boolean;
    dropdownCategoryKey?: string | null;
}

export interface MergeDropdown {
    key: string;
    options: readonly { value: string; label?: string | null; isActive?: boolean }[];
}

/** Fields holding a CRM username: written as the person's name. */
export const USER_VALUE_FIELD_KEYS: ReadonlySet<string> = new Set(['assignedTo', 'leadGivenBy', 'createdBy', 'updatedBy']);
const NUMBER_KINDS: Readonly<Record<string, MergeValueKind>> = { number: 'number', amount: 'money', percentage: 'percent' };

/** How a Form Builder field type is written; undefined for types a text can't show (uploaded files). */
export function mergeKindOf(fieldType: string, hasDropdown: boolean): MergeValueKind | undefined {
    if (fieldType === 'file') return undefined;
    if (fieldType === 'select' || fieldType === 'multiselect') return hasDropdown ? 'options' : 'text';
    if (fieldType === 'date') return 'date';
    if (fieldType === 'datetime') return 'datetime';
    if (fieldType === 'checkbox') return 'boolean';
    if (fieldType === 'textarea') return 'longText';
    return NUMBER_KINDS[fieldType] ?? 'text';
}

/**
 * One record group: the module's active Form Builder fields (custom ones included) as `<prefix>.<fieldKey>`, then
 * the record fields every module has (Date Created, Date Modified, Created By, Link, and Record No. for modules with
 * a `codeField` the form doesn't show) when the form lacks them. Inactive options keep their labels: a record may
 * still hold one.
 */
export function mergeFieldsFromForm(prefix: string, fields: readonly MergeFormField[], dropdowns: readonly MergeDropdown[], codeField?: string): MergeField[] {
    const byKey = new Map(dropdowns.map((d) => [d.key, d]));
    const out: MergeField[] = [];
    for (const f of fields) {
        if (!f.isActive) continue;
        const dropdown = f.dropdownCategoryKey ? byKey.get(f.dropdownCategoryKey) : undefined;
        const kind = USER_VALUE_FIELD_KEYS.has(f.fieldKey) ? 'user' : mergeKindOf(f.fieldType, Boolean(dropdown));
        if (!kind) continue;
        const field: MergeField = { key: `${prefix}.${f.fieldKey}`, label: f.label, kind };
        if (kind === 'options' && dropdown) field.options = dropdown.options.map((o) => ({ value: o.value, label: o.label || o.value }));
        out.push(field);
    }
    const has = new Set(out.map((f) => f.key));
    if (codeField && has.has(`${prefix}.${codeField}`)) has.add(`${prefix}.code`);
    const record: MergeField[] = [
        ...(codeField ? [{ key: `${prefix}.code`, label: 'Record No.', kind: 'text' as const }] : []),
        { key: `${prefix}.createdAt`, label: 'Date Created', kind: 'datetime' },
        { key: `${prefix}.updatedAt`, label: 'Date Modified', kind: 'datetime' },
        { key: `${prefix}.createdBy`, label: 'Created By', kind: 'user' },
        { key: `${prefix}.link`, label: 'Link to the Record', kind: 'text' },
    ];
    return [...out, ...record.filter((f) => !has.has(f.key))];
}

export interface MergeCatalogInput {
    module: string;
    /** Form Builder fields by module (the record's and its related records'). */
    fieldsByModule: Readonly<Record<string, readonly MergeFormField[]>>;
    dropdowns: readonly MergeDropdown[];
}

/**
 * Every merge field one module's texts can use, in picker order: the record, its related records, the assigned
 * user (`owner`), the sender, the company, the system values. Unknown module: the groups that don't need a record.
 */
export function buildMergeCatalog(input: MergeCatalogInput): MergeCatalog {
    const groups: MergeFieldGroup[] = [];
    const own = MERGE_MODULES[input.module];
    if (own) {
        groups.push({ key: own.key, label: own.label, fields: mergeFieldsFromForm(own.key, input.fieldsByModule[input.module] ?? [], input.dropdowns, own.codeField) });
        for (const rel of MERGE_RELATIONS[input.module] ?? []) {
            const relCode = MERGE_MODULES[rel.module]?.codeField;
            groups.push({ key: rel.key, label: rel.label, fields: mergeFieldsFromForm(rel.key, input.fieldsByModule[rel.module] ?? [], input.dropdowns, relCode) });
        }
        groups.push(userGroup('owner', 'Assigned User'));
    }
    groups.push(userGroup('sender', 'Sender'));
    groups.push({ key: 'company', label: 'Company', fields: COMPANY_MERGE_FIELDS.map((f) => ({ key: `company.${f.key}`, label: f.label, kind: 'text' as const })) });
    groups.push({ key: 'system', label: 'System', fields: [...SYSTEM_MERGE_FIELDS] });
    return { module: input.module, groups };
}

function userGroup(key: string, label: string): MergeFieldGroup {
    return { key, label, fields: USER_MERGE_FIELDS.map((f) => ({ key: `${key}.${f.key}`, label: f.label, kind: 'text' as const })) };
}

/** Every field of a catalog by key. */
export const mergeFieldIndex = (catalog: MergeCatalog): Map<string, MergeField> => new Map(catalog.groups.flatMap((g) => g.fields.map((f) => [f.key, f] as const)));

// ─── Tags ───────────────────────────────────────────────────────────────────────

/** `{{ path }}` or `{{ path | fallback }}`; a path is word segments joined by dots. */
const TAG = /\{\{\s*([A-Za-z0-9_]+(?:\.[A-Za-z0-9_]+)*)\s*(?:\|([^{}]*))?\}\}/g;

export interface MergeTag {
    /** The tag as written, braces included. */
    raw: string;
    path: string;
    /** The text after the bar, trimmed; undefined without a bar. */
    fallback?: string;
}

/** The tags of a text in order (repeats included). */
export function mergeTagsIn(text: string | null | undefined): MergeTag[] {
    if (!text) return [];
    return [...text.matchAll(TAG)].map((m) => ({ raw: m[0], path: m[1], fallback: m[2] === undefined ? undefined : m[2].trim() }));
}

/** Paths used in a text that `known` doesn't offer, each once. */
export function unknownMergePaths(text: string | null | undefined, known: ReadonlySet<string> | ReadonlyMap<string, unknown>): string[] {
    return [...new Set(mergeTagsIn(text).map((t) => t.path))].filter((path) => !known.has(path));
}

/**
 * The low-level fill every renderer shares: each tag becomes `resolve(path)`. Undefined = an unknown path (the tag
 * stays as written); '' = a known field with no value (the fallback, or nothing).
 */
export function fillMergeTags(text: string, resolve: (path: string) => string | undefined): string {
    return text.replace(TAG, (raw: string, path: string, fallback: string | undefined) => {
        const value = resolve(path);
        if (value === undefined) return raw;
        return value === '' ? (fallback?.trim() ?? '') : value;
    });
}

// ─── Values ─────────────────────────────────────────────────────────────────────

export interface MergeContext {
    formats: DisplayFormats;
    /** IANA zone stored timestamps are shown in (the business timezone). */
    timeZone: string;
    /** Username → the person's name; the username itself when unknown. */
    userName?: (username: string) => string | undefined;
}

/** The value at a dotted path of the data; undefined when a segment is missing. */
export function valueAtPath(data: unknown, path: string): unknown {
    let current: unknown = data;
    for (const segment of path.split('.')) {
        if (current === null || typeof current !== 'object') return undefined;
        current = (current as Record<string, unknown>)[segment];
    }
    return current;
}

const isBlank = (value: unknown) => value === undefined || value === null || (typeof value === 'string' && value.trim() === '') || (Array.isArray(value) && value.length === 0);

/** A number, or a numeric string ("12,500.00", "18%"); undefined when empty or not a number. */
export function toMergeNumber(raw: unknown): number | undefined {
    if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const n = Number(raw.replace(/[,%\s₹]/g, ''));
    return Number.isFinite(n) ? n : undefined;
}

const wallClockFormatters = new Map<string, Intl.DateTimeFormat>();

/** A stored day, wall clock or ISO timestamp as `YYYY-MM-DD` or `YYYY-MM-DDTHH:mm` in `timeZone`; undefined otherwise. */
export function toWallClock(value: unknown, timeZone: string): string | undefined {
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? undefined : toWallClock(value.toISOString(), timeZone);
    if (typeof value !== 'string') return undefined;
    const text = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) return text;
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(text)) return text.slice(0, 16);
    if (!/^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:?\d{2})$/.test(text)) return undefined;
    const d = new Date(text);
    if (Number.isNaN(d.getTime())) return undefined;
    let fmt = wallClockFormatters.get(timeZone);
    if (!fmt) {
        fmt = new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
        wallClockFormatters.set(timeZone, fmt);
    }
    const parts = Object.fromEntries(fmt.formatToParts(d).map((p) => [p.type, p.value]));
    return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`;
}

/** The text of an item in a list value: e-mail rows `{ email }`, picked records `{ name }` / `{ label }`, else itself. */
function itemText(item: unknown): string {
    if (item === null || item === undefined) return '';
    if (typeof item !== 'object') return String(item);
    const o = item as Record<string, unknown>;
    for (const key of ['email', 'label', 'name', 'value']) if (typeof o[key] === 'string') return o[key] as string;
    return '';
}

/** A list stored as an array, a JSON array or a comma separated string. */
function listOf(value: unknown): unknown[] {
    if (Array.isArray(value)) return value;
    if (typeof value === 'string' && value.trim().startsWith('[')) {
        try {
            const parsed: unknown = JSON.parse(value);
            if (Array.isArray(parsed)) return parsed;
        } catch {
            // Not JSON: a plain string.
        }
    }
    return [value];
}

/** One value written the way a text shows it (see the module comment); '' when empty. */
export function formatMergeValue(field: Pick<MergeField, 'kind' | 'options'> | undefined, value: unknown, ctx: MergeContext): string {
    if (isBlank(value)) return '';
    const kind = field?.kind ?? 'text';
    switch (kind) {
        case 'options': {
            const labels = new Map((field?.options ?? []).map((o) => [o.value, o.label]));
            return listOf(value)
                .map(itemText)
                .filter(Boolean)
                .map((v) => labels.get(v) ?? v)
                .join(', ');
        }
        case 'user':
            return listOf(value)
                .map(itemText)
                .filter(Boolean)
                .map((u) => ctx.userName?.(u) || u)
                .join(', ');
        case 'number':
        case 'money':
        case 'percent': {
            const n = toMergeNumber(value);
            if (n === undefined) return itemText(value);
            if (kind === 'money') return formatMoney(n, ctx.formats);
            return kind === 'percent' ? `${formatNumber(n, ctx.formats)}%` : formatNumber(n, ctx.formats);
        }
        case 'date': {
            const wall = toWallClock(value, ctx.timeZone);
            return wall ? formatDay(wall.slice(0, 10), ctx.formats) : itemText(value);
        }
        case 'datetime': {
            const wall = toWallClock(value, ctx.timeZone);
            if (!wall) return itemText(value);
            return wall.length === 10 ? formatDay(wall, ctx.formats) : formatWallClock(wall, ctx.formats);
        }
        case 'boolean': {
            if (value === true || value === 'true' || value === 1 || value === '1') return 'Yes';
            if (value === false || value === 'false' || value === 0 || value === '0') return 'No';
            return itemText(value);
        }
        case 'longText':
            // Formatted text (CRM-383: quotation terms) is written as plain text.
            return typeof value === 'string' ? formattedTextToPlain(value) : listOf(value).map(itemText).filter(Boolean).join(', ');
        default:
            return listOf(value).map(itemText).filter(Boolean).join(', ');
    }
}

// ─── Rendering ──────────────────────────────────────────────────────────────────

export interface MergeRenderResult {
    text: string;
    /** Paths the catalog doesn't offer (left in the text as written), each once. */
    unknown: string[];
    /** Known paths that had no value (fallback or nothing written), each once. */
    empty: string[];
}

/**
 * Fills a text's tags from `data` (nested by group: `{ lead: {...}, owner: {...}, company: {...}, system: {...} }`):
 * known paths are written in Company Formats, unknown ones stay as typed. The result is plain text; HTML channels
 * escape it afterwards.
 */
export function renderMergeText(text: string | null | undefined, data: unknown, catalog: MergeCatalog, ctx: MergeContext): MergeRenderResult {
    const fields = mergeFieldIndex(catalog);
    const unknown = new Set<string>();
    const empty = new Set<string>();
    const out = fillMergeTags(text ?? '', (path) => {
        const field = fields.get(path);
        if (!field) {
            unknown.add(path);
            return undefined;
        }
        const value = formatMergeValue(field, valueAtPath(data, path), ctx);
        if (!value) empty.add(path);
        return value;
    });
    return { text: out, unknown: [...unknown], empty: [...empty] };
}

/** Example values for a preview without a record: the field's label in angle brackets, a date for date fields. */
export function sampleMergeData(catalog: MergeCatalog, today: string): Record<string, Record<string, unknown>> {
    const data: Record<string, Record<string, unknown>> = {};
    for (const group of catalog.groups) {
        const values: Record<string, unknown> = {};
        for (const field of group.fields) {
            const name = field.key.slice(group.key.length + 1);
            values[name] = sampleValue(field, today);
        }
        data[group.key] = values;
    }
    return data;
}

function sampleValue(field: MergeField, today: string): unknown {
    switch (field.kind) {
        case 'date':
            return today;
        case 'datetime':
            return `${today}T10:30`;
        case 'number':
            return 1250;
        case 'money':
            return 125000;
        case 'percent':
            return 18;
        case 'boolean':
            return true;
        case 'options':
            return field.options?.[0]?.value ?? `<${field.label}>`;
        default:
            return `<${field.label}>`;
    }
}
