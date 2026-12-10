import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { orientationFor, reportPdfHtml, type ReportPdfInput, type ReportPdfSection } from './report.pdf.js';

const section = (over: Partial<ReportPdfSection> = {}): ReportPdfSection => ({
    columns: [
        { header: 'Lead Source', numeric: false },
        { header: 'Records', numeric: true },
    ],
    rows: [{ cells: ['<script>x</script>', '3'] }, { cells: ['Total', '3'], kind: 'total' }],
    ...over,
});
const input = (over: Partial<ReportPdfInput> = {}, sectionOver: Partial<ReportPdfSection> = {}): ReportPdfInput => ({
    title: 'Leads <b>by</b> source',
    subtitle: ['Leads · summary report'],
    sections: [section(sectionOver)],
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
        const html = reportPdfHtml(input({ sections: [section(), section({ columns: Array.from({ length: 8 }, (_, i) => ({ header: `C${i}`, numeric: false })), rows: [] })] }));
        assert.ok(html.includes('@page{size:A4 landscape}'));
    });

    it('says so when nothing matches', () => {
        assert.ok(reportPdfHtml(input({}, { rows: [] })).includes('No records match this report.'));
    });

    it('gives each dashboard widget a heading, and a number widget its figure', () => {
        const html = reportPdfHtml(input({ sections: [section({ heading: 'Open <leads>', stat: { label: 'Records', value: '1,204' }, columns: [], rows: [] })] }));
        assert.ok(html.includes('<h2>Open &lt;leads&gt;</h2>'));
        assert.ok(html.includes('<div class="stat-value">1,204</div>'));
        assert.ok(!html.includes('<table>'));
    });

    it('takes only an image data URI as the logo', () => {
        assert.ok(reportPdfHtml(input({ logoDataUri: 'data:image/png;base64,AAAA' })).includes('<img src="data:image/png;base64,AAAA"'));
        assert.ok(!reportPdfHtml(input({ logoDataUri: 'https://evil.example/x.png' })).includes('<img'));
    });

    it('puts the chart above the table', () => {
        const html = reportPdfHtml(input({}, { chart: { type: 'bar', title: 'Records by <Source>', points: [{ label: 'Web', value: 3, display: '3' }] } }));
        assert.ok(html.includes('<figcaption>Records by &lt;Source&gt;</figcaption>'));
        assert.ok(html.indexOf('<figure') < html.indexOf('<table>'));
    });
});
