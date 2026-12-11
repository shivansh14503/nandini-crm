import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, type PDFArray, type PDFDict } from 'pdf-lib';
import sharp from 'sharp';
import { blankDocument } from './document/index.js';
import { finishPdf } from './finishPdf.js';
import { letterheadOf } from './letterhead.js';
import { QUOTATION_FACTORY } from './systemTemplates/types.js';

async function twoPages(): Promise<Buffer> {
    const doc = await PDFDocument.create();
    for (const text of ['one', 'two']) doc.addPage([595, 842]).drawText(text);
    return Buffer.from(await doc.save());
}

const image = async (format: 'png' | 'webp') => `data:image/${format};base64,${(await sharp({ create: { width: 4, height: 6, channels: 3, background: '#0f766e' } }).toFormat(format).toBuffer()).toString('base64')}`;

/** The XObjects a page draws, and the page's first content stream as text. */
async function pageInfo(pdf: Buffer) {
    const doc = await PDFDocument.load(pdf);
    return doc.getPages().map((page) => {
        const xObjects = page.node.Resources()?.lookupMaybe(PDFName.of('XObject'), Object as never) as PDFDict | undefined;
        const contents = page.node.Contents() as PDFArray | undefined;
        const first = contents && 'size' in contents ? doc.context.lookup(contents.get(0)) : contents;
        const bytes = first ? Buffer.from((first as unknown as { getContents(): Uint8Array }).getContents()) : Buffer.alloc(0);
        const text = (bytes[0] === 0x78 ? inflateSync(bytes) : bytes).toString('latin1');
        return { xObjects: xObjects?.keys().map(String) ?? [], firstStream: text };
    });
}

describe('PDF letterhead', () => {
    it('draws the image behind each page, stretched to the page', async () => {
        const pages = await pageInfo(await finishPdf(await twoPages(), { letterhead: { dataUri: await image('png'), pages: 'all' }, info: {} }));
        assert.equal(pages.length, 2);
        for (const page of pages) {
            assert.equal(page.xObjects.length, 1);
            assert.match(page.firstStream, new RegExp(`^q\\n595 0 0 842 0 0 cm\\n${page.xObjects[0]} Do\\nQ`));
        }
    });

    it('draws only the first page when asked, and turns WebP into PNG', async () => {
        const pages = await pageInfo(await finishPdf(await twoPages(), { letterhead: { dataUri: await image('webp'), pages: 'first' }, info: {} }));
        assert.equal(pages[0].xObjects.length, 1);
        assert.deepEqual(pages[1].xObjects, []);
    });

    it('is left out when the template has none or its image is gone', () => {
        const doc = blankDocument(QUOTATION_FACTORY);
        assert.equal(letterheadOf(doc, () => 'data:image/png;base64,AA=='), null);
        doc.theme.letterhead = { assetKey: 'lh', pages: 'first' };
        assert.equal(letterheadOf(doc, () => null), null);
        assert.deepEqual(letterheadOf(doc, () => 'data:image/png;base64,AA=='), { dataUri: 'data:image/png;base64,AA==', pages: 'first' });
    });
});
