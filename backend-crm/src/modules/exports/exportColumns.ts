import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { formFieldsOf, formTabsOf, type FormModuleKey } from '../form-configs/virtualForms.js';
import { numberCell, type TableCell, type XlsxColumn } from '../../utils/xlsxWriter.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { formattedTextToPlain } from '../pdf/document/formattedText.js';
import { isVideoProvider, VIDEO_PROVIDER_LABELS } from '../calendar-sync/conference.rules.js';
import { APPROVAL_STATUS_FIELD, APPROVAL_STATUS_LABEL, isApprovalModule } from '../approvals/approval.constants.js';
import { CLOSED_WON_AT_FIELD, CLOSED_WON_AT_LABEL } from '../opportunities/opportunity.closedWon.js';

/**
 * The columns of a server-built list export (DAT-05 PR B, Jira CRM-262): the module's Form Builder fields (built-in and
 * admin-created, in form order) plus a few record columns (record number, created / modified by and at). An admin's
 * export field set (Admin › Data › Export fields) picks and orders them; opportunities also have their Closed Won On
 * (CRM-671) and records of an approval module their Approval Status (CRM-652); without a set, every column is written.
 *
 * Column keys: a built-in field's `fieldKey`, `customFields.<fieldKey>` for an admin-created field (as saved import
 * mappings key them), and `record.<name>` for the record columns. Pure: the caller loads the configs and lookups.
 *
 * Cells keep one fixed format whatever the company display formats (as the browser's `utils/exportCells.ts`): dates
 * `28-Nov-2026`, instants `28-Nov-2026, 01:07 PM` on the business clock, numbers plain (`1234567.5`), amounts with two
 * decimals, lists joined with `; `, dropdown values by their option label, users by display name. In an Excel file the
 * number, amount and percentage columns hold real numbers (`exportExcelCell`, CRM-695); codes made of digits (record
 * numbers, phones, PIN codes) stay text.
 */

export const CUSTOM_FIELDS_KEY = 'customFields';
export const RECORD_PREFIX = 'record.';

export type RecordColumn = 'number' | 'createdAt' | 'createdBy' | 'updatedAt' | 'updatedBy' | 'closedWonAt' | 'approvalStatus';

/** The record number property of each module's list row (none for activities and referrals). */
export const RECORD_NUMBER_KEYS: Partial<Record<FormModuleKey, { key: string; label: string }>> = {
    leads: { key: 'leadCode', label: 'Lead Number' },
    opportunities: { key: 'opportunityCode', label: 'Opportunity Number' },
    quotations: { key: 'quotationCode', label: 'Quotation Number' },
    organizations: { key: 'accountCode', label: 'Account Number' },
    contacts: { key: 'contactCode', label: 'Contact Number' },
    products: { key: 'productCode', label: 'Product Code' },
    tickets: { key: 'ticketNumber', label: 'Ticket Number' },
    contracts: { key: 'contractNumber', label: 'Contract Number' },
    'development-projects': { key: 'projectNumber', label: 'Project ID' },
    'sub-opportunities': { key: 'subOpportunityCode', label: 'Sub-opportunity No.' },
};

const RECORD_TRAILERS: { column: RecordColumn; label: string }[] = [
    { column: 'createdAt', label: 'Date Created' },
    { column: 'createdBy', label: 'Created By' },
    { column: 'updatedAt', label: 'Last Modified' },
    { column: 'updatedBy', label: 'Modified By' },
];

/** Where a record of an approval module stands with approvals (CRM-652): last of its record columns. */
const APPROVAL_TRAILER: { column: RecordColumn; label: string } = { column: APPROVAL_STATUS_FIELD, label: APPROVAL_STATUS_LABEL };

/** When an opportunity was won (CRM-671), set by the system. */
const CLOSED_WON_TRAILER: { column: RecordColumn; label: string } = { column: CLOSED_WON_AT_FIELD, label: CLOSED_WON_AT_LABEL };

