import type { ReportChart, ReportKind, ReportModule, ReportResult } from './report.types';

/** Dashboards (RPT-01, Jira CRM-322; widget library and My Day, CRM-594): backend /api/dashboards (modules/dashboards). */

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
/** A widget of the library that draws itself (backend BUILT_IN_WIDGET_KEYS). */
export type BuiltInWidgetKey = MyDayKey;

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
    updatedAt: string | null;
}

export interface DashboardListDto {
    dashboards: DashboardSummaryDto[];
    homeId: string;
}

export interface DashboardCreateInput {
    name: string;
    description?: string | null;
    scope: 'personal' | 'role';
    roleIds: number[];
    widgets: Widget[];
}

export interface DashboardUpdateInput {
    name?: string;
    description?: string | null;
    roleIds?: number[];
    widgets?: Widget[];
    updatedAt: string;
}

export interface WidgetRunDto {
    view: WidgetView;
    result: ReportResult;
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

/** The saved part of a widget (drops the resolved report and library entry). */
export const toWidget = ({ id, source, view, title, size }: Widget): Widget => ({ id, source, view, title, size });
