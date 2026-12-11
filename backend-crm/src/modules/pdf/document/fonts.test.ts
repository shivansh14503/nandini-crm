import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildPdfRenderInput, getChosenFontFaceCss } from '../document.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { blankDocument, chosenFonts, createBlock, createSection, documentSchema, fontStack, PDF_FONT_KEYS, renderDocument, type PdfDocument } from './index.js';

const docWith = (fonts: PdfDocument['theme']['fonts'], bands: { header?: boolean; footer?: boolean } = {}): PdfDocument => {
    const doc = blankDocument(QUOTATION_FACTORY);
    doc.theme.fonts = fonts;
    const titled = () => createSection([100], [[createBlock('title', QUOTATION_FACTORY)]]);
    doc.body = [titled()];
    doc.header = bands.header ? [titled()] : [];
    doc.footer = bands.footer ? [titled()] : [];
    return doc;
};

const print = (doc: PdfDocument) => buildPdfRenderInput(doc, {}, () => null, 'Test');

describe('template fonts (CRM-414)', () => {
    it('keeps a document without fonts exactly as before: no font-family of its own, nothing extra embedded', () => {
        const doc = docWith(undefined, { header: true, footer: true });
        assert.equal(getChosenFontFaceCss(doc.theme), '');
        assert.ok(!renderDocument(doc, {}, { mode: 'pdf', assetSrc: () => null }).body.includes('font-family'));
        const out = print(doc);
        assert.ok(!out.headerHtml?.includes('@font-face'));
        assert.ok(!out.footerHtml?.includes('@font-face'));
        assert.deepEqual(print(docWith({ body: 'notoSans', heading: 'notoSans' }, { header: true })), print(docWith(undefined, { header: true })));
    });

    it('sets the body font on every band and the heading font on titles only when it differs', () => {
        const rendered = renderDocument(docWith({ body: 'inter', heading: 'merriweather' }, { header: true, footer: true }), {}, { mode: 'pdf', assetSrc: () => null });
        for (const band of [rendered.body, rendered.header, rendered.footer]) {
            assert.ok(band?.startsWith(`<div style="font-family:${fontStack('inter')};`));
            assert.ok(band?.includes(`font-family:${fontStack('merriweather')};`));
        }
        const same = renderDocument(docWith({ body: 'inter', heading: 'inter' }), {}, { mode: 'pdf', assetSrc: () => null }).body;
        assert.equal(same.split('font-family:').length - 1, 1);
        const headingOnly = renderDocument(docWith({ heading: 'poppins' }), {}, { mode: 'pdf', assetSrc: () => null }).body;
        assert.ok(!headingOnly.startsWith('<div style="font-family'));
        assert.ok(headingOnly.includes(`font-family:${fontStack('poppins')};`));
    });

    it('embeds each chosen font once: in the page, and in the first band that prints', () => {
        const fonts = { body: 'inter', heading: 'merriweather' } as const;
        assert.deepEqual(chosenFonts({ fonts }), ['inter', 'merriweather']);
        assert.deepEqual(chosenFonts({ fonts: { body: 'roboto', heading: 'roboto' } }), ['roboto']);
        const css = getChosenFontFaceCss({ fonts });
        assert.ok(css.includes(`font-family:'Inter PDF'`) && css.includes(`font-family:'Merriweather PDF'`));

        const both = print(docWith(fonts, { header: true, footer: true }));
        assert.ok(both.html.includes(css));
        assert.ok(both.headerHtml?.startsWith(`<style>${css}</style>`));
        assert.ok(!both.footerHtml?.includes('@font-face'));
        const footerOnly = print(docWith(fonts, { footer: true }));
        assert.equal(footerOnly.headerHtml, undefined);
        assert.ok(footerOnly.footerHtml?.startsWith(`<style>${css}</style>`));
    });

    it('ships regular, bold and italic files for every font in the set', () => {
        for (const key of PDF_FONT_KEYS) {
            if (key === 'notoSans') continue;
            const css = getChosenFontFaceCss({ fonts: { body: key } });
            assert.equal(css.split('@font-face').length - 1, 5, key);
        }
    });

    it('refuses a font outside the set', () => {
        const doc = JSON.parse(JSON.stringify(docWith({ body: 'inter' }))) as { theme: { fonts: { body: string } } };
        assert.ok(documentSchema.safeParse(doc).success);
        doc.theme.fonts.body = 'comicSans';
        assert.ok(!documentSchema.safeParse(doc).success);
    });
});
