import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { exportColumnCatalog, RECORD_NUMBER_KEYS, valueColumn, type ExportColumn } from '../exports/exportColumns.js';
import { relatedKey } from '../shared/listQuery/relatedSql.js';
import type { ReportChild, ReportTotal } from './report.children.js';
import type { ReportModule } from './report.definition.js';
import type { ReportPath } from './report.paths.js';
import { relatedColumn } from './report.related.js';

/**
 * What a module's reports can show (RPT-02, Jira CRM-314): the columns of a table report (the export columns: Form
 * Builder fields plus record number, created / modified by and at), the fields a summary can group by and the values it
 * can total. With paths of related modules (RPT-06 and CRM-406, report.paths.ts), the columns, groupings and totals of
 * the modules at their ends follow the module's own, keyed `rel.<path token>.<key>`. With child modules (RPT-08,
 * report.children.ts), the catalog names the modules whose records link to this one and what each can total, and a
 * definition's own totals of child records (`child.<id>`) follow as columns and totals. Pure over the form configs;
 * unit tested in report.catalog.test.ts.
 */

/** A column, group or total the builder offers. */
export interface ReportFieldOption {
    key: string;
    label: string;
    /** Form tab (`Record` for the record columns): how the builder groups the picker. */
    group: string;
    /** The field's type (`text`, `select`, `date`, `amount`, …; `user` for the record's created / modified by). */
    type: string;
    /** A linked record's field: the link's key (`related[].key`). */
    link?: string;
}

/** A value a summary can total. `money` ones are rupee amounts. */
export type ReportMeasureOption = ReportFieldOption & { money: boolean };

