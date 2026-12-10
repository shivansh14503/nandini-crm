import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, createBlock, createSection, diffDocuments, documentSchema, paletteRef, renderDocument, rich, withPaletteColors, type PdfDocument } from './index.js';

const BRAND = { id: 'brand1', name: 'Brand blue', color: '#123456' };

function docWithPalette(): PdfDocument {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.theme.palette = [{ ...BRAND }, { id: 'soft', name: 'Soft', color: '#eef2ff' }];
    const title = createBlock('title', QUOTATION_FACTORY);
    title.props.content = rich(['Quotation']);
    title.style = { color: paletteRef('brand1'), background: paletteRef('soft'), border: { width: 1, style: 'solid', color: paletteRef('brand1'), radius: 0, sides: { top: true, right: true, bottom: true, left: true } } };
    const divider = createBlock('divider', QUOTATION_FACTORY);
    divider.props.color = paletteRef('brand1');
    doc.body = [createSection([100], [[title, divider]])];
    return doc;
}

const body = (doc: PdfDocument) => renderDocument(doc, {}, { mode: 'pdf', assetSrc: () => null }).body;

describe('brand palette (CRM-415)', () => {
    it('prints a palette colour wherever it is named, and follows a change to the palette', () => {
        const doc = docWithPalette();
        assert.ok(documentSchema.safeParse(JSON.parse(JSON.stringify(doc))).success);
        const html = body(doc);
        assert.ok(html.includes('color:#123456;') && html.includes('background:#eef2ff;') && html.includes('border:1px solid #123456;'));
        assert.ok(!html.includes('palette:'));
        doc.theme.palette![0].color = '#abcdef';
        assert.ok(body(doc).includes('color:#abcdef;'));
    });

    it('treats a colour that is no longer in the palette as no colour', () => {
        const doc = docWithPalette();
        doc.theme.palette = [];
        const html = body(doc);
        assert.ok(!html.includes('palette:') && !html.includes('undefined'));
        assert.ok(html.includes('border:1px solid #cbd5e1;'));
    });

    it('writes palette colours out as hex for content that leaves the template, keeping the ones asked for', () => {
        const doc = docWithPalette();
        const baked = withPaletteColors(doc.body, doc.theme.palette);
        assert.ok(!JSON.stringify(baked).includes('palette:'));
        assert.equal(baked[0].columns[0].blocks[0].style.color, '#123456');
        assert.ok(JSON.stringify(doc.body).includes('palette:brand1'), 'the original is left alone');
        const kept = withPaletteColors(doc.body, doc.theme.palette, (id) => id === 'soft');
        assert.equal(kept[0].columns[0].blocks[0].style.background, 'palette:soft');
        assert.equal(kept[0].columns[0].blocks[0].style.color, '#123456');
    });

    it('refuses a malformed palette', () => {
        const parse = (palette: unknown) => documentSchema.safeParse({ ...JSON.parse(JSON.stringify(blankDocument(QUOTATION_FACTORY))), theme: { ...blankDocument(QUOTATION_FACTORY).theme, palette } }).success;
        assert.ok(parse([BRAND]));
        assert.ok(!parse([BRAND, { ...BRAND, name: 'Twice' }]));
        assert.ok(!parse([{ ...BRAND, name: ' ' }]));
        assert.ok(!parse([{ ...BRAND, color: 'accent' }]));
        assert.ok(!parse(Array.from({ length: 13 }, (_, i) => ({ ...BRAND, id: `c${i}` }))));
    });

    it('names palette changes in a version compare', () => {
        const doc = docWithPalette();
        const next = JSON.parse(JSON.stringify(doc)) as PdfDocument;
        next.theme.palette = [{ ...BRAND, name: 'Navy', color: '#000080' }, { id: 'new1', name: 'Gold', color: '#d4af37' }];
        assert.deepEqual(
            diffDocuments(doc, next).map((c) => `${c.kind} ${c.label}${c.detail ? ` (${c.detail})` : ''}`),
            ['changed Brand colour “Brand blue” (renamed “Navy”, #123456 → #000080)', 'added Brand colour “Gold” (#d4af37)', 'removed Brand colour “Soft”'],
        );
    });
});
