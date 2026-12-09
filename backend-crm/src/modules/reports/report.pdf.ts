import { FONT_STACK, getFontFaceCss, wrapHeaderFooter } from '../pdf/document.js';
import { getPdfRenderer } from '../pdf/renderer/puppeteerRenderer.js';
import type { Orientation, PdfMargins } from '../pdf/pdf.types.js';

/**
 * A report as a PDF (Jira CRM-336; a dashboard for RPT-04 scheduled reports): the company logo, the title and what it
 * covers, then one section per report: a summary's chart as horizontal bars, then the table (a summary's subtotal and
 * Total lines in bold), or a dashboard number widget's figure. A4,
 * landscape once there are more than six columns; page numbers in the footer. The HTML is built here from plain
 * text (every value escaped), so no template or user HTML reaches the renderer.
 */

/** Most rows a table report's PDF holds (a file export holds up to the role's limit; a PDF is for reading). */
export const MAX_PDF_ROWS = 2000;
/** Most bars the chart draws (the frontend chart's MAX_BARS); the table holds every row. */
export const MAX_PDF_BARS = 25;
/** More columns than this turn the page sideways. */
export const PORTRAIT_MAX_COLUMNS = 6;

export interface ReportPdfColumn {
    header: string;
    /** Right-aligned (numbers, amounts, counts). */
    numeric: boolean;
}

export interface ReportPdfRow {
    cells: string[];
    /** Summary lines: a first-level subtotal or the grand Total. */
    kind?: 'subtotal' | 'total';
}

export interface ReportPdfChart {
    /** "Records by Lead Source". */
    title: string;
    bars: { label: string; value: number; display: string }[];
}

/** One report in the document: a dashboard (RPT-04) holds one per widget, a report export just one. */
export interface ReportPdfSection {
    /** A dashboard widget's title; none for a single report (the document's title names it). */
    heading?: string | null;
    /** A warning above the table (the PDF row cap, a cut summary, a widget the reader can't open). */
    note?: string | null;
    /** A dashboard number widget: one big figure instead of a table. */
    stat?: { label: string; value: string } | null;
    chart?: ReportPdfChart | null;
    columns: ReportPdfColumn[];
    rows: ReportPdfRow[];
}

export interface ReportPdfInput {
    title: string;
    /** Lines under the title: the module and kind, who made it and when. */
    subtitle: string[];
    sections: ReportPdfSection[];
    /** The company logo as a data: URI, '' for none. */
    logoDataUri: string;
}

const escapeHtml = (value: string): string => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

export const orientationFor = (columns: number): Orientation => (columns > PORTRAIT_MAX_COLUMNS ? 'landscape' : 'portrait');

/** The chart as inline SVG: one bar per group, longest = the largest value; negative values draw no bar. */
export function chartSvg(chart: ReportPdfChart): string {
    const bars = chart.bars.slice(0, MAX_PDF_BARS);
    if (bars.length === 0) return '';
    const width = 700;
    const labelWidth = 190;
    const valueWidth = 110;
    const rowHeight = 20;
    const plot = width - labelWidth - valueWidth;
    const max = Math.max(...bars.map((b) => b.value), 0);
    const height = bars.length * rowHeight + 4;
    const rows = bars
        .map((bar, i) => {
            const y = i * rowHeight + 2;
            const length = max > 0 && bar.value > 0 ? Math.max(2, (bar.value / max) * plot) : 0;
            return [
                `<text x="${labelWidth - 8}" y="${y + 13}" text-anchor="end" class="axis">${escapeHtml(clip(bar.label || '(blank)', 30))}</text>`,
                length ? `<rect x="${labelWidth}" y="${y + 3}" width="${length.toFixed(1)}" height="${rowHeight - 6}" rx="3" class="bar"/>` : '',
                `<text x="${(labelWidth + length + 6).toFixed(1)}" y="${y + 13}" class="value">${escapeHtml(bar.display)}</text>`,
            ].join('');
        })
        .join('');
    const more = chart.bars.length > bars.length ? `<p class="muted small">The chart shows the first ${bars.length} of ${chart.bars.length} groups; the table has them all.</p>` : '';
    return (
        `<figure class="chart avoid-break"><figcaption>${escapeHtml(chart.title)}</figcaption>` +
        `<svg viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="${escapeHtml(chart.title)}">${rows}</svg>${more}</figure>`
    );
}

