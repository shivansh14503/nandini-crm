import { z } from 'zod';
import { conditionGroupSchema } from '../conditions/conditions.validator.js';
import { reportDefinitionSchema, reportModuleSchema, type ReportModule } from '../reports/report.definition.js';
import { BUILT_IN_WIDGET_KEYS } from './dashboard.builtins.js';
import { peopleSchema, periodSchema } from './dashboard.filters.js';

/**
 * A dashboard's widgets (admin plan RPT-01, Jira CRM-322; widget library CRM-594), which people know as **dashlets**, saved
 * as `Dashboard.widgetsJson`:
 *
 *   { id, source, view: 'number' | 'chart' | 'list', title?, size, under, period?, followsPeriod, periodField?, people?, rows?,
 *     options?, locked }
 *
 * `source` says what the widget shows:
 * - `{ kind: 'saved' | 'standard', reportId }`: one report (RPT-02 / RPT-03) as a number tile (the record count, or a
 *   summary's first total), a chart (the report's chart, in its chart type: a summary's, or a table report's
 *   "Chart by") or a list (a table report's first rows, or a summary's rows).
 * - `{ kind: 'builtin', widgetKey }`: a widget of the library (dashboard.builtins.ts), mostly a panel of one of the
 *   built-in tabs; it draws itself, and its `view` is not used.
 * - `{ kind: 'own', module, definition }`: records of a module as whoever made the widget wants them: a report definition
 *   (columns, conditions, groups, totals) that lives in the widget alone. Everyone sees only the records their role shows them.
 * `title` is its own name; none = the name of what it shows.
 * `size` is its width on a wide screen: a third, half, two thirds or the whole row. With `under` it stands under the widget
 * before it, in the same column, and is as wide as that one.
 * `period` is a period of its own, whatever the page shows; that is where days still ahead (`tomorrow`) are picked. Without one
 * `followsPeriod` says whether it follows the period of the page (CRM-595) or shows every date. `periodField` is the date field
 * of its module it goes by; none = worked out from the report (dashboard.filters.ts).
 * `people` are the people it is narrowed to, whoever the page is narrowed to.
 * `rows` is how many rows a list shows; none = as many as it is made for.
 * `options` are what can be set on a built-in widget (`WidgetOptions`).
 * `locked` is set by an admin on a role dashboard's widget (CRM-596): people who arrange that dashboard for themselves
 * can move and resize it, not remove or change it (dashboard.personal.ts).
 */

export const WIDGET_VIEWS = ['number', 'chart', 'list'] as const;
export type WidgetView = (typeof WIDGET_VIEWS)[number];
/** A third, half, two thirds and the whole of the row. */
export const WIDGET_SIZES = ['small', 'medium', 'wide', 'large'] as const;
export type WidgetSize = (typeof WIDGET_SIZES)[number];
export const MAX_WIDGETS = 24;
/** Rows a list widget shows until somebody says how many, and the most it can be told to. */
export const LIST_WIDGET_ROWS = 10;
export const MAX_LIST_ROWS = 50;
/** Fields of its records that can be added to a built-in list. */
export const MAX_ROW_COLUMNS = 8;

/** A saved or standard report. */
export const reportSourceSchema = z.object({
    kind: z.enum(['saved', 'standard']),
    reportId: z.string().trim().min(1).max(50),
});
const builtInSourceSchema = z.object({
    kind: z.literal('builtin'),
    widgetKey: z.enum(BUILT_IN_WIDGET_KEYS, { error: 'This dashlet is not in the library.' }),
});
/** Records of a module by a definition of the widget's own. */
export const ownSourceSchema = z.object({ kind: z.literal('own'), module: reportModuleSchema, definition: reportDefinitionSchema });
const sourceSchema = z.discriminatedUnion('kind', [reportSourceSchema, builtInSourceSchema, ownSourceSchema]);

/** One value or none, stored as null. */
const orNull = <T extends z.ZodType>(schema: T) => schema.nullish().transform((value) => value ?? null);

/**
 * What can be set on a built-in widget; what one of them doesn't have is ignored. The keys of `parts` and `measure` are the
 * widget's own (frontend `components/dashboards/saved/dashlet/specs.ts`).
 */
