import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chartSvg, MAX_PDF_BARS, orientationFor, reportPdfHtml, type ReportPdfInput } from './report.pdf.js';

const input = (over: Partial<ReportPdfInput> = {}): ReportPdfInput => ({
    title: 'Leads <b>by</b> source',
    subtitle: ['Leads · summary report'],
    columns: [
        { header: 'Lead Source', numeric: false },
        { header: 'Records', numeric: true },
    ],
    rows: [{ cells: ['<script>x</script>', '3'] }, { cells: ['Total', '3'], kind: 'total' }],
    logoDataUri: '',
    ...over,
});

describe('report PDF (CRM-336)', () => {
    it('escapes every value and right-aligns numbers', () => {
        const html = reportPdfHtml(input());
        assert.ok(!html.includes('<script>x'));
        assert.ok(html.includes('&lt;script&gt;x&lt;/script&gt;'));
        assert.ok(html.includes('Leads &lt;b&gt;by&lt;/b&gt; source'));
        assert.ok(html.includes('<td class="num">3</td>'));
        assert.ok(html.includes('<tr class="total">'));
    });

    it('turns sideways past six columns', () => {
        assert.equal(orientationFor(6), 'portrait');
        assert.equal(orientationFor(7), 'landscape');
        const html = reportPdfHtml(input({ columns: Array.from({ length: 8 }, (_, i) => ({ header: `C${i}`, numeric: false })), rows: [] }));
        assert.ok(html.includes('@page{size:A4 landscape}'));
    });

    it('says so when nothing matches', () => {
        assert.ok(reportPdfHtml(input({ rows: [] })).includes('No records match this report.'));
    });

    it('takes only an image data URI as the logo', () => {
        assert.ok(reportPdfHtml(input({ logoDataUri: 'data:image/png;base64,AAAA' })).includes('<img src="data:image/png;base64,AAAA"'));
        assert.ok(!reportPdfHtml(input({ logoDataUri: 'https://evil.example/x.png' })).includes('<img'));
    });

    it('draws at most MAX_PDF_BARS bars, none for negative values, and says the rest are in the table', () => {
        const bars = Array.from({ length: MAX_PDF_BARS + 5 }, (_, i) => ({ label: `G${i}`, value: i === 0 ? -5 : i, display: String(i) }));
        const svg = chartSvg({ title: 'Records by Group', bars });
        assert.equal((svg.match(/<rect /g) ?? []).length, MAX_PDF_BARS - 1);
        assert.ok(svg.includes(`first ${MAX_PDF_BARS} of ${MAX_PDF_BARS + 5} groups`));
        assert.equal(chartSvg({ title: 'x', bars: [] }), '');
    });
});
