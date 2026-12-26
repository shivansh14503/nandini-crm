import type { ConditionGroup } from '@/lib/conditions/conditions';
import type { GlobalSearchCategory } from '@/services/globalSearch.service';
import type { ReportExportFormat } from '@/services/report.service';
import type { QueueKind, ScreenDto } from './dashboardScreens.types';
import type { ReportChart, ReportDefinition, ReportKind, ReportModule, ReportResult } from './report.types';

/**
 * The boards of the Dashboard page (the built-in tabs and the dashboards people save) with their widgets, which people know as
 * dashlets, and the page's people and period (RPT-01, Jira CRM-322): backend /api/dashboards (modules/dashboards). What the
 * built-in tabs answer is in dashboardScreens.types.ts.
 */

export type WidgetView = 'number' | 'chart' | 'list';
export type WidgetSize = 'small' | 'medium' | 'wide' | 'large';
/** `screen`: a built-in tab, whose id is its key. */
export type DashboardScope = 'personal' | 'role' | 'starter' | 'screen';

export const WIDGET_VIEWS: { value: WidgetView; label: string }[] = [
    { value: 'number', label: 'Number' },
    { value: 'chart', label: 'Chart' },
    { value: 'list', label: 'List' },
];

export const WIDGET_SIZES: { value: WidgetSize; label: string }[] = [
    { value: 'small', label: 'A third of the row' },
    { value: 'medium', label: 'Half the row' },
    { value: 'wide', label: 'Two thirds of the row' },
    { value: 'large', label: 'The whole row' },
];

/** Most widgets on one board, rows of one list and fields added to one list (backend dashboard.definition.ts). */
export const MAX_WIDGETS = 24;
export const MAX_LIST_ROWS = 50;
export const MAX_ROW_COLUMNS = 8;

/** A saved or standard report. */
export interface ReportWidgetSource {
    kind: 'saved' | 'standard';
    reportId: string;
}

/** Records of a module by a report definition that lives in the widget. */
export interface OwnWidgetSource {
    kind: 'own';
    module: ReportModule;
    definition: ReportDefinition;
}

/** The widgets of the library that draw themselves (backend BUILT_IN_WIDGET_KEYS, compared by contractSync.test.ts). */
export const BUILT_IN_WIDGET_KEYS = [
    'today-tiles',
    'today-queue',
    'next-up',
    'week-ahead',
    'my-goals',
    'today-schedule',
    'overdue-work',
    'approvals-waiting',
    'my-tickets',
    'my-renewals',
    'needs-attention',
    'recently-opened',
    'monthly-goals',
    'sales-trend',
    'sales-pipeline',
    'deals-to-push',
    'sales-sources',
    'sales-people',
    'sales-categories',
    'lead-sources',
    'product-categories',
    'renewal-tiles',
    'contract-renewals',
    'renewal-calendar',
    'won-and-billed',
    'renewal-people',
    'ticket-tiles',
    'ticket-queue',
    'ticket-load',
    'ticket-trend',
    'ticket-topics',
    'team-tiles',
    'team-table',
    'team-leaderboard',
    'team-workload',
    'system-health',
    'signed-in-now',
] as const;
export type BuiltInWidgetKey = (typeof BUILT_IN_WIDGET_KEYS)[number];

export interface BuiltInWidgetSource {
    kind: 'builtin';
    widgetKey: BuiltInWidgetKey;
}

export type WidgetSource = ReportWidgetSource | BuiltInWidgetSource | OwnWidgetSource;
/** What runs a report definition: a report's, or the widget's own. */
export type DefinitionSource = ReportWidgetSource | OwnWidgetSource;

/** It shows a saved or a standard report. */
export const isReportSource = (source: WidgetSource): source is ReportWidgetSource => source.kind === 'saved' || source.kind === 'standard';
export const runsDefinition = (source: WidgetSource): source is DefinitionSource => source.kind !== 'builtin';

/** What a source shows, as text; a widget's own records go by their module, however their definition changes. */
export const sourceKey = (source: WidgetSource): string => (source.kind === 'builtin' ? `builtin:${source.widgetKey}` : source.kind === 'own' ? `own:${source.module}` : `${source.kind}:${source.reportId}`);

/** What can be set on a built-in widget; what one of them doesn't have is ignored (saved/dashlet/specs.ts says which has what). */
export interface WidgetOptions {
    /** What it shows of all it can (figures of a row of tiles, columns of a table, kinds of a list), in order; null = all of it, as it comes. */
    parts: string[] | null;
    /** The one figure it goes by; null = the one picked beside it on the board. */
    measure: string | null;
    /** Conditions the records it counts must meet, by their module. */
    conditions: Partial<Record<ReportModule, ConditionGroup>>;
    /** Fields its rows show besides the usual, by the module of the row. */
    columns: Partial<Record<ReportModule, string[]>>;
}

