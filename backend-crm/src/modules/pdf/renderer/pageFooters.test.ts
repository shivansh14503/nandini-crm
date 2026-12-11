import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { blankDocument, createBlock, createSection, printsOnPage, renderDocument, validateDocumentRefs, type RegistryRefs } from '../document/index.js';
import { QUOTATION_FACTORY } from '../systemTemplates/types.js';
import { footerSwaps, swapPages } from './pageFooters.js';

const textSection = (text: string, pages?: 'first' | 'last' | 'notFirst' | 'notLast') => {
    const block = createBlock('text', QUOTATION_FACTORY);
    block.props.content = { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text }] }] };
    return { ...createSection([100], [[block]]), ...(pages && { pages }) };
};

async function pdfOf(labels: string[], size: [number, number] = [595, 842]): Promise<Uint8Array> {
    const doc = await PDFDocument.create();
    for (const label of labels) doc.addPage(size).drawText(label);
    return doc.save();
}

describe('First / last page footers (CRM-426)', () => {
    it('knows which pages a section prints on, a one-page PDF being first and last', () => {
        const table = (['first', 'last', 'notFirst', 'notLast', undefined] as const).map((pages) => (['first', 'middle', 'last', 'only'] as const).filter((spot) => printsOnPage(pages, spot)).join());
        assert.deepEqual(table, ['first,only', 'last,only', 'middle,last', 'first,middle', 'first,middle,last,only']);
    });

    it('prints the footer of each kind of page only when a section picks pages', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.footer = [textSection('every')];
        const pdf = { mode: 'pdf' as const, assetSrc: () => null };
        assert.equal(renderDocument(doc, {}, pdf).footerPages, undefined);
        doc.footer = [textSection('every'), textSection('opening', 'first'), textSection('closing', 'last'), textSection('more follows', 'notLast')];
        const out = renderDocument(doc, {}, pdf);
        const words = (html: string) => [...html.matchAll(/>([a-z ]+)</g)].map((m) => m[1]);
        assert.deepEqual(words(out.footer), ['every', 'more follows']);
        assert.deepEqual(words(out.footerPages!.first), ['every', 'opening', 'more follows']);
        assert.deepEqual(words(out.footerPages!.last), ['every', 'closing']);
        assert.deepEqual(words(out.footerPages!.only), ['every', 'opening', 'closing']);
        assert.equal(renderDocument(doc, {}, { ...pdf, mode: 'editor' }).footerPages, undefined);
    });

    it('refuses pages on header and body sections', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        doc.body = [{ ...doc.body[0], pages: 'first' }];
        const refs = { fieldTypes: new Map(), lineItemColumnKeys: new Set(), lists: new Map() } as RegistryRefs;
        assert.ok(validateDocumentRefs(doc, refs).some((issue) => issue.message === 'Only footer sections can print on some pages only.'));
    });

    it('swaps in the first and last pages that have their own footer', async () => {
        const footers = { footerHtml: 'mid', footerPages: { first: 'one', last: 'end', only: 'mid' } };
        assert.deepEqual(footerSwaps(3, footers), [{ index: 0, footerHtml: 'one' }, { index: 2, footerHtml: 'end' }]);
        assert.deepEqual(footerSwaps(1, footers), []);
        assert.deepEqual(footerSwaps(3, { footerHtml: 'mid' }), []);

        const main = await pdfOf(['m1', 'm2', 'm3'], [500, 800]);
        const swapped = await swapPages(main, [
            { index: 0, pdf: await pdfOf(['f1', 'f2', 'f3'], [501, 800]) },
            { index: 2, pdf: await pdfOf(['l1', 'l2', 'l3'], [502, 800]) },
        ]);
        const widths = (await PDFDocument.load(swapped!)).getPages().map((page) => page.getWidth());
        assert.deepEqual(widths, [501, 500, 502]);
        assert.equal(await swapPages(main, [{ index: 0, pdf: await pdfOf(['x']) }]), null);
    });
});
