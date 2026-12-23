import { useMemo } from 'react';
import { chartSummary } from '@/components/reports/reportChart';
import { useReports, useStandardReports } from '@/hooks/queries/useReports';
import { sourceKey, type ReportWidgetSource, type WidgetDto, type WidgetReport, type WidgetView } from '@/types/dashboard.types';
import { reportModuleLabel, type ReportChart, type ReportDefinition, type ReportKind, type ReportModule, type SummaryDefinition } from '@/types/report.types';
import type { Shape } from './WidgetShape';

/** A report a widget can show, as the library lists it and the Change widget dialog offers it. */
export interface ReportOption {
    key: string;
    source: ReportWidgetSource;
    name: string;
    module: ReportModule;
    kind: ReportKind;
    /** What its chart draws; null when there is nothing to chart (a table report without "Chart by"). */
    chart: ReportChart | null;
    /** What that chart looks like as a widget; null without one. */
    shape: Shape | null;
    group: ReportGroup;
}

export const REPORT_GROUPS = ['Standard reports', 'Saved reports'] as const;
export type ReportGroup = (typeof REPORT_GROUPS)[number];

/** Columns or a line over time, ranked rows for any other grouping, one figure without one. */
function shapeOf({ chart, groups }: SummaryDefinition): Shape {
    const [by] = groups;
    if (chart === 'number' || !by) return 'number';
    // "Due" sorts dates into a few boxes (overdue, today, later): no line of time.
    if (!by.bucket || by.bucket === 'due') return 'rank';
    return chart === 'line' || chart === 'area' ? 'line' : 'bars';
}

export interface ReportOptions {
    options: ReportOption[];
    loading: boolean;
    /** One of the two lists couldn't be read; the other one's reports are there. */
    failed: boolean;
    retry: () => void;
}

/** The reports the viewer can put on a dashboard: the standard ones, then the saved ones they can open. */
export function useReportOptions(): ReportOptions {
    const standard = useStandardReports();
    const saved = useReports();
    const options = useMemo(() => {
        const option = (source: ReportWidgetSource, { name, module }: { name: string; module: ReportModule }, definition: ReportDefinition, group: ReportGroup): ReportOption => {
            const plotted = chartSummary(definition);
            return { key: sourceKey(source), source, name, module, kind: definition.kind, chart: plotted?.chart ?? null, shape: plotted && shapeOf(plotted), group };
        };
        return [
            ...(standard.data ?? []).map((report) => option({ kind: 'standard', reportId: report.id }, report, report.definition, 'Standard reports')),
            // A saved report whose definition can't be read any more has nothing to show.
            ...(saved.data ?? []).flatMap((report) => (report.definition ? [option({ kind: 'saved', reportId: report.id }, report, report.definition, 'Saved reports')] : [])),
        ];
    }, [standard.data, saved.data]);
    return {
        options,
        loading: standard.isLoading || saved.isLoading,
        failed: (standard.isError && !standard.data) || (saved.isError && !saved.data),
        retry: () => {
            if (standard.isError) void standard.refetch();
            if (saved.isError) void saved.refetch();
        },
    };
}

/** How a report is best shown when nothing was picked: its chart, else its rows, else its number. */
export const defaultView = ({ chart, kind }: Pick<ReportOption, 'chart' | 'kind'>): WidgetView => (chart ? 'chart' : kind === 'table' ? 'list' : 'number');

/** What a report is, in two words: `Leads · Summary`. */
export const reportKindText = ({ module, kind }: Pick<ReportOption, 'module' | 'kind'>) => `${reportModuleLabel(module)} · ${kind === 'summary' ? 'Summary' : 'Table'}`;

/** The report part of a widget that shows it. */
export const reportOf = ({ name, module, kind, chart }: ReportOption): WidgetReport => ({ name, module, kind, chart });

/** An id no other widget of a dashboard has. */
const newWidgetId = () => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** A widget as it is before anything about it was changed. */
export const newWidget = (what: Pick<WidgetDto, 'source' | 'view' | 'size' | 'report' | 'builtin'>): WidgetDto => ({ id: newWidgetId(), title: null, followsPeriod: true, periodField: null, locked: false, ...what });