export interface Widget {
    id: string;
    source: WidgetSource;
    /** How a widget that runs a definition shows it; a built-in widget draws itself and doesn't use it. */
    view: WidgetView;
    /** Its own name; null = the name of what it shows. */
    title: string | null;
    size: WidgetSize;
    /** It stands under the widget before it, in the same column, and is as wide as that one. */
    under: boolean;
    /** A period of its own, whatever the page shows; null = see `followsPeriod`. */
    period: Period | null;
    /** Without a period of its own: it follows the page's, or shows every date. */
    followsPeriod: boolean;
    /** The date field of its module the period goes by; null = worked out from the report. */
    periodField: string | null;
    /** People of its own, whoever the page is narrowed to; null = the page's. */
    people: PeopleChoice | null;
    /** Rows of its list; null = as many as it is made for. */
    rows: number | null;
    options: WidgetOptions | null;
    /** A role dashboard's widget everyone keeps: on their own arrangement they can move and resize it only. */
    locked: boolean;
}

/** What a widget has besides what it shows, before anybody set anything. */
export const PLAIN_WIDGET: Omit<Widget, 'id' | 'source' | 'view'> = { title: null, size: 'medium', under: false, period: null, followsPeriod: true, periodField: null, people: null, rows: null, options: null, locked: false };
export const PLAIN_OPTIONS: WidgetOptions = { parts: null, measure: null, conditions: {}, columns: {} };

/** A built-in widget as the library lists it. */
export interface LibraryWidget {
    key: BuiltInWidgetKey;
    name: string;
    description: string;
    /** The heading the library lists it under. */
    category: string;
    /** The module whose identity colour it wears; null = the brand accent. */
    module: string | null;
    /** The width it is added with. */
    defaultSize: WidgetSize;
}

/** The report a widget shows, as the viewer can open it. */
export interface WidgetReport {
    name: string;
    module: ReportModule;
    kind: ReportKind;
    /** The type of the report's chart; null when it has nothing to plot (a table report without "Chart by"). */
    chart: ReportChart | null;
}

export interface WidgetDto extends Widget {
    /** What a widget that runs a definition shows; null when it was deleted or isn't open to the viewer (and for a built-in widget). */
    report: WidgetReport | null;
    /** A built-in widget as the viewer may use it; null when they may not (and for a report widget). */
    builtin: LibraryWidget | null;
}

export interface DashboardSummaryDto {
    id: string;
    name: string;
    scope: DashboardScope;
    canEdit: boolean;
    isHome: boolean;
    /** It stands among the tabs all the time: the viewer made it, or it was made for their role. */
    tab: boolean;
    /** Null for what is built in. */
    createdAt: string | null;
}

export interface DashboardDto extends DashboardSummaryDto {
    description: string | null;
    roleIds: number[];
    owner: string | null;
    ownerName: string | null;
    widgets: WidgetDto[];
    /** The period the page opens it on until the viewer picks another; null = all time. */
    defaultPeriod: DefaultPeriodPreset | null;
    /** The viewer can't change it, but arrange it for themselves: a role's dashboard, and everything built in. */
    canPersonalize: boolean;
    /** The widgets are the viewer's own arrangement of it, not the default. */
    personalized: boolean;
    /** When that arrangement was saved; null while they have none. */
    layoutAt: string | null;
    /** Null for what is built in. */
    updatedAt: string | null;
}

export interface DashboardListDto {
    /** The built-in tabs the viewer's role opens, in order. */
    screens: ScreenDto[];
    /** Those tabs as boards, each as the viewer arranged it or as everybody starts with it. */
    boards: DashboardDto[];
    /** The saved dashboards they can open. */
    dashboards: DashboardSummaryDto[];
    /** What the page opens on: a tab's key or a dashboard's id. */
    homeId: string;
    /** They set somebody's monthly goals. */
    canSetGoals: boolean;
}

export interface DashboardCreateInput {
    name: string;
    description?: string | null;
    scope: 'personal' | 'role';
    roleIds: number[];
    widgets: Widget[];
    defaultPeriod: DefaultPeriodPreset | null;
}

export interface DashboardUpdateInput {
    name?: string;
    description?: string | null;
    roleIds?: number[];
    widgets?: Widget[];
    defaultPeriod?: DefaultPeriodPreset | null;
    updatedAt: string;
}

// ── People and period (backend dashboard.filters.ts) ─────────────────────────

/** Whose records the page shows: everyone the viewer can see, the viewer, the viewer and their team, or one person. */
export type PeopleChoice = { kind: 'everyone' | 'me' | 'team' } | { kind: 'user'; username: string };

export type PeriodPreset =
    | 'all'
    | 'today'
    | 'yesterday'
    | 'tomorrow'
    | 'this_week'
    | 'last_week'
    | 'next_week'
    | 'this_month'
    | 'last_month'
    | 'next_month'
    | 'this_quarter'
    | 'last_quarter'
    | 'next_quarter'
    | 'this_year'
    | 'last_7_days'
    | 'last_30_days'
    | 'last_90_days'
    | 'next_7_days'
    | 'next_30_days'
    | 'next_90_days'
    | 'custom';

