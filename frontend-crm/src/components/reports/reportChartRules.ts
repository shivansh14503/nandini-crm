import type { MeasureFn, ReportChart, ReportDefinition, SummaryDefinition } from '@/types/report.types';
import { REPORT_CHARTS } from '@/types/report.types';
import { pathsShown } from './reportPaths';

/**
 * What a report's chart draws (RPT-07, Jira CRM-400). Pure, and the same rules as the server's
 * backend-crm/src/modules/reports/report.chart.ts, which draws the chart in PDFs and scheduled emails.
 */

const chartLabel = (chart: ReportChart) => REPORT_CHARTS.find((c) => c.value === chart)?.label ?? chart;

/**
 * The summary a report's chart plots: a summary report itself; a table report's records counted (or `chartMeasure`
 * totalled) per value of `chartBy`, under the same conditions. Null when a table report has nothing to plot: no
 * `chartBy`, and not a Number (which needs none).
 */
export function chartSummary(definition: ReportDefinition): SummaryDefinition | null {
    if (definition.kind === 'summary') return definition;
    if (!definition.chartBy && definition.chart !== 'number') return null;
    return {
        kind: 'summary',
        groups: definition.chartBy ? [definition.chartBy] : [],
        measures: definition.chartMeasure ? [definition.chartMeasure] : [],
        conditions: definition.conditions,
        childTotals: definition.childTotals,
        // The chart counts the rows the table lists: one per related record its columns show.
        rowPaths: [...pathsShown(definition)],
        view: 'chart',
        chart: definition.chart,
    };
}

/** What a report shows: the summary its chart plots (null = no chart) and whether its table is there. */
export function reportParts(definition: ReportDefinition): { chart: SummaryDefinition | null; table: boolean } {
    const chart = definition.view === 'table' ? null : chartSummary(definition);
    return { chart, table: definition.view !== 'chart' || !chart };
}

/**
 * A definition as it is run: without how it is shown, so switching the view or the chart type asks the server
 * nothing new.
 */
export function dataDefinition<D extends ReportDefinition>(definition: D): D {
    if (definition.kind === 'table') return { ...definition, view: 'table', chart: 'bar', chartBy: null, chartMeasure: null };
    return { ...definition, view: 'both', chart: 'bar' };
}

/** What a chart type needs of the data: how many groupings there are and what is plotted (null = the number of records). */
export interface ChartShape {
    groups: number;
    fn: MeasureFn | null;
}

export const chartShape = (summary: Pick<SummaryDefinition, 'groups' | 'measures'> | null): ChartShape => ({ groups: summary?.groups.length ?? 0, fn: summary?.measures[0]?.fn ?? null });

/** Why a chart type can't draw this data (shown under the greyed-out type); null when it can. */
export function chartProblem(chart: ReportChart, shape: ChartShape): string | null {
    const label = chartLabel(chart);
    const adds = shape.fn === null || shape.fn === 'sum';
    if (chart === 'number') return null;
    if (chart === 'stacked' && shape.groups < 2) return `${label} needs two groupings.`;
    if (shape.groups < 1) return `${label} needs a grouping.`;
    // Shares of a whole and stacked parts only mean something for values that add up.
    if ((chart === 'stacked' || chart === 'pie' || chart === 'donut' || chart === 'funnel') && !adds) return `${label} needs a count or a sum.`;
    return null;
}

/** The type that is drawn: the chosen one when the data fits it, else bars, or the one figure when nothing is grouped. */
export const chartDrawn = (chart: ReportChart, shape: ChartShape): ReportChart => (chartProblem(chart, shape) === null ? chart : shape.groups > 0 ? 'bar' : 'number');

/** Most parts a stacked column or a pie names; the smaller ones are added up as Other. */
export const MAX_CHART_SERIES = 6;
export const OTHER_SERIES_KEY = '__other';

export interface StackCell {
    first: string;
    second: string;
    label: string;
    value: number;
}

export interface StackedSeries {
    /** The second grouping's values, in the order the rows name them; the last is Other when there were too many. */
    series: { key: string; label: string }[];
    /** Per first-level value (in `firsts` order), its part of each series. */
    values: number[][];
}

/**
 * A stacked column's parts: each first-level value split by the second grouping. With more than MAX_CHART_SERIES
 * second-level values, the largest keep their own colour and the rest add up as Other.
 */
export function stackedSeries(cells: readonly StackCell[], firsts: readonly string[]): StackedSeries {
    const totals = new Map<string, { label: string; total: number; order: number }>();
    for (const cell of cells) {
        const seen = totals.get(cell.second);
        if (seen) seen.total += Math.max(0, cell.value);
        else totals.set(cell.second, { label: cell.label, total: Math.max(0, cell.value), order: totals.size });
    }
    const all = [...totals.entries()];
    const kept = all.length > MAX_CHART_SERIES ? [...all].sort((a, b) => b[1].total - a[1].total || a[1].order - b[1].order).slice(0, MAX_CHART_SERIES - 1) : all;
    const named = kept.sort((a, b) => a[1].order - b[1].order).map(([key, s]) => ({ key, label: s.label }));
    const rest = all.length - named.length;
    const series = rest > 0 ? [...named, { key: OTHER_SERIES_KEY, label: `Other (${rest})` }] : named;
    const column = new Map(series.map((s, i) => [s.key, i]));
    const row = new Map(firsts.map((key, i) => [key, i]));
    const values = firsts.map(() => series.map(() => 0));
    for (const cell of cells) {
        const r = row.get(cell.first);
        const c = column.get(cell.second) ?? column.get(OTHER_SERIES_KEY);
        if (r !== undefined && c !== undefined) values[r][c] += Math.max(0, cell.value);
    }
    return { series, values };
}