const CSS = `
@page{size:A4}
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:${FONT_STACK};font-size:9pt;line-height:1.4;color:#1f2937;overflow-wrap:anywhere;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.head{display:flex;align-items:center;gap:14px;margin-bottom:12px;padding-bottom:10px;border-bottom:2px solid #e2e8f0}
.head img{max-height:44px;max-width:160px;object-fit:contain}
h1{margin:0;font-size:15pt;line-height:1.25;color:#0f172a}
.sub{margin:2px 0 0;color:#64748b;font-size:8.5pt}
.note{margin:0 0 10px;padding:6px 10px;border-radius:6px;background:#fff7ed;border:1px solid #fed7aa;color:#9a3412;font-size:8.5pt}
.chart{margin:0 0 14px}
.chart figcaption{font-weight:700;font-size:9.5pt;color:#0f172a;margin-bottom:6px}
.chart .axis{font-size:9px;fill:#475569}
.chart .value{font-size:9px;fill:#0f172a}
.chart .bar{fill:#2563eb}
.muted{color:#64748b}.small{font-size:8pt;margin:4px 0 0}
table{border-collapse:collapse;width:100%}
thead{display:table-header-group}
tr{page-break-inside:avoid;break-inside:avoid}
th{background:#f1f5f9;color:#334155;font-weight:700;text-align:left;padding:5px 6px;border-bottom:1px solid #cbd5e1;font-size:8.5pt}
td{padding:4px 6px;border-bottom:1px solid #e2e8f0;vertical-align:top}
tbody tr:nth-child(even) td{background:#f8fafc}
.num{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}
tr.subtotal td{font-weight:700;background:#f1f5f9}
tr.total td{font-weight:700;border-top:2px solid #94a3b8;background:#e2e8f0}
.empty{padding:16px;text-align:center;color:#64748b}
section+section{margin-top:18px}
h2{margin:0 0 8px;font-size:11.5pt;color:#0f172a;page-break-after:avoid;break-after:avoid}
.stat{display:inline-block;padding:10px 16px;border:1px solid #e2e8f0;border-radius:8px;background:#f8fafc}
.stat-value{font-size:20pt;font-weight:700;color:#0f172a;line-height:1.2}
.avoid-break{page-break-inside:avoid;break-inside:avoid}
`;

function tableHtml(section: ReportPdfSection): string {
    if (section.columns.length === 0) return '';
    const head = section.columns.map((c) => `<th${c.numeric ? ' class="num"' : ''}>${escapeHtml(c.header)}</th>`).join('');
    const body = section.rows.length
        ? section.rows
              .map(
                  (row) =>
                      `<tr${row.kind ? ` class="${row.kind}"` : ''}>${row.cells.map((cell, i) => `<td${section.columns[i]?.numeric ? ' class="num"' : ''}>${escapeHtml(cell)}</td>`).join('')}</tr>`,
              )
              .join('')
        : `<tr><td class="empty" colspan="${section.columns.length}">No records match this report.</td></tr>`;
    return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

function sectionHtml(section: ReportPdfSection): string {
    return [
        '<section>',
        section.heading ? `<h2>${escapeHtml(section.heading)}</h2>` : '',
        section.note ? `<p class="note">${escapeHtml(section.note)}</p>` : '',
        section.stat ? `<div class="stat avoid-break"><div class="stat-value">${escapeHtml(section.stat.value)}</div><div class="muted">${escapeHtml(section.stat.label)}</div></div>` : '',
        section.chart ? chartSvg(section.chart) : '',
        tableHtml(section),
        '</section>',
    ].join('');
}

/** The widest section decides the page's direction. */
export const orientationOf = (input: Pick<ReportPdfInput, 'sections'>): Orientation => orientationFor(Math.max(0, ...input.sections.map((s) => s.columns.length)));

/** The whole document. Pure. */
export function reportPdfHtml(input: ReportPdfInput): string {
    return [
        '<!DOCTYPE html><html lang="en"><head><meta charset="utf-8">',
        `<title>${escapeHtml(input.title)}</title>`,
        `<style>${getFontFaceCss()}</style>`,
        `<style>${CSS}@page{size:A4 ${orientationOf(input)}}</style>`,
        '</head><body>',
        '<div class="head">',
        input.logoDataUri.startsWith('data:image/') ? `<img src="${escapeHtml(input.logoDataUri)}" alt="">` : '',
        `<div><h1>${escapeHtml(input.title)}</h1>${input.subtitle.map((line) => `<p class="sub">${escapeHtml(line)}</p>`).join('')}</div>`,
        '</div>',
        input.sections.map(sectionHtml).join(''),
        '</body></html>',
    ].join('');
}

const MARGINS: PdfMargins = { top: 12, right: 10, bottom: 16, left: 10, header: 0, footer: 6 };

/** Renders the report PDF. Throws like any PDF render when the browser can't start. */
export async function renderReportPdf(input: ReportPdfInput): Promise<Buffer> {
    const footer = `<div style="display:flex;justify-content:space-between;gap:12px"><span>${escapeHtml(clip(input.title, 90))}</span><span>Page <span class="pageNumber"></span> of <span class="totalPages"></span></span></div>`;
    return getPdfRenderer().renderPdf({
        html: reportPdfHtml(input),
        footerHtml: wrapHeaderFooter(footer, 'footer', { offsetMm: MARGINS.footer, leftMm: MARGINS.left, rightMm: MARGINS.right }),
        pageSize: 'A4',
        orientation: orientationOf(input),
        margins: MARGINS,
        meta: { templateId: 'report' },
    });
}