const trailersOf = (module: FormModuleKey) => [
    ...RECORD_TRAILERS,
    ...(module === 'opportunities' ? [CLOSED_WON_TRAILER] : []),
    ...(isApprovalModule(module) ? [APPROVAL_TRAILER] : []),
];

export const RECORD_GROUP = 'Record';

export interface ExportColumn {
    key: string;
    /** Header text, unique within the module. */
    label: string;
    /** Form tab the field is on (`Record` for the record columns): how the admin picker groups them. */
    group: string;
    field?: FormFieldDefinitionDto;
    record?: RecordColumn;
    /**
     * A column of the record a field of the row links to (a report's related fields, RPT-06): `column` of `module`,
     * read from the linked record kept on the row under `LINKED_RECORDS[link]`.
     */
    related?: { link: string; module: FormModuleKey; column: ExportColumn };
    /**
     * A total of the records that link to the row's record (a report's child-record totals, RPT-08): the number kept
     * on the row under `CHILD_TOTALS[id]`; `money` ones are rupee amounts.
     */
    total?: { id: string; money: boolean };
}

/** Where a row carries the records its fields link to, by link key (set by the report that asked for their columns). */
export const LINKED_RECORDS = Symbol('linkedRecords');
export type LinkedRecords = Record<string, Record<string, unknown> | undefined>;

/** Where a row carries its totals of child records, by total id (set by the report that asked for their columns). */
export const CHILD_TOTALS = Symbol('childTotals');
export type ChildTotalValues = Record<string, number | null | undefined>;

/** The column whose value and type a column shows: the linked module's own column for a related one. */
export const valueColumn = (column: ExportColumn): ExportColumn => column.related?.column ?? column;

/** A form field's export column key. */
export const fieldColumnKey = (field: Pick<FormFieldDefinitionDto, 'fieldKey' | 'isSystem'>) =>
    field.isSystem ? field.fieldKey : `${CUSTOM_FIELDS_KEY}.${field.fieldKey}`;

const labelKey = (label: string) => label.trim().replace(/\s+/g, ' ').toUpperCase();

