import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { REPORT_CHARTS } from './report.definition.js';
import { chartSvg, compactNumber, MAX_PDF_BARS, MAX_PDF_COLUMNS, niceTicks, type ReportPdfChart } from './report.chartSvg.js';

const points = (n: number, value = (i: number) => i + 1) => Array.from({ length: n }, (_, i) => ({ label: `G${i}`, value: value(i), display: String(value(i)) }));
const count = (html: string, tag: string) => (html.match(new RegExp(`<${tag}[ >]`, 'g')) ?? []).length;

describe('report chart in the PDF (RPT-07)', () => {
    it('draws every chart type, and nothing without points', () => {
        for (const type of REPORT_CHARTS) {
            const chart: ReportPdfChart = {
                type,
                title: `A <${type}> chart`,
                points: points(4),
                series: type === 'stacked' ? { labels: ['Open', 'Closed'], values: [[1, 0], [1, 1], [2, 1], [3, 1]], other: false } : null,
            };
            const html = chartSvg(chart);
            assert.ok(html.startsWith('<figure'), type);
            assert.ok(html.includes(`A &lt;${type}&gt; chart`), type);
            assert.ok(!html.includes('NaN'), type);
            assert.equal(chartSvg({ ...chart, points: [] }), '', type);
        }
    });

    it('draws at most MAX_PDF_BARS bars, none for negative values, and says the rest are in the table', () => {
        const html = chartSvg({ type: 'bar', title: 'Records by Group', points: points(MAX_PDF_BARS + 5, (i) => (i === 0 ? -5 : i)) });
        assert.equal(count(html, 'rect'), MAX_PDF_BARS - 1);
        assert.ok(html.includes(`first ${MAX_PDF_BARS} of ${MAX_PDF_BARS + 5} groups`));
    });

    it('stands columns on the zero line and writes their values while they fit', () => {
        const few = chartSvg({ type: 'column', title: 't', points: points(3) });
        assert.equal(count(few, 'rect'), 3);
        assert.ok(few.includes('class="value">3</text>'));
        const many = chartSvg({ type: 'column', title: 't', points: points(MAX_PDF_COLUMNS + 2) });
        assert.equal(count(many, 'rect'), MAX_PDF_COLUMNS);
        assert.ok(!many.includes('class="value"'));
        assert.ok(many.includes(`first ${MAX_PDF_COLUMNS} of ${MAX_PDF_COLUMNS + 2} groups`));
    });

    it('splits a stacked column by its series, with a legend and Other in the neutral colour', () => {
        const html = chartSvg({
            type: 'stacked',
            title: 't',
            points: points(2),
            series: { labels: ['New', '<Won>', 'Other (3)'], values: [[1, 2, 0], [0, 3, 4]], other: true },
        });
        // Four parts above zero.
        assert.equal(count(html, 'rect'), 4);
        assert.ok(html.includes('&lt;Won&gt;'));
        assert.ok(html.includes('background:#A8B3C2'));
        assert.ok(html.includes('fill="#A8B3C2"'));
        // Without its series it still draws, as plain columns.
        assert.equal(count(chartSvg({ type: 'stacked', title: 't', points: points(2) }), 'rect'), 2);
    });

    it('fills an area and leaves a line open', () => {
        assert.ok(chartSvg({ type: 'area', title: 't', points: points(5) }).includes('fill-opacity'));
        assert.ok(!chartSvg({ type: 'line', title: 't', points: points(5) }).includes('fill-opacity'));
    });

    it('cuts a pie into its six largest parts and Other, with shares that add up', () => {
        const html = chartSvg({ type: 'pie', title: 't', points: points(9) });
        assert.equal(count(html, 'path'), 7);
        assert.ok(html.includes('Other (3)'));
        const shares = [...html.matchAll(/class="axis">([\d.]+)%</g)].map((m) => Number(m[1]));
        assert.equal(shares.length, 7);
        assert.ok(Math.abs(shares.reduce((a, b) => a + b, 0) - 100) < 1.5);
        // One part is a whole circle; a donut has a hole.
        assert.equal(count(chartSvg({ type: 'pie', title: 't', points: points(1) }), 'circle'), 1);
        assert.equal(count(chartSvg({ type: 'donut', title: 't', points: points(1) }), 'circle'), 2);
        // Nothing above zero: bars say so instead of an empty circle.
        assert.equal(count(chartSvg({ type: 'pie', title: 't', points: points(2, () => 0) }), 'path'), 0);
    });

    it('gives a funnel each step’s share of the first', () => {
        const html = chartSvg({ type: 'funnel', title: 't', points: [{ label: 'New', value: 200, display: '200' }, { label: 'Won', value: 50, display: '50' }] });
        assert.equal(count(html, 'rect'), 2);
        assert.ok(html.includes('200 (100%)'));
        assert.ok(html.includes('50 (25%)'));
    });

    it('shows a number as one figure', () => {
        const html = chartSvg({ type: 'number', title: 'Sum of Grand Total', points: [{ label: 'Sum of Grand Total', value: 1200, display: '₹1,200.00' }] });
        assert.ok(html.includes('<div class="stat-value">₹1,200.00</div>'));
        assert.ok(!html.includes('<svg'));
    });

    it('reads axis figures in Indian units on round ticks', () => {
        assert.deepEqual([950, 12_500, 340_000, 12_000_000, -1500].map(compactNumber), ['950', '12.5K', '3.4L', '1.2Cr', '-1.5K']);
        assert.deepEqual(niceTicks(0, 87), [0, 25, 50, 75, 100]);
        assert.deepEqual(niceTicks(-10, 30), [-10, 0, 10, 20, 30]);
        assert.deepEqual(niceTicks(0, 0), [0, 1]);
    });
});
