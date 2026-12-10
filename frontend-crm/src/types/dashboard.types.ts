import type { ReportChart, ReportKind, ReportModule, ReportResult } from './report.types';

/** Dashboards (RPT-01, Jira CRM-322): backend /api/dashboards (modules/dashboards). */

export type WidgetView = 'number' | 'chart' | 'list';
export type WidgetSize = 'small' | 'medium' | 'large';
export type DashboardScope = 'personal' | 'role' | 'starter';

export const WIDGET_VIEWS: { value: WidgetView; label: string }[] = [
    { value: 'number', label: 'Number' },
    { value: 'chart', label: 'Chart' },
    { value: 'list', label: 'List' },
];

export const WIDGET_SIZES: { value: WidgetSize; label: string }[] = [
    { value: 'small', label: 'A third of the row' },
    { value: 'medium', label: 'Half the row' },
    { value: 'large', label: 'The whole row' },
];

/** Most widgets on one dashboard (backend MAX_WIDGETS). */
export const MAX_WIDGETS = 24;
/** The starter dashboard's id: standard reports, read only. */
export const STARTER_DASHBOARD_ID = 'starter';

export interface WidgetSource {
    kind: 'saved' | 'standard';
    reportId: string;
}

export interface Widget {
    id: string;
    source: WidgetSource;
    view: WidgetView;
    /** Shown instead of the report's name; null = the report's name. */
    title: string | null;
    size: WidgetSize;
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
    /** Null when the report was deleted or isn't open to the viewer. */
    report: WidgetReport | null;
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

/** The saved part of a widget (drops the resolved report). */
export const toWidget = ({ id, source, view, title, size }: Widget): Widget => ({ id, source, view, title, size });
