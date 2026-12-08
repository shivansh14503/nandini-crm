import { z } from 'zod';
import { CRM_MODULES, type CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import { listCriteriaSchema } from '../shared/listQuery/listQuery.js';
import { DATE_BUCKETS, MEASURE_FNS } from '../shared/listQuery/reportSql.js';

/**
 * A report's definition (RPT-02, Jira CRM-314), saved as `Report.definitionJson` and sent by the builder to run:
 *
 *   table:   { kind: 'table', columns: [column key…], criteria, sortBy, sortOrder }
 *            Column keys are the export column keys (exports/exportColumns.ts): a built-in field's key,
 *            `customFields.<key>` for an admin-created field, `record.number` / `record.createdAt` / ….
 *   summary: { kind: 'summary', groups: [{ fieldKey, bucket? }] (0–2), measures: [{ fn, fieldKey }] (0–6), criteria, chart }
 *            Every summary counts records; a measure adds the sum / average / lowest / highest of a number field or a
 *            built-in total (`builtin.grandTotal`). A date field groups by `bucket` (day … year, default month).
 *
 * `criteria` is the Filter dialog's model (the list engine's `listCriteriaSchema`).
 */

/** Modules a report can read: every module with a form (and a list engine). Documents have no form. */
export const REPORT_MODULES = CRM_MODULES;
export type ReportModule = CrmModuleKey;

export const MAX_REPORT_COLUMNS = 50;
export const MAX_REPORT_GROUPS = 2;
export const MAX_REPORT_MEASURES = 6;
export const REPORT_CHARTS = ['none', 'bar', 'line', 'pie'] as const;

export const reportModuleSchema = z.enum(REPORT_MODULES, {
    error: `Module must be one of: ${REPORT_MODULES.join(', ')}.`,
});

const fieldKey = z.string().trim().min(1).max(200);

const groupSchema = z.object({ fieldKey, bucket: z.enum(DATE_BUCKETS).optional() });
const measureSchema = z.object({ fn: z.enum(MEASURE_FNS), fieldKey });

export const tableDefinitionSchema = z.object({
    kind: z.literal('table'),
    columns: z
        .array(fieldKey)
        .min(1, { message: 'Pick at least one column.' })
        .max(MAX_REPORT_COLUMNS, { message: `A report can show at most ${MAX_REPORT_COLUMNS} columns.` })
        .transform((keys) => [...new Set(keys)]),
    criteria: listCriteriaSchema.nullish(),
    /** A column key; empty = newest first. */
    sortBy: fieldKey.nullish(),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
});

export const summaryDefinitionSchema = z.object({
    kind: z.literal('summary'),
    groups: z.array(groupSchema).max(MAX_REPORT_GROUPS, { message: `Group by at most ${MAX_REPORT_GROUPS} fields.` }).default([]),
    measures: z.array(measureSchema).max(MAX_REPORT_MEASURES, { message: `A report can show at most ${MAX_REPORT_MEASURES} totals.` }).default([]),
    criteria: listCriteriaSchema.nullish(),
    chart: z.enum(REPORT_CHARTS).default('bar'),
});

export const reportDefinitionSchema = z.discriminatedUnion('kind', [tableDefinitionSchema, summaryDefinitionSchema]);
export type ReportDefinition = z.infer<typeof reportDefinitionSchema>;
export type TableDefinition = z.infer<typeof tableDefinitionSchema>;
export type SummaryDefinition = z.infer<typeof summaryDefinitionSchema>;

/** A saved definition, or null when the JSON no longer reads as one. */
export function parseDefinition(json: string): ReportDefinition | null {
    try {
        const result = reportDefinitionSchema.safeParse(JSON.parse(json));
        return result.success ? result.data : null;
    } catch {
        return null;
    }
}
