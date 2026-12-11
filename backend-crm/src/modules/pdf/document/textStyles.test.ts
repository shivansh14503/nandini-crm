import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { getChosenFontFaceCss } from '../document.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, createBlock, createSection, defaultTextStyle, diffDocuments, documentSchema, fontStack, renderDocument, rich, textStyleOf, type Block, type PdfDocument } from './index.js';

function docOf(blocks: Block[]): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.body = [createSection([100], [blocks])];
    return doc;
}

const title = (level: 1 | 2 | 3 = 1) => {
    const block = createBlock('title', QUOTATION_FACTORY);
    block.props.level = level;
    block.props.content = rich(['Quotation']);
    return block;
};

const body = (doc: PdfDocument, ctx: Record<string, unknown> = {}) => renderDocument(doc, ctx, { mode: 'pdf', assetSrc: () => null }).body;

describe('named text styles (CRM-416)', () => {
    it('has a default for every style, and the template’s own version wins', () => {
        assert.deepEqual(defaultTextStyle('h2', 10), { fontSize: 15, fontWeight: 'bold', lineHeight: 1.2 });
        assert.deepEqual(defaultTextStyle('small', 9.5), { fontSize: 8 });
        const theme = { ...blankDocument(QUOTATION_FACTORY).theme, textStyles: { h1: { fontSize: 28 } } };
        assert.deepEqual(textStyleOf(theme, 'h1'), { fontSize: 28 });
        assert.deepEqual(textStyleOf(theme, 'label'), { fontWeight: 'bold', color: '#64748b' });
    });

    it('restyles every title of a level when its heading style changes, and leaves the others as they were', () => {
        const doc = docOf([title(1), title(2)]);
        const plain = body(doc);
        assert.ok(plain.includes('font-size:20pt;font-weight:700;line-height:1.2'));
        doc.theme.textStyles = { h1: { font: 'merriweather', fontSize: 26, fontWeight: 'normal', color: 'accent', letterSpacing: 1, textTransform: 'uppercase' } };
        const html = body(doc);
        assert.ok(html.includes(`<div style="font-family:${fontStack('merriweather')};font-size:26pt;font-weight:400;color:${doc.theme.accentColor};line-height:1.2;letter-spacing:1px;text-transform:uppercase;">`));
        assert.ok(html.includes('font-size:15pt;font-weight:700;line-height:1.2'), 'Heading 2 untouched');
        assert.ok(getChosenFontFaceCss(doc.theme).includes(`'Merriweather PDF'`), 'a text style font is embedded');
    });

    it('lets a block keep what it set itself over its text style', () => {
        const own = title(1);
        own.style = { ...own.style, fontSize: 30, color: '#111111' };
        const doc = docOf([own]);
        doc.theme.textStyles = { h1: { fontSize: 26, color: '#ff0000', fontStyle: 'italic' } };
        const html = body(doc);
        assert.ok(html.includes('font-size:30pt;') && html.includes('color:#111111;'));
        assert.ok(!html.includes('font-size:26pt') && !html.includes('#ff0000'));
        assert.ok(html.includes('font-style:italic;'));
    });

    it('applies a style a block names, default or restyled', () => {
        const text = createBlock('text', QUOTATION_FACTORY);
        text.props.content = rich(['Fine print']);
        text.style = { ...text.style, textStyle: 'small' };
        const doc = docOf([text]);
        assert.ok(body(doc).includes(`font-size:${defaultTextStyle('small', doc.theme.fontSize).fontSize}pt;`));
        doc.theme.textStyles = { small: { fontSize: 6, fontStyle: 'italic' } };
        assert.ok(body(doc).includes('font-size:6pt;font-style:italic;'));
        const asLabel = title(1);
        asLabel.style = { ...asLabel.style, textStyle: 'label' };
        const labelled = body(docOf([asLabel]));
        assert.ok(labelled.includes('<div style="font-weight:700;color:#64748b;">'), 'a title in a non-heading style drops the heading size');
    });

    it('restyles labels and table headings once their styles are changed', () => {
        const field = createBlock('field', QUOTATION_FACTORY);
        field.props = { ...field.props, path: 'quote.number', label: 'Quote No.', showLabel: true };
        const items = createBlock('lineItems', QUOTATION_FACTORY);
        const doc = docOf([field, items]);
        const ctx = { quote: { number: 'QT-1' } };
        assert.ok(body(doc, ctx).includes('<span style="color:#64748b;font-weight:'));
        doc.theme.textStyles = { label: { color: '#aa0000', textTransform: 'uppercase' }, tableHeading: { fontSize: 7, letterSpacing: 0.5 } };
        const html = body(doc, ctx);
        assert.ok(html.includes('<span style="color:#aa0000;text-transform:uppercase;'));
        assert.ok(html.includes('font-weight:700;font-size:7pt;letter-spacing:0.5px;white-space:nowrap;'));
    });

    it('validates text styles and names their changes in a version compare', () => {
        const doc = docOf([title(1)]);
        const next = JSON.parse(JSON.stringify(doc)) as PdfDocument;
        next.theme.textStyles = { h1: { fontSize: 26 } };
        assert.ok(documentSchema.safeParse(JSON.parse(JSON.stringify(next))).success);
        assert.deepEqual(diffDocuments(doc, next).map((c) => `${c.kind} ${c.label}${c.detail ? ` (${c.detail})` : ''}`), ['changed Text style “Heading 1”']);
        assert.deepEqual(diffDocuments(next, doc).map((c) => `${c.kind} ${c.label}${c.detail ? ` (${c.detail})` : ''}`), ['changed Text style “Heading 1” (back to its default)']);
        const bad = JSON.parse(JSON.stringify(next)) as { theme: { textStyles: Record<string, unknown> } };
        bad.theme.textStyles = { h1: { fontSize: 400 } };
        assert.ok(!documentSchema.safeParse(bad).success);
        bad.theme.textStyles = { h9: { fontSize: 12 } };
        const parsed = documentSchema.safeParse(bad);
        assert.ok(!parsed.success || !('h9' in ((parsed.data.theme.textStyles ?? {}) as object)));
    });
});