/** 'BILLING' → 'Billing'; mixed-case text is kept. */
function capitalizeWords(text: string): string {
    if (text !== text.toUpperCase()) return text;
    return text.toLowerCase().replace(/(^|[\s\-/(&])([a-z])/g, (_, sep: string, ch: string) => sep + ch.toUpperCase());
}

/** 'Billing Address' → 'Billing' (the browser's `sectionPrefix`, utils/formConfig.ts). */
function sectionPrefix(field: FormFieldDefinitionDto): string {
    const section = (field.sectionLabel || '')
        .trim()
        .replace(/\s+/g, ' ')
        .replace(/\s*\b(address|details|information|info)$/i, '')
        .trim();
    if (section) return capitalizeWords(section);
    const firstWord = field.fieldKey.match(/^[a-z]+/)?.[0] ?? '';
    return firstWord && firstWord !== field.fieldKey ? firstWord[0].toUpperCase() + firstWord.slice(1) : '';
}

/**
 * Every column a module can export, in order: record number, the live form fields (tab order, then their place on
 * the form), then the record trailers. Labels are made unique as the list's own columns are (City → Billing City /
 * Shipping City, then the tab, then a number).
 */
export function exportColumnCatalog(configs: FormConfigsPayload, module: FormModuleKey): ExportColumn[] {
    const tabs = formTabsOf(configs, module);
    const tabIndex = new Map(tabs.map((t, i) => [t.key, i]));
    const tabLabel = (field: FormFieldDefinitionDto) => tabs.find((t) => t.key === field.tabKey)?.label || field.tabLabel || capitalizeWords(field.tabKey.replace(/_/g, ' ').toUpperCase());
    const live = formFieldsOf(configs, module)
        .filter((f) => !f.isDeleted && f.isActive && f.isVisibleInForm)
        .map((f, i) => ({ f, order: (tabIndex.get(f.tabKey) ?? tabs.length) * 1_000_000 + i }))
        .sort((a, b) => a.order - b.order)
        .map((x) => x.f);

    const number = RECORD_NUMBER_KEYS[module];
    const trailers = trailersOf(module);
    const reserved = [...(number ? [number.label] : []), ...trailers.map((t) => t.label)];
    const taken = new Set(reserved.map(labelKey));
    const count = new Map<string, number>();
    for (const f of live) count.set(labelKey(f.label), (count.get(labelKey(f.label)) ?? 0) + 1);

    const fieldColumns: ExportColumn[] = live.map((field) => {
        const base = field.label.trim().replace(/\s+/g, ' ') || field.fieldKey;
        let label = base;
        if ((count.get(labelKey(base)) ?? 0) > 1 || taken.has(labelKey(base))) {
            const prefix = sectionPrefix(field);
            if (prefix && !labelKey(base).startsWith(`${labelKey(prefix)} `)) label = `${prefix} ${base}`;
        }
        if (taken.has(labelKey(label))) label = `${label} (${tabLabel(field)})`;
        const stem = label;
        for (let n = 2; taken.has(labelKey(label)); n += 1) label = `${stem} ${n}`;
        taken.add(labelKey(label));
        return { key: fieldColumnKey(field), label, group: tabLabel(field), field };
    });

    return [
        ...(number ? [{ key: `${RECORD_PREFIX}number`, label: number.label, group: RECORD_GROUP, record: 'number' as const }] : []),
        ...fieldColumns,
        ...trailers.map((t) => ({ key: `${RECORD_PREFIX}${t.column}`, label: t.label, group: RECORD_GROUP, record: t.column })),
    ];
}

/**
 * The columns an export writes: `keys` (a field set) in their order, skipping keys no longer on the form; every column
 * when `keys` is null or none of them is left.
 */
export function resolveExportColumns(catalog: readonly ExportColumn[], keys: readonly string[] | null): ExportColumn[] {
    if (!keys) return [...catalog];
    const byKey = new Map(catalog.map((c) => [c.key, c]));
    const seen = new Set<string>();
    const picked = keys.flatMap((k) => {
        const column = byKey.get(k);
        if (!column || seen.has(k)) return [];
        seen.add(k);
        return [column];
    });
    return picked.length ? picked : [...catalog];
}

// ── Cells ────────────────────────────────────────────────────────────────────

export interface ExportCellContext {
    /** Option labels by dropdown category key, then option value. */
    optionLabels: Map<string, Map<string, string>>;
    /** Display names by username (lower-cased). */
    userNames: Map<string, string>;
    /** Country names by ISO 3166-1 alpha-2 code (upper-cased). */
    countryNames: Map<string, string>;
    timeZone: string;
}

/** Option labels by category key and value, from the form configs. */
export function optionLabelsOf(configs: FormConfigsPayload): Map<string, Map<string, string>> {
    return new Map(configs.categories.map((c) => [c.key, new Map(c.options.map((o) => [o.value, o.label]))]));
}

/** Fields that hold usernames. */
const USER_FIELD_KEYS = new Set(['assignedTo', 'createdBy', 'updatedBy', 'convertedBy', 'completedBy', 'closedWonBy']);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
/** A date-only value stored as UTC midnight: its day is the leading `YYYY-MM-DD`. */
const UTC_MIDNIGHT_RE = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0+)?)?(?:Z|[+-]00:?00)?$/;

/** `2026-11-28` → `28-Nov-2026` ('' for anything else). */
export function exportDay(day: string): string {
    const m = DAY_RE.exec(day);
    return m ? `${m[3]}-${MONTHS[Number(m[2]) - 1] ?? m[2]}-${m[1]}` : '';
}