export interface ReportCatalog {
    /** The paths of related modules whose fields follow the module's own (report.paths.ts): the ones asked for, with those they hang from. */
    related: { key: string; parent: string | null; label: string; module: ReportModule; many: boolean }[];
    /**
     * The modules whose records point to this module's (RPT-08), one entry per linking field: what a total of child
     * records can count, and the child's values it can total instead (`measures`, keyed as the child's own).
     */
    children: { module: ReportModule; link: string; label: string; measures: ReportMeasureOption[] }[];
    columns: ReportFieldOption[];
    /** Summary groupings; date ones (`type` date / datetime) group by period. */
    groupBy: ReportFieldOption[];
    /** Summary totals: number fields, the line item totals and the definition's totals of child records. */
    measures: ReportMeasureOption[];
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

const RECORD_TYPES: Record<string, string> = { number: 'text', createdAt: 'datetime', updatedAt: 'datetime', closedWonAt: 'datetime', createdBy: 'user', updatedBy: 'user', approvalStatus: 'select' };
/** The record columns a summary can group by. */
const GROUPABLE_RECORD_COLUMNS: ReadonlySet<string> = new Set(['createdAt', 'updatedAt', 'closedWonAt', 'createdBy', 'approvalStatus']);

/** A column's value type (a related column's is its linked column's). */
export function columnType(column: ExportColumn): string {
    if (column.total) return column.total.money ? 'amount' : 'number';
    const c = valueColumn(column);
    return c.field?.fieldType ?? RECORD_TYPES[c.record ?? ''] ?? 'text';
}

const toOption = (c: ExportColumn): ReportFieldOption => ({ key: c.key, label: c.label, group: c.group, type: columnType(c), ...(c.related ? { link: c.related.link } : {}) });

/** Lookup fields that hold a list, not one value: an activity's Attendees. */
const LISTS: ReadonlySet<string> = new Set(['activities.attendees']);

/** Whether a field holds one value a summary can group by (multi-selects and lists can't). */
const groupable = (f: FormFieldDefinitionDto) => GROUPABLE_TYPES.has(f.fieldType) && !(f.isSystem && LISTS.has(`${f.module}.${f.fieldKey}`));

/** The groupings a module's own columns give: one-value form fields and the record columns above. */
function groupOptions(columns: readonly ExportColumn[]): ReportFieldOption[] {
    return columns.flatMap((c): ReportFieldOption[] => {
        if (c.field) return groupable(c.field) ? [{ key: c.field.fieldKey, label: c.label, group: c.group, type: c.field.fieldType }] : [];
        return c.record && GROUPABLE_RECORD_COLUMNS.has(c.record) ? [{ key: c.record, label: c.label, group: c.group, type: columnType(c) }] : [];
    });
}

/** What a module's own records can total: its number fields, and the line item totals of opportunities and quotations. */
export function moduleMeasures(configs: FormConfigsPayload, module: ReportModule, own: readonly ExportColumn[] = exportColumnCatalog(configs, module)): ReportMeasureOption[] {
    const lineTotals = LINE_TOTAL_MODULES.has(module);
    const measures: ReportMeasureOption[] = [];
    for (const c of own) {
        const f = c.field;
        // A line item total is taken as the built-in one below (quotations: in rupees).
        if (f && NUMBER_TYPES.has(f.fieldType) && !(lineTotals && f.isSystem && f.fieldKey in LINE_TOTAL_LABELS)) {
            measures.push({ key: f.fieldKey, label: c.label, group: c.group, type: f.fieldType, money: f.fieldType === 'amount' });
        }
    }
    if (lineTotals) {
        for (const [key, label] of Object.entries(LINE_TOTAL_LABELS)) {
            measures.push({ key: `builtin.${key}`, label, group: LINE_TOTALS_GROUP, type: 'amount', money: true });
        }
    }
    return measures;
}

/** The picker group of a definition's totals of child records. */
export const CHILD_TOTALS_GROUP = 'Related totals';

/** The child modules a reader's totals can count, and a definition's totals they can work out (report.children.ts). */
export interface ReportCatalogChildren {
    children?: readonly ReportChild[];
    totals?: readonly ReportTotal[];
}

export function reportCatalog(configs: FormConfigsPayload, module: ReportModule, links: readonly ReportPath[] = [], { children = [], totals = [] }: ReportCatalogChildren = {}): ReportCatalog {
    const own = exportColumnCatalog(configs, module);
    const measures = moduleMeasures(configs, module, own);
    const columns = own.map(toOption);
    const groupBy = groupOptions(own);
    for (const link of links) {
        const linked = exportColumnCatalog(configs, link.module);
        columns.push(...linked.map((c) => toOption(relatedColumn(link, c))));
        const far = (o: ReportFieldOption) => ({ key: relatedKey(link.key, o.key), label: `${link.label} › ${o.label}`, group: `${link.label} › ${o.group}`, link: link.key });
        groupBy.push(...groupOptions(linked).map((g) => ({ ...g, ...far(g) })));
        measures.push(...moduleMeasures(configs, link.module, linked).map((m) => ({ ...m, ...far(m) })));
    }
    for (const total of totals) {
        const option = { key: total.key, label: total.label, group: CHILD_TOTALS_GROUP, type: total.money ? 'amount' : 'number' };
        columns.push(option);
        measures.push({ ...option, money: total.money });
    }
    // A child module's measures are the same whichever of its fields links here.
    const childMeasures = new Map<ReportModule, ReportMeasureOption[]>();
    const measuresOf = (child: ReportModule) => childMeasures.get(child) ?? childMeasures.set(child, moduleMeasures(configs, child)).get(child)!;
    return {
        related: links.map(({ key, parent, label, module: linked, many }) => ({ key, parent, label, module: linked, many })),
        children: children.map((c) => ({ module: c.module, link: c.link, label: c.label, measures: measuresOf(c.module) })),
        columns,
        groupBy,
        measures,
    };
}

/**
 * The list engine's sort key of a column: a built-in field's key, an admin-created field's key (without
 * `customFields.`), the record number's column, or the record column; a linked record's column sorts by that record's
 * key (`rel.<link>.<key>`). Null when the column can't sort.
 */
export function sortKeyOf(column: ExportColumn, module: ReportModule): string | null {
    if (column.total) return column.key;
    if (column.related) {
        const key = sortKeyOf(column.related.column, column.related.module);
        return key ? relatedKey(column.related.link, key) : null;
    }
    if (column.record === 'number') return RECORD_NUMBER_KEYS[module]?.key ?? null;
    if (column.record) return column.record;
    return column.field?.fieldKey ?? null;
}
