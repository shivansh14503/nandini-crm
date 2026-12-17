import { useMemo } from 'react';
import { chartSummary } from '@/components/reports/reportChart';
import { useReports, useStandardReports } from '@/hooks/queries/useReports';
import { sourceKey, type ReportWidgetSource, type WidgetDto, type WidgetView } from '@/types/dashboard.types';
import type { ReportChart, ReportDefinition, ReportKind, ReportModule } from '@/types/report.types';

/**
 * The reports a widget can show (RPT-01): the standard reports and the saved reports the user can open, as the widget
 * library lists them and the Change widget dialog offers them.
 */

export interface ReportOption {
    key: string;
    source: ReportWidgetSource;
    name: string;
    module: ReportModule;
    kind: ReportKind;
    chart: ReportChart | null;
    /** The report has something to chart: a summary, or a table report with "Chart by". */
    chartable: boolean;
    group: 'Standard reports' | 'Saved reports';
}

export function useReportOptions(): { options: ReportOption[]; loading: boolean } {
    const saved = useReports();
    const standard = useStandardReports();
    const options = useMemo<ReportOption[]>(() => {
        const option = (source: ReportWidgetSource, report: { name: string; module: ReportModule; definition: ReportDefinition }, group: ReportOption['group']): ReportOption => {
            const chart = chartSummary(report.definition);
            return { key: sourceKey(source), source, name: report.name, module: report.module, kind: report.definition.kind, chart: chart?.chart ?? null, chartable: chart !== null, group };
        };
        return [
            ...(standard.data ?? []).map((r) => option({ kind: 'standard', reportId: r.id }, r, 'Standard reports')),
            ...(saved.data ?? []).flatMap((r) => (r.definition ? [option({ kind: 'saved', reportId: r.id }, { ...r, definition: r.definition }, 'Saved reports')] : [])),
        ];
    }, [saved.data, standard.data]);
    return { options, loading: saved.isLoading || standard.isLoading };
}

/** How a report is best shown when nothing was picked: its chart, else its rows, else its number. */
export const defaultView = (option: Pick<ReportOption, 'chartable' | 'kind'>): WidgetView => (option.chartable ? 'chart' : option.kind === 'table' ? 'list' : 'number');

export const newWidgetId = () => `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** The report part of a widget showing `option`. */
export const reportOf = (option: ReportOption): NonNullable<WidgetDto['report']> => ({ name: option.name, module: option.module, kind: option.kind, chart: option.chart });
