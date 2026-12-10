import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chartDrawn, chartProblem, chartSummary, CHART_LABELS, OTHER_SERIES_KEY, reportParts, stackedSeries } from './report.chart.js';
import { REPORT_CHARTS, reportDefinitionSchema } from './report.definition.js';

const parse = (input: Record<string, unknown>) => reportDefinitionSchema.parse(input);

describe('report views and chart types (RPT-07)', () => {
    it('opens a new summary as chart and table, a new table report as its table', () => {
        const summary = parse({ kind: 'summary', groups: [{ fieldKey: 'leadSource' }], view: 'both', chart: 'funnel' });
        assert.deepEqual([summary.view, summary.chart], ['both', 'funnel']);
        const table = parse({ kind: 'table', columns: ['leadName'] });
        assert.deepEqual(table.kind === 'table' && [table.view, table.chart, table.chartBy, table.chartMeasure], ['table', 'bar', null, null]);
        assert.throws(() => parse({ kind: 'table', columns: ['leadName'], chart: 'none' }));
        assert.throws(() => parse({ kind: 'summary', view: 'chart', chart: 'radar' }));
    });

    it('opens a summary saved before chart views looking as it did', () => {
        const saved = (chart: string, groups: unknown[] = [{ fieldKey: 'leadSource' }]) => {
            const d = parse({ kind: 'summary', groups, chart });
            return [d.view, d.chart];
        };
        assert.deepEqual(saved('none'), ['table', 'bar']);
        assert.deepEqual(saved('bar'), ['both', 'bar']);
        // Bar stood upright for a date grouping, and Pie was a ring.
        assert.deepEqual(saved('bar', [{ fieldKey: 'createdAt', bucket: 'month' }]), ['both', 'column']);
        assert.deepEqual(saved('pie'), ['both', 'donut']);
        assert.deepEqual(saved('line'), ['both', 'line']);
        // Saved since: kept as chosen.
        const now = parse({ kind: 'summary', groups: [{ fieldKey: 'createdAt', bucket: 'month' }], view: 'chart', chart: 'bar' });
        assert.deepEqual([now.view, now.chart], ['chart', 'bar']);
        assert.deepEqual(parse({ kind: 'summary', view: 'both', chart: 'pie' }).chart, 'pie');
    });

    it('plots a summary itself, and a table report by its Chart by', () => {
        const summary = parse({ kind: 'summary', groups: [{ fieldKey: 'leadSource' }], view: 'table', chart: 'pie' });
        assert.equal(chartSummary(summary), summary);
        assert.deepEqual(reportParts(summary), { chart: null, table: true });
        assert.deepEqual(reportParts({ ...summary, view: 'chart' }), { chart: { ...summary, view: 'chart' }, table: false });

        const conditions = { match: 'all' as const, conditions: [{ field: 'status', op: 'in' as const, values: ['New'] }] };
        const table = parse({ kind: 'table', columns: ['leadName'], conditions, view: 'both', chart: 'column', chartBy: { fieldKey: 'createdAt', bucket: 'week' }, chartMeasure: { fn: 'sum', fieldKey: 'budget' } });
        assert.deepEqual(chartSummary(table), {
            kind: 'summary',
            groups: [{ fieldKey: 'createdAt', bucket: 'week' }],
            measures: [{ fn: 'sum', fieldKey: 'budget' }],
            conditions,
            childTotals: [],
            rowPaths: [],
            view: 'chart',
            chart: 'column',
        });
        assert.equal(reportParts(table).table, true);

        // Nothing to plot: the table shows even when the report opens as its chart. A Number needs no Chart by.
        const bare = parse({ kind: 'table', columns: ['leadName'], view: 'chart' });
        assert.deepEqual(reportParts(bare), { chart: null, table: true });
        const number = parse({ kind: 'table', columns: ['leadName'], view: 'chart', chart: 'number' });
        assert.deepEqual(chartSummary(number)?.groups, []);
        assert.equal(reportParts(number).table, false);
    });

    it('says why a chart type does not fit, and draws bars (or the figure) instead', () => {
        assert.deepEqual(Object.keys(CHART_LABELS), [...REPORT_CHARTS]);
        const one = { groups: 1, fn: null };
        for (const chart of REPORT_CHARTS) assert.equal(chartProblem(chart, one), chart === 'stacked' ? 'Stacked column needs two groupings.' : null, chart);
        for (const chart of REPORT_CHARTS) assert.equal(chartProblem(chart, { groups: 2, fn: 'sum' }), null, chart);
        assert.equal(chartProblem('pie', { groups: 1, fn: 'avg' }), 'Pie needs a count or a sum.');
        assert.equal(chartProblem('funnel', { groups: 1, fn: 'max' }), 'Funnel needs a count or a sum.');
        assert.equal(chartProblem('stacked', { groups: 2, fn: 'min' }), 'Stacked column needs a count or a sum.');
        assert.equal(chartProblem('line', { groups: 1, fn: 'avg' }), null);
        assert.equal(chartProblem('bar', { groups: 0, fn: null }), 'Bar needs a grouping.');
        assert.equal(chartProblem('number', { groups: 0, fn: 'avg' }), null);

        assert.equal(chartDrawn('donut', one), 'donut');
        assert.equal(chartDrawn('stacked', one), 'bar');
        assert.equal(chartDrawn('pie', { groups: 1, fn: 'avg' }), 'bar');
        assert.equal(chartDrawn('line', { groups: 0, fn: null }), 'number');
    });

    it('splits stacked columns by the second grouping, the smallest parts as Other', () => {
        const cell = (first: string, second: string, value: number) => ({ first, second, label: second.toUpperCase(), value });
        const small = stackedSeries([cell('a', 'x', 1), cell('a', 'y', 2), cell('b', 'y', 5), cell('gone', 'x', 9)], ['a', 'b']);
        assert.deepEqual(small.series, [
            { key: 'x', label: 'X' },
            { key: 'y', label: 'Y' },
        ]);
        assert.deepEqual(small.values, [
            [1, 2],
            [0, 5],
        ]);

        // Eight second-level values: the five largest keep their place in the rows' order, three add up as Other.
        const many = stackedSeries(
            ['p', 'q', 'r', 's', 't', 'u', 'v', 'w'].map((second, i) => cell('a', second, i === 0 ? 100 : i)),
            ['a'],
        );
        assert.deepEqual(
            many.series.map((s) => s.key),
            ['p', 't', 'u', 'v', 'w', OTHER_SERIES_KEY],
        );
        assert.equal(many.series.at(-1)?.label, 'Other (3)');
        assert.deepEqual(many.values, [[100, 4, 5, 6, 7, 1 + 2 + 3]]);
        // A negative part draws nothing.
        assert.deepEqual(stackedSeries([cell('a', 'x', -4)], ['a']).values, [[0]]);
    });
});
