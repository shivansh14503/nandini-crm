import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { exportColumnCatalog, RECORD_NUMBER_KEYS, type ExportColumn } from '../exports/exportColumns.js';
import type { ReportModule } from './report.definition.js';

/**
 * What a module's reports can show (RPT-02, Jira CRM-314): the columns of a table report (the export columns: Form
 * Builder fields plus record number, created / modified by and at), the fields a summary can group by and the values it
 * can total. Pure over the form configs; unit tested in report.catalog.test.ts.
 */

/** A column, group or total the builder offers. */
export interface ReportFieldOption {
    key: string;
    label: string;
    /** Form tab (`Record` for the record columns): how the builder groups the picker. */
    group: string;
    /** The field's type (`text`, `select`, `date`, `amount`, …; `user` for the record's created / modified by). */
    type: string;
}

export interface ReportCatalog {
    columns: ReportFieldOption[];
    /** Summary groupings; date ones (`type` date / datetime) group by period. */
    groupBy: ReportFieldOption[];
    /** Summary totals: number fields and the line item totals. `money` ones are rupee amounts. */
    measures: (ReportFieldOption & { money: boolean })[];
}

/** The line item totals of opportunities and quotations (their Line Items box labels), totalled as `builtin.<key>`. */
export const LINE_TOTAL_LABELS: Readonly<Record<string, string>> = {
    totalAmount: 'Gross Amount',
    totalDiscount: 'Discount',
    subtotal: 'Total Taxable Amount',
    lumpSumDiscount: 'Lump Sum Discount',
    actualBeforeTax: 'Actual (Before Tax)',
    totalTax: 'GST',
    roundOffAmount: 'Round Off',
    grandTotal: 'Grand Total',
};

/** Modules whose records carry line item totals (quotation amounts in rupees, at each quotation's saved rate). */
export const LINE_TOTAL_MODULES: ReadonlySet<ReportModule> = new Set(['opportunities', 'quotations']);

const LINE_TOTALS_GROUP = 'Line item totals';

/** Field types a summary can group by: one value per record. */
const GROUPABLE_TYPES = new Set(['select', 'lookup', 'checkbox', 'date', 'datetime', 'text', 'uppercase', 'pincode']);
const NUMBER_TYPES = new Set(['number', 'amount', 'percentage']);

const RECORD_TYPES: Record<string, string> = { number: 'text', createdAt: 'datetime', updatedAt: 'datetime', createdBy: 'user', updatedBy: 'user' };

const columnType = (c: ExportColumn) => c.field?.fieldType ?? RECORD_TYPES[c.record ?? ''] ?? 'text';

const toOption = (c: ExportColumn): ReportFieldOption => ({ key: c.key, label: c.label, group: c.group, type: columnType(c) });

/** Whether a field holds one value a summary can group by (multi-selects and lists can't). */
const groupable = (f: FormFieldDefinitionDto) => GROUPABLE_TYPES.has(f.fieldType);

export function reportCatalog(configs: FormConfigsPayload, module: ReportModule): ReportCatalog {
    const columns = exportColumnCatalog(configs, module);
    const lineTotals = LINE_TOTAL_MODULES.has(module);

    const groupBy: ReportFieldOption[] = [];
    const measures: ReportCatalog['measures'] = [];
    for (const c of columns) {
        if (c.field) {
            const f = c.field;
            if (groupable(f)) groupBy.push({ key: f.fieldKey, label: c.label, group: c.group, type: f.fieldType });
            // A line item total is taken as the built-in one below (quotations: in rupees).
            if (NUMBER_TYPES.has(f.fieldType) && !(lineTotals && f.isSystem && f.fieldKey in LINE_TOTAL_LABELS)) {
                measures.push({ key: f.fieldKey, label: c.label, group: c.group, type: f.fieldType, money: f.fieldType === 'amount' });
            }
        } else if (c.record === 'createdAt' || c.record === 'updatedAt' || c.record === 'createdBy') {
            groupBy.push({ key: c.record, label: c.label, group: c.group, type: columnType(c) });
        }
    }
    if (lineTotals) {
        for (const [key, label] of Object.entries(LINE_TOTAL_LABELS)) {
            measures.push({ key: `builtin.${key}`, label, group: LINE_TOTALS_GROUP, type: 'amount', money: true });
        }
    }
    return { columns: columns.map(toOption), groupBy, measures };
}

/**
 * The list engine's sort key of a column: a built-in field's key, an admin-created field's key (without
 * `customFields.`), the record number's column, or the record column. Null when the column can't sort.
 */
export function sortKeyOf(column: ExportColumn, module: ReportModule): string | null {
    if (column.record === 'number') return RECORD_NUMBER_KEYS[module]?.key ?? null;
    if (column.record) return column.record;
    return column.field?.fieldKey ?? null;
}
