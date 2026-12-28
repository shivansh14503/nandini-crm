import type { MeasureFn } from '../shared/listQuery/reportSql.js';
import type { ReportChart, ReportDefinition, SummaryDefinition } from './report.definition.js';
import { pathsShown } from './report.paths.js';

/**
 * What a report's chart draws (RPT-07, Jira CRM-400). Pure; the page has the same rules in its own reportChartRules.ts, and
 * report.chart.test.ts keeps the two lists of types alike.
 */

export const CHART_LABELS: Readonly<Record<ReportChart, string>> = {
    bar: 'Bar',
    column: 'Column',
    stacked: 'Stacked column',
    line: 'Line',
    area: 'Area',
    pie: 'Pie',
    donut: 'Donut',
    funnel: 'Funnel',
    number: 'Number',
};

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

/** What a report shows where it is opened or sent: the summary its chart plots (null = no chart) and whether its table is there. */
export function reportParts(definition: ReportDefinition): { chart: SummaryDefinition | null; table: boolean } {
    const chart = definition.view === 'table' ? null : chartSummary(definition);
    return { chart, table: definition.view !== 'chart' || !chart };
}

/** What a chart type needs of the data: how many groupings there are and what is plotted (null = the number of records). */
export interface ChartShape {
    groups: number;
    fn: MeasureFn | null;
}

/** Why a chart type can't draw this data (shown beside the greyed-out type); null when it can. */
export function chartProblem(chart: ReportChart, shape: ChartShape): string | null {
    const label = CHART_LABELS[chart];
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

/** One cell of a two-grouping summary: its first and second grouping values and what is plotted. */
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
