import { escapeHtml } from '../pdf/document/render.js';
import { MAX_CHART_SERIES } from './report.chart.js';
import type { ReportChart } from './report.definition.js';

/**
 * A report's chart in its PDF (RPT-07, Jira CRM-400): the chart type the report shows on the page, drawn as inline
 * SVG for print (light paper, the chart palette's light steps, every value written out since paper has no tooltip).
 * Built from plain text, every label escaped. Pure; unit tested in report.chartSvg.test.ts.
 */

export interface ReportPdfChartPoint {
    label: string;
    value: number;
    /** The value as the table writes it (money, grouping). */
    display: string;
}

export interface ReportPdfChart {
    /** The type that is drawn (report.chart.ts `chartDrawn`). */
    type: ReportChart;
    /** "Records by Lead Source". */
    title: string;
    /** One per first-level group; for a Number, the one figure. */
    points: ReportPdfChartPoint[];
    /** Stacked column: the second grouping's values (the last one is Other when `other`), and each point's part of each. */
    series?: { labels: string[]; values: number[][]; other: boolean } | null;
}

/** Most bars the chart draws (the page chart's MAX_BARS); the table holds every row. */
export const MAX_PDF_BARS = 25;
export const MAX_PDF_COLUMNS = 40;
export const MAX_PDF_LINE_POINTS = 120;

/** The page's chart tokens in light mode (color-scale.css `--crm-chart-series-1…6`, `--crm-chart-other`). */
const SERIES = ['#257DE0', '#F47230', '#00B894', '#F2A600', '#EE7FAC', '#008A17'];
const OTHER = '#A8B3C2';
const SINGLE = '#2563eb';

const WIDTH = 700;

export const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const n = (v: number) => v.toFixed(1);
const name = (label: string, max: number) => escapeHtml(clip(label || '(blank)', max));

/** Compact axis figure in Indian units, as the page's axes read: 950 / 12.5K / 3.4L / 1.2Cr. */
export function compactNumber(value: number): string {
    const abs = Math.abs(value);
    const sign = value < 0 ? '-' : '';
    const trim = (v: number) => (v >= 100 ? Math.round(v).toString() : v.toFixed(1).replace(/\.0$/, ''));
    if (abs >= 1e7) return `${sign}${trim(abs / 1e7)}Cr`;
    if (abs >= 1e5) return `${sign}${trim(abs / 1e5)}L`;
    if (abs >= 1e3) return `${sign}${trim(abs / 1e3)}K`;
    return `${sign}${Number.isInteger(abs) ? abs : abs.toFixed(abs < 10 ? 2 : 1).replace(/\.?0+$/, '')}`;
}

/** Up to five round axis ticks from 0 (or the lowest negative) to the highest value. */
export function niceTicks(min: number, max: number): number[] {
    const lo = Math.min(0, min);
    const hi = Math.max(0, max);
    if (hi === lo) return [0, 1];
    const raw = (hi - lo) / 4;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * power).find((s) => s >= raw) ?? raw;
    const ticks: number[] = [];
    for (let t = Math.floor(lo / step) * step; t <= hi + step * 1e-9; t += step) ticks.push(Math.round(t * 1e6) / 1e6);
    if (ticks[ticks.length - 1] < hi) ticks.push(ticks[ticks.length - 1] + step);
    return ticks;
}

interface Drawing {
    svg: string;
    height: number;
    /** HTML under the plot: a legend, a note that the chart was cut. */
    below?: string;
}

const cutNote = (shown: number, total: number) => (total > shown ? `<p class="muted small">The chart shows the first ${shown} of ${total} groups; the table has them all.</p>` : '');

/** Sideways bars: one per group, longest = the largest value; a negative value draws no bar. */
function bars(chart: ReportPdfChart): Drawing {
    const shown = chart.points.slice(0, MAX_PDF_BARS);
    const labelWidth = 190;
    const valueWidth = 110;
    const rowHeight = 20;
    const plot = WIDTH - labelWidth - valueWidth;
    const max = Math.max(...shown.map((b) => b.value), 0);
    const svg = shown
        .map((bar, i) => {
            const y = i * rowHeight + 2;
            const length = max > 0 && bar.value > 0 ? Math.max(2, (bar.value / max) * plot) : 0;
            return [
                `<text x="${labelWidth - 8}" y="${y + 13}" text-anchor="end" class="axis">${name(bar.label, 30)}</text>`,
                length ? `<rect x="${labelWidth}" y="${y + 3}" width="${n(length)}" height="${rowHeight - 6}" rx="3" fill="${SINGLE}"/>` : '',
                `<text x="${n(labelWidth + length + 6)}" y="${y + 13}" class="value">${escapeHtml(bar.display)}</text>`,
            ].join('');
        })
        .join('');
    return { svg, height: shown.length * rowHeight + 4, below: cutNote(shown.length, chart.points.length) };
}