const optionsSchema = z.object({
    /** What it shows of all it can (figures of a row of tiles, columns of a table, kinds of a list), in order; null = all of it, as it comes. */
    parts: orNull(z.array(z.string().trim().min(1).max(60)).min(1, { message: 'Pick at least one thing to show.' }).max(30)),
    /** The one figure it goes by; null = the one picked beside it on the board. */
    measure: orNull(z.string().trim().min(1).max(60)),
    /** Conditions the records it counts must meet, by their module. */
    conditions: z
        .partialRecord(reportModuleSchema, conditionGroupSchema)
        .default({})
        .transform((byModule) => Object.fromEntries(Object.entries(byModule).filter(([, group]) => group && group.conditions.length > 0)) as Partial<Record<ReportModule, z.infer<typeof conditionGroupSchema>>>),
    /** Fields its rows show besides the usual, by the module of the row. */
    columns: z.partialRecord(reportModuleSchema, z.array(z.string().trim().min(1).max(200)).max(MAX_ROW_COLUMNS, { message: `A list takes at most ${MAX_ROW_COLUMNS} more columns.` })).default({}),
});
export type WidgetOptions = z.infer<typeof optionsSchema>;

export const widgetSchema = z.object({
    id: z.string().trim().min(1).max(50),
    source: sourceSchema,
    view: z.enum(WIDGET_VIEWS),
    title: z
        .string()
        .trim()
        .max(120, { message: 'A dashlet’s name cannot exceed 120 characters.' })
        .nullish()
        .transform((v) => v || null),
    size: z.enum(WIDGET_SIZES).default('medium'),
    under: z.boolean().default(false),
    period: orNull(periodSchema),
    followsPeriod: z.boolean().default(true),
    periodField: z
        .string()
        .trim()
        .max(200)
        .nullish()
        .transform((v) => v || null),
    people: orNull(peopleSchema),
    rows: orNull(z.number().int().min(1, { message: 'A list shows at least 1 row.' }).max(MAX_LIST_ROWS, { message: `A list shows at most ${MAX_LIST_ROWS} rows.` })),
    options: orNull(optionsSchema),
    locked: z.boolean().default(false),
});

export const widgetsSchema = z
    .array(widgetSchema)
    .max(MAX_WIDGETS, { message: `A dashboard can hold at most ${MAX_WIDGETS} dashlets.` })
    .refine((list) => new Set(list.map((w) => w.id)).size === list.length, { message: 'Each dashlet needs its own id.' })
    .transform((list) => keepInColumns(list));

export type Widget = z.infer<typeof widgetSchema>;
export type WidgetSource = Widget['source'];
export type ReportWidgetSource = z.infer<typeof reportSourceSchema>;
export type OwnWidgetSource = z.infer<typeof ownSourceSchema>;

/** It shows a saved or a standard report. */
export const isReportSource = (source: WidgetSource): source is ReportWidgetSource => source.kind === 'saved' || source.kind === 'standard';
/** It shows records by a report definition: a report's, or its own. */
export const runsDefinition = (source: WidgetSource): source is ReportWidgetSource | OwnWidgetSource => source.kind !== 'builtin';

/** What a widget has besides what it shows, before anybody set anything. */
export const PLAIN_WIDGET = { title: null, size: 'medium', under: false, period: null, followsPeriod: true, periodField: null, people: null, rows: null, options: null, locked: false } as const satisfies Omit<Widget, 'id' | 'source' | 'view'>;

/**
 * The widgets that `stays` keeps, each in its column: where the top one of a column goes, the one under it takes its place.
 * The first widget of all stands under nothing. Pure.
 */
export function keepInColumns<T extends Pick<Widget, 'under'>>(widgets: readonly T[], stays: (widget: T) => boolean = () => true): T[] {
    let column = 0;
    /** The column of the last one that stayed. */
    let last: number | null = null;
    return widgets.flatMap((widget) => {
        if (!widget.under) column += 1;
        if (!stays(widget)) return [];
        const under = column === last;
        last = column;
        return [under === widget.under ? widget : { ...widget, under }];
    });
}

/** The saved widgets. One that no longer reads (a key the library doesn't have any more) is left out; the others stay. */
export function parseWidgets(json: string): Widget[] {
    let saved: unknown;
    try {
        saved = JSON.parse(json);
    } catch {
        return [];
    }
    const ids = new Set<string>();
    const read = (Array.isArray(saved) ? saved : []).map((item): { under: boolean; widget: Widget | null } => {
        const { success, data } = widgetSchema.safeParse(item);
        if (!success || ids.has(data.id)) return { under: (item as Partial<Widget> | null)?.under === true, widget: null };
        ids.add(data.id);
        return { under: data.under, widget: data };
    });
    return keepInColumns(read, ({ widget }) => widget !== null).map(({ under, widget }) => ({ ...widget!, under }));
}

/**
 * The built-in dashboard: the standard reports (RPT-03) as widgets, for everyone. Each person can arrange it for themselves,
 * as the built-in tabs (dashboard.tabs.ts); widgets on modules the user can't view are left out. Its id stays 'starter':
 * schedules and sent emails link to it.
 */
const starter = (id: string, reportId: string, view: WidgetView): Widget => ({ ...PLAIN_WIDGET, id: `starter-${id}`, source: { kind: 'standard', reportId }, view });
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