const asDate = (value: unknown): Date | null => {
    const date = value instanceof Date ? value : typeof value === 'string' || typeof value === 'number' ? new Date(value) : null;
    return date && Number.isFinite(date.getTime()) ? date : null;
};

/** A time without a zone is the wall clock already (a ticket's Due Date): the server's own zone must not move it. */
const WALL_CLOCK_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/;

/** An instant as `28-Nov-2026, 01:07 PM` on the business clock. */
export function exportInstant(value: unknown, timeZone: string): string {
    const date = asDate(value);
    if (!date) return '';
    const wall = typeof value === 'string' && WALL_CLOCK_RE.test(value) ? value : instantToZonedWallClock(date, timeZone);
    const hour = Number(wall.slice(11, 13));
    const h12 = hour % 12 === 0 ? 12 : hour % 12;
    return `${exportDay(wall.slice(0, 10))}, ${String(h12).padStart(2, '0')}:${wall.slice(14, 16)} ${hour < 12 ? 'AM' : 'PM'}`;
}

/** A calendar day: `YYYY-MM-DD` as is, a UTC-midnight timestamp by its date, any other instant by its business day. */
export function exportDate(value: unknown, timeZone: string): string {
    if (typeof value === 'string') {
        if (DAY_RE.test(value)) return exportDay(value);
        const midnight = UTC_MIDNIGHT_RE.exec(value);
        if (midnight) return exportDay(midnight[1]);
    }
    const date = asDate(value);
    return date ? exportDay(instantToZonedWallClock(date, timeZone).slice(0, 10)) : '';
}

const plainNumber = (value: unknown, decimals?: number): string => {
    if (value === null || value === undefined || value === '') return '';
    const n = typeof value === 'number' ? value : Number(value);
    if (!Number.isFinite(n)) return String(value);
    return decimals === undefined ? String(n) : n.toFixed(decimals);
};

const userName = (value: string, ctx: ExportCellContext) => ctx.userNames.get(value.trim().toLowerCase()) || value.trim();

/** Text of one entry of a repeatable list (`[{ email, isPrimary }]`) or an uploaded file (`{ name }`). */
function objectText(value: Record<string, unknown>): string {
    return String(value.email ?? value.label ?? value.name ?? value.fileName ?? value.value ?? '');
}

/** The raw value of `column` on a list row. */
export function readColumnValue(row: Record<string, unknown>, column: ExportColumn, module: FormModuleKey): unknown {
    if (column.related) {
        const linked = (row as { [LINKED_RECORDS]?: LinkedRecords })[LINKED_RECORDS]?.[column.related.link];
        return linked ? readColumnValue(linked, column.related.column, column.related.module) : undefined;
    }
    if (column.total) return (row as { [CHILD_TOTALS]?: ChildTotalValues })[CHILD_TOTALS]?.[column.total.id];
    if (column.record === 'number') {
        const key = RECORD_NUMBER_KEYS[module]?.key;
        return key ? row[key] : undefined;
    }
    if (column.record) return row[column.record];
    const field = column.field;
    if (!field) return undefined;
    if (field.isSystem) return row[field.fieldKey];
    const custom = row[CUSTOM_FIELDS_KEY] as Record<string, unknown> | undefined;
    return custom?.[field.fieldKey];
}