/** The frame upright charts share: a scale on the left with its grid lines, and where each point stands. */
function frame(values: number[], count: number) {
    const left = 46;
    const right = 10;
    const top = 16;
    const height = 230;
    const bottom = 24;
    const ticks = niceTicks(Math.min(...values), Math.max(...values));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const plotW = WIDTH - left - right;
    const plotH = height - top - bottom;
    const y = (v: number) => top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
    const slot = plotW / Math.max(1, count);
    const grid = ticks
        .map(
            (t) =>
                `<line x1="${left}" x2="${WIDTH - right}" y1="${n(y(t))}" y2="${n(y(t))}" stroke="${t === 0 ? '#94a3b8' : '#e2e8f0'}" stroke-width="1"/>` +
                `<text x="${left - 6}" y="${n(y(t) + 3)}" text-anchor="end" class="axis">${compactNumber(t)}</text>`,
        )
        .join('');
    return { left, top, height, plotW, plotH, y, slot, grid, centre: (i: number) => left + slot * (i + 0.5) };
}

/** Group names under an upright chart: as many as fit, shortened. */
function axisLabels(points: ReportPdfChartPoint[], x: (i: number) => number, slot: number, height: number): string {
    const every = Math.max(1, Math.ceil(points.length / 10));
    const max = Math.max(6, Math.floor((slot * every) / 5.2));
    return points.map((p, i) => (i % every === 0 ? `<text x="${n(x(i))}" y="${height - 8}" text-anchor="middle" class="axis">${name(p.label, max)}</text>` : '')).join('');
}

const VALUE_LABELS_UP_TO = 14;

/** Upright columns from the zero line, each value above its column while there is room for them. */
function columns(chart: ReportPdfChart): Drawing {
    const shown = chart.points.slice(0, MAX_PDF_COLUMNS);
    const f = frame(
        shown.map((p) => p.value),
        shown.length,
    );
    const width = Math.min(34, Math.max(3, f.slot - 4));
    const marks = shown
        .map((p, i) => {
            const y0 = f.y(0);
            const y1 = f.y(p.value);
            const h = Math.abs(y1 - y0);
            const rect = h > 0 ? `<rect x="${n(f.centre(i) - width / 2)}" y="${n(Math.min(y0, y1))}" width="${n(width)}" height="${n(Math.max(1, h))}" rx="2" fill="${SINGLE}"/>` : '';
            const label = shown.length <= VALUE_LABELS_UP_TO ? `<text x="${n(f.centre(i))}" y="${n(Math.min(y0, y1) - 4)}" text-anchor="middle" class="value">${escapeHtml(p.display)}</text>` : '';
            return rect + label;
        })
        .join('');
    return { svg: f.grid + marks + axisLabels(shown, f.centre, f.slot, f.height), height: f.height, below: cutNote(shown.length, chart.points.length) };
}

const swatch = (color: string, label: string) => `<span class="key"><span class="swatch" style="background:${color}"></span>${escapeHtml(label)}</span>`;

const seriesColor = (i: number, series: NonNullable<ReportPdfChart['series']>) => (series.other && i === series.labels.length - 1 ? OTHER : SERIES[i % SERIES.length]);

