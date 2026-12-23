import { z } from 'zod';
import { BUILT_IN_WIDGET_KEYS } from './dashboard.builtins.js';

/**
 * A dashboard's widgets (admin plan RPT-01, Jira CRM-322; widget library CRM-594), saved as `Dashboard.widgetsJson`:
 *
 *   { id, source, view: 'number' | 'chart' | 'list', title?, size, followsPeriod, periodField?, locked }
 *
 * `source` says what the widget shows:
 * - `{ kind: 'saved' | 'standard', reportId }`: one report (RPT-02 / RPT-03) as a number tile (the record count, or a
 *   summary's first total), a chart (the report's chart, in its chart type: a summary's, or a table report's
 *   "Chart by") or a list (a table report's first rows, or a summary's rows).
 * - `{ kind: 'builtin', widgetKey }`: a widget of the library (dashboard.builtins.ts), mostly a panel of one of the
 *   fixed screens; it draws itself, and its `view` is not used.
 * `size` is its width on a wide screen: a third, half, two thirds or the whole row.
 * `followsPeriod` says whether a report widget follows the period picked on the Dashboard page (CRM-595), and
 * `periodField` the date field of its report's module it goes by; none = worked out from the report
 * (dashboard.filters.ts).
 * `locked` is set by an admin on a role dashboard's widget (CRM-596): people who arrange that dashboard for themselves
 * can move and resize it, not remove or change it (dashboard.personal.ts).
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
    followsPeriod: z.boolean().default(true),
    periodField: z
        .string()
        .trim()
        .max(200)
        .nullish()
        .transform((v) => v || null),
    locked: z.boolean().default(false),
});

export const widgetsSchema = z
    .array(widgetSchema)
    .max(MAX_WIDGETS, { message: `A dashboard can hold at most ${MAX_WIDGETS} widgets.` })
    .refine((list) => new Set(list.map((w) => w.id)).size === list.length, { message: 'Each widget needs its own id.' });

export type Widget = z.infer<typeof widgetSchema>;
export type WidgetSource = Widget['source'];
export type ReportWidgetSource = z.infer<typeof reportSourceSchema>;

export const isReportSource = (source: WidgetSource): source is ReportWidgetSource => source.kind !== 'builtin';

/** The saved widgets. One that no longer reads (a key the library doesn't have any more) is left out; the others stay. */
export function parseWidgets(json: string): Widget[] {
    let saved: unknown;
    try {
        saved = JSON.parse(json);
    } catch {
        return [];
    }
    const ids = new Set<string>();
    return (Array.isArray(saved) ? saved : []).flatMap((item): Widget[] => {
        const { success, data } = widgetSchema.safeParse(item);
        if (!success || ids.has(data.id)) return [];
        ids.add(data.id);
        return [data];
    });
}

/**
 * The built-in dashboard: the standard reports (RPT-03) as widgets, for everyone. It can't be changed, only copied;
 * widgets on modules the user can't view are left out. Its id stays 'starter': schedules and sent emails link to it.
 */
const starter = (id: string, reportId: string, view: WidgetView): Widget => ({
    id: `starter-${id}`,
    source: { kind: 'standard', reportId },
    view,
    title: null,
    size: 'medium',
    followsPeriod: true,
    periodField: null,
    locked: false,
});
export const STARTER_WIDGETS: readonly Widget[] = [
    starter('follow-ups', 'follow-ups-due', 'chart'),
    starter('pipeline', 'pipeline-by-stage', 'chart'),
    starter('lead-sources', 'lead-source-performance', 'chart'),
    starter('quotations', 'quotation-win-rate', 'chart'),
    starter('tickets', 'tickets-by-status', 'chart'),
    starter('renewals', 'contract-renewals', 'list'),
];
export const STARTER_DASHBOARD_ID = 'starter';
export const STARTER_DASHBOARD_NAME = 'Standard reports';
