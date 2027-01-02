import type { PDFDict, PDFDocument, PDFRef } from 'pdf-lib';
import type { PdfRenderInput } from './PdfRenderer.js';

/**
 * Footers of their own on the first and last page (CRM-426). Chromium prints one footer template on every page, so
 * the document is printed once more with each other footer it needs, and that print's first or last page takes the
 * place of the page in the main print. The prints share the body and the margins, so their pages break alike.
 *
 * pdf-lib is loaded by the first PDF that needs it, not with the API (CRM-769).
 */

type PdfLib = typeof import('pdf-lib');

type Spot = keyof NonNullable<PdfRenderInput['footerPages']>;

/** The pages (0-based) that need another footer than the main print's, and that footer's template. */
export function footerSwaps(pageCount: number, input: Pick<PdfRenderInput, 'footerHtml' | 'footerPages'>): { index: number; footerHtml: string }[] {
    const pages = input.footerPages;
    if (!pages || pageCount === 0) return [];
    const main = input.footerHtml ?? '';
    const spots: [Spot, number][] = pageCount === 1 ? [['only', 0]] : [['first', 0], ['last', pageCount - 1]];
    return spots.filter(([spot]) => pages[spot] !== main).map(([spot, index]) => ({ index, footerHtml: pages[spot] }));
}

export const pdfPageCount = async (pdf: Uint8Array): Promise<number> => (await (await import('pdf-lib')).PDFDocument.load(pdf)).getPageCount();

/** The main print with each listed page taken from its own print; null when a print broke its pages differently. */
export async function swapPages(main: Uint8Array, swaps: { index: number; pdf: Uint8Array }[]): Promise<Buffer | null> {
    const lib = await import('pdf-lib');
    const doc = await lib.PDFDocument.load(main);
    for (const swap of swaps) {
        const other = await lib.PDFDocument.load(swap.pdf);
        if (other.getPageCount() !== doc.getPageCount()) return null;
        const [page] = await doc.copyPages(other, [swap.index]);
        const replaced = doc.getPage(swap.index).ref;
        doc.removePage(swap.index);
        doc.insertPage(swap.index, page);
        pointOutlineAt(lib, doc, replaced, page.ref);
    }
    return Buffer.from(await doc.save({ useObjectStreams: false }));
}

/** Bookmarks (CRM-434) that led to a replaced page lead to the page that took its place. */
function pointOutlineAt({ PDFArray, PDFDict, PDFName }: PdfLib, doc: PDFDocument, from: PDFRef, to: PDFRef): void {
    const retarget = (dest: unknown) => {
        if (dest instanceof PDFArray && dest.get(0) === from) dest.set(0, to);
    };
    const visit = (item: PDFDict | undefined) => {
        for (let node = item; node; node = node.lookupMaybe(PDFName.of('Next'), PDFDict)) {
            retarget(node.lookup(PDFName.of('Dest')));
            const action = node.lookupMaybe(PDFName.of('A'), PDFDict);
            if (action) retarget(action.lookup(PDFName.of('D')));
            visit(node.lookupMaybe(PDFName.of('First'), PDFDict));
        }
    };
    visit(doc.catalog.lookupMaybe(PDFName.of('Outlines'), PDFDict)?.lookupMaybe(PDFName.of('First'), PDFDict));
}
