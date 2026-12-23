import type { GlobalSearchCategory } from '@/services/globalSearch.service';
import type { ScreenDto } from './dashboardScreens.types';
import type { ReportChart, ReportKind, ReportModule, ReportResult } from './report.types';

/** Dashboards (RPT-01, Jira CRM-322; widget library and My Day, CRM-594; people and period, CRM-595; personal layouts, CRM-596): backend /api/dashboards (modules/dashboards). */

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
/** The starter dashboard's id: standard reports, read only. */
export const STARTER_DASHBOARD_ID = 'starter';

/** A saved or standard report. */
export interface ReportWidgetSource {
    kind: 'saved' | 'standard';
    reportId: string;
}

/** The widgets of My Day (backend MY_DAY_KEYS): each is a tile of the strip and a widget of the library. */
export type MyDayKey = 'today-schedule' | 'overdue-work' | 'approvals-waiting' | 'my-tickets' | 'my-renewals';
/** The team widgets (backend TEAM_BOARDS): people side by side. */
export type TeamBoard = 'leaderboard' | 'workload';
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

// ── My Day (backend dashboard.myDay.ts) ──────────────────────────────────────

/** The page a row opens: a record's module, or the Approvals page. */
export type MyDayRowModule = 'activities' | 'leads' | 'opportunities' | 'contracts' | 'tickets' | 'approvals';
export type MyDayTone = 'default' | 'done' | 'warning' | 'danger';

export interface MyDayRow {
    /** Unique in its section. */
    key: string;
    module: MyDayRowModule;
    recordId: string;
    title: string;
    subtitle: string;
    /** The moment the row is about, ISO; null when it only has a day. */
    at: string | null;
    /** `YYYY-MM-DD` of an all-day or date-only row; null otherwise. */
    day: string | null;
    tone: MyDayTone;
    /** A short state shown as a chip ("SLA breached"); null for none. */
    tag: string | null;
}

export interface MyDaySection {
    key: MyDayKey;
    /** What is still open. */
    count: number;
    /** How many of those need attention now (late, breached, ending soon). */
    alert: number;
    /** The next moment something of the section is due, ISO; null when nothing is timed. */
    nextAt: string | null;
    /** The first rows; `count` counts them all. */
    rows: MyDayRow[];
}

export interface MyDayDto {
    /** The business day the sections are for, `YYYY-MM-DD`. */
    day: string;
    timeZone: string;
    /** Only the sections the viewer may see, in the strip's order. */
    sections: MyDaySection[];
}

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

export interface TeamBoardInput extends DashboardFilters {
    board: TeamBoard;
}

export interface TeamCell {
    /** Records counted. */
    count: number;
    /** What the column shows: the records' value for a money column, else their count. */
    value: number;
}

export interface TeamColumn {
    key: string;
    label: string;
    /** The module it counts (its identity colour marks the column). */
    module: string;
    /** `value` is a rupee amount (and `count` the records behind it). */
    money: boolean;
    /** Needs attention when above zero (overdue work). */
    alert: boolean;
    /** The days it counts and the date it goes by; null when it counts every date. */
    period: (PeriodRange & { label: string }) | null;
}

export interface TeamPerson {
    username: string;
    name: string;
    photoUrl: string | null;
    /** One per column, in the columns' order. */
    cells: TeamCell[];
}

/** A team widget's people side by side (CRM-598), counted with the viewer's access. */
export interface TeamBoardDto {
    board: TeamBoard;
    columns: TeamColumn[];
    /** The first people, the largest first column first. */
    people: TeamPerson[];
    /** People past the ones listed. */
    more: number;
    /** Only the picked people's records are counted (false: everyone the viewer can see). */
    narrowed: boolean;
}

export interface PipelineFigure {
    /** Deals. */
    count: number;
    /** Their Grand Total, in rupees. */
    amount: number;
}

export interface PipelineStage extends PipelineFigure {
    value: string;
    label: string;
}

/** A deal won lately, as the search box shows it. */
export interface PipelineWin {
    id: string;
    title: string;
    subtitle: string;
    href: string;
    amount: number;
    /** Who it is assigned to. */
    ownerName: string;
    /** When its stage became Closed Won, ISO. */
    wonAt: string;
}

