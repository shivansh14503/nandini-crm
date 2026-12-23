import type { GlobalSearchCategory } from '@/services/globalSearch.service';
import type { ScreenDto } from './dashboardScreens.types';
import type { ReportChart, ReportKind, ReportModule, ReportResult } from './report.types';

/** The saved dashboards of the Dashboard page, and its people and period (RPT-01, Jira CRM-322): backend /api/dashboards (modules/dashboards). The fixed screens are in dashboardScreens.types.ts. */

export type WidgetView = 'number' | 'chart' | 'list';
export type WidgetSize = 'small' | 'medium' | 'wide' | 'large';
export type DashboardScope = 'personal' | 'role' | 'starter';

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

/** Most widgets on one dashboard (backend MAX_WIDGETS). */
export const MAX_WIDGETS = 24;
/** The built-in dashboard's id: standard reports, read only. */
export const STARTER_DASHBOARD_ID = 'starter';

/** A saved or standard report. */
export interface ReportWidgetSource {
    kind: 'saved' | 'standard';
    reportId: string;
}

/** The widgets of the library that draw themselves (backend BUILT_IN_WIDGET_KEYS, compared by contractSync.test.ts). */
export const BUILT_IN_WIDGET_KEYS = [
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
    'lead-sources',
    'product-categories',
    'contract-renewals',
    'renewal-calendar',
    'won-and-billed',
    'ticket-queue',
    'ticket-trend',
    'ticket-topics',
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

export type WidgetSource = ReportWidgetSource | BuiltInWidgetSource;

export const isReportSource = (source: WidgetSource): source is ReportWidgetSource => source.kind !== 'builtin';

/** One source, as text: the same widget always reads the same. */
export const sourceKey = (source: WidgetSource): string => (isReportSource(source) ? `${source.kind}:${source.reportId}` : `builtin:${source.widgetKey}`);

export interface Widget {
    id: string;
    source: WidgetSource;
    /** How a report widget shows its report; a built-in widget draws itself and doesn't use it. */
    view: WidgetView;
    /** Shown instead of the report's or the widget's name; null = that name. */
    title: string | null;
    size: WidgetSize;
    /** A report widget follows the period picked on the page. */
    followsPeriod: boolean;
    /** The date field of its report's module the period goes by; null = worked out from the report. */
    periodField: string | null;
    /** A role dashboard's widget everyone keeps: on their own arrangement they can move and resize it only. */
    locked: boolean;
}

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
    /** A report widget's report; null when it was deleted or isn't open to the viewer (and for a built-in widget). */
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
}

export interface DashboardDto extends DashboardSummaryDto {
    description: string | null;
    roleIds: number[];
    owner: string | null;
    ownerName: string | null;
    widgets: WidgetDto[];
    /** The period the page opens it on until the viewer picks another; null = all time. */
    defaultPeriod: DefaultPeriodPreset | null;
    /** A role dashboard the viewer can't change: they arrange it for themselves instead. */
    canPersonalize: boolean;
    /** The widgets are the viewer's own arrangement of it, not the role's default. */
    personalized: boolean;
    updatedAt: string | null;
}

export interface DashboardListDto {
    /** The fixed screens the viewer's role opens, in tab order. */
    screens: ScreenDto[];
    /** The saved dashboards they can open. */
    dashboards: DashboardSummaryDto[];
    /** What the page opens on: a screen's key or a dashboard's id. */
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
    | 'this_week'
    | 'this_month'
    | 'last_month'
    | 'this_quarter'
    | 'last_quarter'
    | 'this_year'
    | 'last_7_days'
    | 'last_30_days'
    | 'last_90_days'
    | 'custom';

/** The periods a dashboard can open on: the ones counted from today. */
export type DefaultPeriodPreset = Exclude<PeriodPreset, 'all' | 'custom'>;

/** The period the page shows; `from` and `to` (`YYYY-MM-DD`) are a custom period's. */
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
    /** The days it shows and the date field it goes by; null when it shows every date. */
    period: (PeriodRange & { field: string; label: string }) | null;
}

export interface WidgetRunInput extends DashboardFilters {
    source: ReportWidgetSource;
    view: WidgetView;
    followsPeriod: boolean;
    periodField: string | null;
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

/** The people whose goals the viewer may set, with the goals they have this month. */
export interface GoalTargetsDto {
    month: GoalMonth;
    metrics: { key: GoalMetricKey; label: string; money: boolean }[];
    people: { username: string; name: string; photoUrl: string | null; targets: (number | null)[] }[];
}

/** A goal to set from this month on; null ends it. */
export interface GoalTargetInput {
    username: string;
    metric: GoalMetricKey;
    target: number | null;
}

/** The saved part of a widget (drops the resolved report and library entry). */
export const toWidget = ({ id, source, view, title, size, followsPeriod, periodField, locked }: Widget): Widget => ({ id, source, view, title, size, followsPeriod, periodField, locked });