/** Columns split by the second grouping, each part in its own colour with a legend; the column's total above it. */
function stacked(chart: ReportPdfChart): Drawing {
    const series = chart.series;
    if (!series || series.labels.length === 0) return columns(chart);
    const shown = chart.points.slice(0, MAX_PDF_COLUMNS);
    const totals = shown.map((_, i) => series.values[i]?.reduce((sum, v) => sum + Math.max(0, v), 0) ?? 0);
    const f = frame(totals, shown.length);
    const width = Math.min(34, Math.max(3, f.slot - 4));
    const marks = shown
        .map((p, i) => {
            let base = 0;
            const parts = (series.values[i] ?? [])
                .map((v, s) => {
                    if (v <= 0) return '';
                    const y1 = f.y(base + v);
                    // A hair of paper between the parts.
                    const h = Math.max(0.5, f.y(base) - y1 - 1);
                    base += v;
                    return `<rect x="${n(f.centre(i) - width / 2)}" y="${n(y1)}" width="${n(width)}" height="${n(h)}" fill="${seriesColor(s, series)}"/>`;
                })
                .join('');
            const label = shown.length <= VALUE_LABELS_UP_TO ? `<text x="${n(f.centre(i))}" y="${n(f.y(totals[i]) - 4)}" text-anchor="middle" class="value">${escapeHtml(p.display)}</text>` : '';
            return parts + label;
        })
        .join('');
    const legend = `<p class="legend">${series.labels.map((label, s) => swatch(seriesColor(s, series), label)).join('')}</p>`;
    return { svg: f.grid + marks + axisLabels(shown, f.centre, f.slot, f.height), height: f.height, below: legend + cutNote(shown.length, chart.points.length) };
}

/** A line through the points in the report's order; an Area fills down to the zero line. */
function line(chart: ReportPdfChart): Drawing {
    const shown = chart.points.slice(0, MAX_PDF_LINE_POINTS);
    const f = frame(
        shown.map((p) => p.value),
        shown.length,
    );
    const path = shown.map((p, i) => `${i ? 'L' : 'M'}${n(f.centre(i))},${n(f.y(p.value))}`).join(' ');
    const last = shown.length - 1;
    const wash =
        chart.type === 'area' && shown.length > 1 ? `<path d="${path} L${n(f.centre(last))},${n(f.y(0))} L${n(f.centre(0))},${n(f.y(0))} Z" fill="${SINGLE}" fill-opacity="0.18"/>` : '';
    const dots = shown.length <= 40 ? shown.map((p, i) => `<circle cx="${n(f.centre(i))}" cy="${n(f.y(p.value))}" r="2.6" fill="${SINGLE}"/>`).join('') : '';
    const labels =
        shown.length <= VALUE_LABELS_UP_TO
            ? shown.map((p, i) => `<text x="${n(f.centre(i))}" y="${n(f.y(p.value) - 7)}" text-anchor="middle" class="value">${escapeHtml(p.display)}</text>`).join('')
            : '';
    return {
        svg: `${f.grid}${wash}<path d="${path}" fill="none" stroke="${SINGLE}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>${dots}${labels}${axisLabels(shown, f.centre, f.slot, f.height)}`,
        height: f.height,
        below: cutNote(shown.length, chart.points.length),
    };
}

/** The largest parts of a whole, the rest added up as Other; parts that are zero or less are left out. */
function wholeParts(points: ReportPdfChartPoint[]): (ReportPdfChartPoint & { color: string })[] {
    const sorted = points.filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
    const parts = sorted.slice(0, MAX_CHART_SERIES).map((p, i) => ({ ...p, color: SERIES[i] }));
    const rest = sorted.slice(MAX_CHART_SERIES);
    // The parts' own figures are in the table; Other's is its share.
    if (rest.length) parts.push({ label: `Other (${rest.length})`, value: rest.reduce((sum, p) => sum + p.value, 0), display: '', color: OTHER });
    return parts;
}