/** One cell's text ('' when empty). */
export function formatExportCell(column: ExportColumn, value: unknown, ctx: ExportCellContext): string {
    if (column.related) return formatExportCell(column.related.column, value, ctx);
    if (value === undefined || value === null || value === '') return '';
    // An average may carry more decimals than anyone reads: at most four, as a summary's totals.
    if (column.total) return column.total.money ? plainNumber(value, 2) : plainNumber(Math.round(Number(value) * 10_000) / 10_000);
    if (column.record === 'createdAt' || column.record === 'updatedAt' || column.record === 'closedWonAt') return exportInstant(value, ctx.timeZone);
    if (column.record === 'createdBy' || column.record === 'updatedBy') return typeof value === 'string' ? userName(value, ctx) : String(value);
    if (column.record === 'number') return String(value);
    const field = column.field;
    if (!field) return String(value);

    const labels = field.dropdownCategoryKey ? ctx.optionLabels.get(field.dropdownCategoryKey) : undefined;
    const label = (v: string) => labels?.get(v) ?? v;

    if (Array.isArray(value)) {
        // Repeatable lists such as emailAddress ([{ email, isPrimary }]): the primary entry first.
        const items = [...value].sort((a, b) => Number(Boolean((b as { isPrimary?: unknown })?.isPrimary)) - Number(Boolean((a as { isPrimary?: unknown })?.isPrimary)));
        return items
            .map((item) => (item && typeof item === 'object' ? objectText(item as Record<string, unknown>) : label(String(item ?? '').trim())))
            .map((text) => text.trim())
            .filter(Boolean)
            .join('; ');
    }
    if (typeof value === 'object' && !(value instanceof Date)) return objectText(value as Record<string, unknown>);
    if (typeof value === 'boolean' || field.fieldType === 'checkbox') return value === true || value === 'true' ? 'Yes' : 'No';

    switch (field.fieldType) {
        case 'date':
            return exportDate(value, ctx.timeZone);
        case 'datetime':
            return typeof value === 'string' && (DAY_RE.test(value) || UTC_MIDNIGHT_RE.test(value)) ? exportDate(value, ctx.timeZone) : exportInstant(value, ctx.timeZone);
        case 'amount':
            return plainNumber(value, 2);
        case 'number':
        case 'percentage':
            return plainNumber(value);
        case 'multiselect':
            return String(value)
                .split(',')
                .map((v) => label(v.trim()))
                .filter(Boolean)
                .join('; ');
        default:
            break;
    }
    // By name, as the list shows it: the field holds the provider's key.
    if (field.isSystem && field.fieldKey === 'videoMeeting' && isVideoProvider(value)) return VIDEO_PROVIDER_LABELS[value];
    // Formatted long text (CRM-383) exports as plain text.
    const text = field.fieldType === 'textarea' ? formattedTextToPlain(String(value)) : String(value);
    if (field.isSystem && !field.dropdownCategoryId && /Country$/.test(field.fieldKey)) return ctx.countryNames.get(text.toUpperCase()) || text;
    if (USER_FIELD_KEYS.has(field.fieldKey)) {
        return text
            .split(',')
            .map((v) => v.trim())
            .filter(Boolean)
            .map((v) => userName(v, ctx))
            .join('; ');
    }
    return label(text);
}

const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

/** Whether a column holds numbers, and whether they are amounts (two decimals). */
export function columnNumbers(column: ExportColumn): 'amount' | 'number' | null {
    const shown = valueColumn(column);
    if (shown.total) return shown.total.money ? 'amount' : 'number';
    const type = shown.field?.fieldType;
    if (!type || !NUMBER_TYPES.has(type)) return null;
    return type === 'amount' ? 'amount' : 'number';
}

/** One cell of an Excel file: the same value as `formatExportCell`, as a real number in a column of numbers. */
export function exportExcelCell(column: ExportColumn, value: unknown, ctx: ExportCellContext): TableCell {
    const text = formatExportCell(column, value, ctx);
    return columnNumbers(column) ? numberCell(text) : text;
}

/** An Excel column headed `header`: a column of amounts is wide enough for a long one, which Excel would show as ####. */
export const excelColumn = (header: string, amount: boolean): XlsxColumn => ({
    header,
    width: Math.min(40, Math.max(amount ? 16 : 12, header.length + 4)),
    ...(amount ? { amount } : {}),
});

/** The Excel column of an export column. */
export const exportExcelColumn = (column: ExportColumn): XlsxColumn =>
    valueColumn(column).field?.fieldType === 'textarea' ? { header: column.label, width: 50 } : excelColumn(column.label, columnNumbers(column) === 'amount');
