import { z } from 'zod';
import { BUILT_IN_WIDGET_KEYS } from './dashboard.builtins.js';

/**
 * A dashboard's widgets (admin plan RPT-01, Jira CRM-322; widget library CRM-594), saved as `Dashboard.widgetsJson`:
 *
 *   { id, source, view: 'number' | 'chart' | 'list', title?, size }
 *
 * `source` says what the widget shows:
 * - `{ kind: 'saved' | 'standard', reportId }`: one report (RPT-02 / RPT-03) as a number tile (the record count, or a
 *   summary's first total), a chart (the report's chart, in its chart type: a summary's, or a table report's
 *   "Chart by") or a list (a table report's first rows, or a summary's rows).
 * - `{ kind: 'builtin', widgetKey }`: a widget of the library (dashboard.builtins.ts) that draws itself; its `view`
 *   is not used.
 * `size` is its width on a wide screen: a third, half, two thirds or the whole row.
 */

export const WIDGET_VIEWS = ['number', 'chart', 'list'] as const;
export type WidgetView = (typeof WIDGET_VIEWS)[number];
/** A third, half, two thirds and the whole of the row. */
export const WIDGET_SIZES = ['small', 'medium', 'wide', 'large'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
export const MAX_WIDGETS = 24;
/** Rows a list widget shows. */
export const LIST_WIDGET_ROWS = 10;

/** A saved or standard report. */
export const reportSourceSchema = z.object({
    kind: z.enum(['saved', 'standard']),
    reportId: z.string().trim().min(1).max(50),
});
const builtInSourceSchema = z.object({
    kind: z.literal('builtin'),
    widgetKey: z.enum(BUILT_IN_WIDGET_KEYS, { error: 'This widget is not in the library.' }),
});
const sourceSchema = z.union([reportSourceSchema, builtInSourceSchema]);

export const widgetSchema = z.object({
    id: z.string().trim().min(1).max(50),
    source: sourceSchema,
    view: z.enum(WIDGET_VIEWS),
    /** Shown instead of the report's name; empty = the report's name. */
    title: z
        .string()
        .trim()
        .max(120, { message: 'A widget title cannot exceed 120 characters.' })
        .nullish()
        .transform((v) => v || null),
    size: z.enum(WIDGET_SIZES).default('medium'),
});

export const widgetsSchema = z
    .array(widgetSchema)
    .max(MAX_WIDGETS, { message: `A dashboard can hold at most ${MAX_WIDGETS} widgets.` })
    .refine((list) => new Set(list.map((w) => w.id)).size === list.length, { message: 'Each widget needs its own id.' });

export type Widget = z.infer<typeof widgetSchema>;
export type WidgetSource = Widget['source'];
export type ReportWidgetSource = z.infer<typeof reportSourceSchema>;

export const isReportSource = (source: WidgetSource): source is ReportWidgetSource => source.kind !== 'builtin';

/** The saved widgets, or [] when the JSON no longer reads. */
export function parseWidgets(json: string): Widget[] {
    try {
        const result = widgetsSchema.safeParse(JSON.parse(json));
        return result.success ? result.data : [];
    } catch {
        return [];
    }
}

/**
 * The starter dashboard: what the Dashboard page shows someone with no dashboard of their own or of their role. Standard
 * reports only (RPT-03); widgets on modules the user can't view are left out.
 */
export const STARTER_WIDGETS: readonly Widget[] = [
    { id: 'starter-follow-ups', source: { kind: 'standard', reportId: 'follow-ups-due' }, view: 'chart', title: null, size: 'medium' },
    { id: 'starter-pipeline', source: { kind: 'standard', reportId: 'pipeline-by-stage' }, view: 'chart', title: null, size: 'medium' },
    { id: 'starter-lead-sources', source: { kind: 'standard', reportId: 'lead-source-performance' }, view: 'chart', title: null, size: 'medium' },
    { id: 'starter-quotations', source: { kind: 'standard', reportId: 'quotation-win-rate' }, view: 'chart', title: null, size: 'medium' },
    { id: 'starter-tickets', source: { kind: 'standard', reportId: 'tickets-by-status' }, view: 'chart', title: null, size: 'medium' },
    { id: 'starter-renewals', source: { kind: 'standard', reportId: 'contract-renewals' }, view: 'list', title: null, size: 'medium' },
];
export const STARTER_DASHBOARD_ID = 'starter';
export const STARTER_DASHBOARD_NAME = 'Starter dashboard';