/** A pie (or a ring) of the largest parts and Other, each named beside it with its value and share. */
function pie(chart: ReportPdfChart): Drawing {
    const parts = wholeParts(chart.points);
    const total = parts.reduce((sum, p) => sum + p.value, 0);
    if (!total) return bars(chart);
    const r = 84;
    const inner = chart.type === 'donut' ? 50 : 0;
    const c = 96;
    const at = (rad: number, radius: number) => `${(c + radius * Math.cos(rad)).toFixed(2)},${(c + radius * Math.sin(rad)).toFixed(2)}`;
    let turned = 0;
    const slices = parts
        .map((p) => {
            const a0 = -Math.PI / 2 + (turned / total) * Math.PI * 2;
            turned += p.value;
            const a1 = -Math.PI / 2 + (turned / total) * Math.PI * 2;
            if (parts.length === 1) {
                const ring = inner ? `<circle cx="${c}" cy="${c}" r="${inner}" fill="#ffffff"/>` : '';
                return `<circle cx="${c}" cy="${c}" r="${r}" fill="${p.color}"/>${ring}`;
            }
            const large = a1 - a0 > Math.PI ? 1 : 0;
            const d = inner
                ? `M${at(a0, r)} A${r},${r} 0 ${large},1 ${at(a1, r)} L${at(a1, inner)} A${inner},${inner} 0 ${large},0 ${at(a0, inner)} Z`
                : `M${c},${c} L${at(a0, r)} A${r},${r} 0 ${large},1 ${at(a1, r)} Z`;
            return `<path d="${d}" fill="${p.color}" stroke="#ffffff" stroke-width="1.5"/>`;
        })
        .join('');
    const rowHeight = 22;
    const legendTop = Math.max(8, c - (parts.length * rowHeight) / 2);
    const legend = parts
        .map((p, i) => {
            const y = legendTop + i * rowHeight;
            const share = `${((p.value / total) * 100).toFixed(p.value / total < 0.1 ? 1 : 0)}%`;
            return (
                `<rect x="230" y="${n(y)}" width="10" height="10" rx="2" fill="${p.color}"/>` +
                `<text x="248" y="${n(y + 9)}" class="value">${name(p.label, 42)}</text>` +
                `<text x="${WIDTH - 60}" y="${n(y + 9)}" text-anchor="end" class="value">${escapeHtml(p.display)}</text>` +
                `<text x="${WIDTH - 4}" y="${n(y + 9)}" text-anchor="end" class="axis">${share}</text>`
            );
        })
        .join('');
    return { svg: slices + legend, height: Math.max(c * 2, legendTop + parts.length * rowHeight + 4) };
}

/** A funnel: one centred band per group in the report's order, as wide as its value against the largest, with its share of the first. */
function funnel(chart: ReportPdfChart): Drawing {
    const shown = chart.points.slice(0, MAX_PDF_BARS);
    const max = Math.max(...shown.map((p) => p.value), 0);
    if (max <= 0) return bars(chart);
    const labelWidth = 190;
    const valueWidth = 150;
    const rowHeight = 26;
    const plot = WIDTH - labelWidth - valueWidth;
    const first = shown[0].value;
    const svg = shown
        .map((p, i) => {
            const y = i * rowHeight + 2;
            const width = p.value > 0 ? Math.max(2, (p.value / max) * plot) : 0;
            const share = first > 0 ? ` (${Math.round((p.value / first) * 100)}%)` : '';
            return [
                `<text x="${labelWidth - 8}" y="${y + 16}" text-anchor="end" class="axis">${name(p.label, 30)}</text>`,
                width ? `<rect x="${n(labelWidth + (plot - width) / 2)}" y="${y + 2}" width="${n(width)}" height="${rowHeight - 5}" rx="3" fill="${SINGLE}"/>` : '',
                `<text x="${labelWidth + plot + 8}" y="${y + 16}" class="value">${escapeHtml(p.display + share)}</text>`,
            ].join('');
        })
        .join('');
    return { svg, height: shown.length * rowHeight + 4, below: cutNote(shown.length, chart.points.length) };
}

const DRAW: Readonly<Record<Exclude<ReportChart, 'number'>, (chart: ReportPdfChart) => Drawing>> = {
    bar: bars,
    column: columns,
    stacked,
    line,
    area: line,
    pie,
    donut: pie,
    funnel,
};

/** The chart as a figure: its title, the drawing and what goes under it. '' when there is nothing to draw. */
export function chartSvg(chart: ReportPdfChart): string {
    if (chart.points.length === 0) return '';
    const caption = `<figcaption>${escapeHtml(chart.title)}</figcaption>`;
    if (chart.type === 'number') {
        return `<figure class="chart avoid-break"><div class="stat"><div class="stat-value">${escapeHtml(chart.points[0].display)}</div><div class="muted">${escapeHtml(chart.title)}</div></div></figure>`;
    }
    const drawing = DRAW[chart.type](chart);
    return (
        `<figure class="chart avoid-break">${caption}` +
        `<svg viewBox="0 0 ${WIDTH} ${n(drawing.height)}" width="100%" role="img" aria-label="${escapeHtml(chart.title)}">${drawing.svg}</svg>${drawing.below ?? ''}</figure>`
    );
}