/** The periods a dashboard can open on: the ones counted from today that a whole page can go by. */
export type DefaultPeriodPreset = 'today' | 'this_week' | 'this_month' | 'last_month' | 'this_quarter' | 'last_quarter' | 'this_year' | 'last_7_days' | 'last_30_days' | 'last_90_days';

/** The period a page or a dashlet shows; `from` and `to` (`YYYY-MM-DD`) are a custom period's. */
export interface Period {
    preset: PeriodPreset;
    from?: string | null;
    to?: string | null;
}

/** What the page's widgets run with. */
export interface DashboardFilters {
    people: PeopleChoice;
    period: Period;
}

/** The user's own pick; no period = the open dashboard's default period (all time when it has none). */
export interface DashboardFilterPick {
    people: PeopleChoice;
    period: Period | null;
}

/** The people the viewer can narrow the page to. */
export interface DashboardPeople {
    /** The viewer's role shows them other people's records, so "Everyone" and "Me" differ. */
    seesOthers: boolean;
    /** How many people are below the viewer in Reports to (0 = no "My team"). */
    team: number;
    /** Their usernames, also of those who left: "My team" counts their records too. */
    members: string[];
    /** Who they can pick one by one. */
    users: { username: string; name: string }[];
}

/** Calendar days, both included. */
export interface PeriodRange {
    from: string;
    to: string;
}

/** How the page's filters reached one widget. */
export interface WidgetFilters {
    /** It shows only the picked people's records. */
    people: boolean;
    /** The days it shows and the date field it goes by; null when it shows every date. `replaces`: they take the place of days the report keeps for that date. */
    period: (PeriodRange & { field: string; label: string; replaces: boolean }) | null;
}

/** What a widget that runs a definition is asked for. */
export interface WidgetAsk extends DashboardFilters {
    source: DefinitionSource;
    view: WidgetView;
    /** The period is the dashlet's own: it holds for a report that keeps dates of its own too. */
    ownPeriod: boolean;
    followsPeriod: boolean;
    periodField: string | null;
}
export interface WidgetRunInput extends WidgetAsk {
    rows?: number;
}
export interface WidgetExportInput extends WidgetAsk {
    format: ReportExportFormat;
    /** The file's name: what the widget is called. */
    name: string;
}

/** What a dashlet asks of the records of one module, besides the people and the period. */
export interface RecordsAsk {
    conditions?: ConditionGroup | null;
    /** Only those whose date `field` falls in `period`: for what shows how things stand now. */
    within?: { field: string; period: Period } | null;
    /** Fields their rows carry besides the usual (`RecordRowDto.cells`). */
    columns?: string[];
}

/** What a built-in tab, or a part of it, is asked for: its people, its period when it has one, and what else a dashlet narrows it to. */
export interface ScreenInput extends Partial<DashboardFilters> {
    records?: Partial<Record<ReportModule, RecordsAsk>>;
    /** Today's queue holds only these. */
    kinds?: QueueKind[];
    /** As many rows as a dashlet lists, where the answer holds fewer by itself. */
    rows?: number;
}

export interface WidgetRunDto {
    view: WidgetView;
    result: ReportResult;
    filters: WidgetFilters;
    /** A number widget under a period: the same report over the days it is compared with. */
    previous: (PeriodRange & { result: ReportResult }) | null;
}

// ── What the widgets with an answer of their own show ───────────────────────

/** One record of the "Recently opened" widget (CRM-598), shown as the search box shows a result. */
export interface RecentlyOpenedRow {
    module: GlobalSearchCategory;
    recordId: string;
    title: string;
    subtitle: string;
    /** The record's stage or status; null for none. */
    meta: string | null;
    href: string;
    /** When the user last opened it, ISO. */
    openedAt: string;
}

// ── Monthly goals ────────────────────────────────────────────────────────────

/** A figure a monthly goal is set for (backend GOAL_METRICS). */
export type GoalMetricKey = 'won' | 'leads' | 'activities';

export interface GoalMonth {
    /** `YYYY-MM`. */
    key: string;
    from: string;
    to: string;
    days: number;
    /** How many of its days have begun: today's date in the running month, all of them in a past one. */
    day: number;
}

/** The people whose goals the viewer may set, each with one target per metric (null = none). Pulse's daily goals have the same shape. */
export interface GoalTargets<K extends string = string> {
    /** `max` = the largest goal the server takes. */
    metrics: { key: K; label: string; money: boolean; max?: number }[];
    people: { username: string; name: string; photoUrl: string | null; targets: (number | null)[] }[];
}

/** With the goals they have this month. */
export interface GoalTargetsDto extends GoalTargets<GoalMetricKey> {
    month: GoalMonth;
}

/** A goal to set from now on; null ends it. */
export interface GoalTargetInput<K extends string = GoalMetricKey> {
    username: string;
    metric: K;
    target: number | null;
}

/** The saved part of a widget (drops the resolved report and library entry). */
export const toWidget = ({ id, source, view, title, size, under, period, followsPeriod, periodField, people, rows, options, locked }: Widget): Widget => ({
    id,
    source,
    view,
    title,
    size,
    under,
    period,
    followsPeriod,
    periodField,
    people,
    rows,
    options,
    locked,
});