/** The Pipeline widget (CRM-599): open deals stage by stage, what was won, the latest wins. */
export interface PipelineDto {
    /** Every open Sales Stage in the dropdown's order, an empty one too. */
    stages: PipelineStage[];
    open: PipelineFigure;
    won: PipelineFigure & {
        /** The days it covers and the date it goes by; null when it covers every date. */
        period: (PeriodRange & { label: string }) | null;
    };
    /** Newest first, of the last days. */
    wins: PipelineWin[];
    /** Only the picked people's deals are counted (false: everyone's the viewer can see). */
    narrowed: boolean;
}

// ── What is slipping, billing and renewals (CRM-670) ─────────────────────────

/** The kinds of the Needs attention widget (backend ATTENTION_KINDS). */
export type AttentionKind = 'tickets' | 'followups' | 'approvals' | 'deals';

export interface AttentionGroup {
    kind: AttentionKind;
    count: number;
    /** The first rows, the most urgent first; `count` counts them all. */
    rows: MyDayRow[];
}

export interface AttentionDto {
    /** The business day it is worked out for, `YYYY-MM-DD`. */
    day: string;
    /** Only the kinds the viewer may see. */
    groups: AttentionGroup[];
}

/** A deal with an amount to bill. */
export interface BillingDeal {
    id: string;
    code: string;
    organizationName: string;
    salesStage: string;
    ownerName: string;
    /** Its Grand Total, in rupees. */
    amount: number;
    billed: number;
    /** On sub-opportunities whose invoice isn't raised yet; part of `unbilled`. */
    inProcess: number;
    unbilled: number;
}

/** The Won and billed widget (CRM-673). */
export interface BillingDto {
    /** The deals won in the period, and how much of them is billed. */
    won: PipelineFigure & { billed: number };
    /** The days `won` covers; null when it covers every date. */
    period: PeriodRange | null;
    /** Every deal that still has an amount to bill, whatever the period. */
    unbilled: PipelineFigure;
    /** The largest amounts to bill first. */
    deals: BillingDeal[];
}

export interface RenewalContract {
    id: string;
    contractNumber: string;
    contractTitle: string;
    organizationName: string;
    ownerName: string;
    /** `YYYY-MM-DD`. */
    endDate: string;
    /** 0 = ends today. */
    daysLeft: number;
    /** In rupees; null when the contract has no value. */
    value: number | null;
}

/** The contracts that end within some days. */
export interface RenewalWindow extends PeriodRange {
    count: number;
    /** Their Contract Value together, in rupees. */
    value: number;
    /** The soonest first. */
    contracts: RenewalContract[];
}

/** The Contract renewals widget (CRM-674): the next 30 days, 31 to 60, 61 to 90. */
export interface RenewalsDto {
    windows: RenewalWindow[];
}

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

export interface GoalCell {
    goal: number;
    actual: number;
}

export interface GoalMetric {
    key: GoalMetricKey;
    label: string;
    /** `goal` and `actual` are rupee amounts. */
    money: boolean;
    /** The module it counts (its identity colour marks the figure). */
    module: string;
    /** The listed people's goals together; null when none of them has one for this figure. */
    goal: number | null;
    /** What the people with this goal brought in. */
    actual: number;
}

export interface GoalPerson {
    username: string;
    name: string;
    photoUrl: string | null;
    /** One per figure, in the figures' order; null = no goal for it. */
    cells: (GoalCell | null)[];
}

export interface GoalProgressInput {
    people: PeopleChoice;
    /** The running month, or the one before it. */
    month: 'this' | 'last';
}

/** The Monthly goals widget (CRM-606): a month's goals against what was brought in. */
export interface GoalProgressDto {
    month: GoalMonth;
    metrics: GoalMetric[];
    /** The first people with a goal, the furthest along first. */
    people: GoalPerson[];
    /** People with a goal past the ones listed (they are in the totals). */
    more: number;
    /** The viewer may set goals. */
    canSet: boolean;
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
