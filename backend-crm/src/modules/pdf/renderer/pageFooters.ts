import { PDFDocument } from 'pdf-lib';
import type { PdfRenderInput } from './PdfRenderer.js';

/**
 * Footers of their own on the first and last page (CRM-426). Chromium prints one footer template on every page, so
 * the document is printed once more with each other footer it needs, and that print's first or last page takes the
 * place of the page in the main print. The prints share the body and the margins, so their pages break alike.
 */

type Spot = keyof NonNullable<PdfRenderInput['footerPages']>;

/** The pages (0-based) that need another footer than the main print's, and that footer's template. */
export function footerSwaps(pageCount: number, input: Pick<PdfRenderInput, 'footerHtml' | 'footerPages'>): { index: number; footerHtml: string }[] {
    const pages = input.footerPages;
    if (!pages || pageCount === 0) return [];
    const main = input.footerHtml ?? '';
    const spots: [Spot, number][] = pageCount === 1 ? [['only', 0]] : [['first', 0], ['last', pageCount - 1]];
    return spots.filter(([spot]) => pages[spot] !== main).map(([spot, index]) => ({ index, footerHtml: pages[spot] }));
}

export const pdfPageCount = async (pdf: Uint8Array): Promise<number> => (await PDFDocument.load(pdf)).getPageCount();

/** The main print with each listed page taken from its own print; null when a print broke its pages differently. */
export async function swapPages(main: Uint8Array, swaps: { index: number; pdf: Uint8Array }[]): Promise<Buffer | null> {
    const doc = await PDFDocument.load(main);
    for (const swap of swaps) {
        const other = await PDFDocument.load(swap.pdf);
        if (other.getPageCount() !== doc.getPageCount()) return null;
        const [page] = await doc.copyPages(other, [swap.index]);
        doc.removePage(swap.index);
        doc.insertPage(swap.index, page);
    }
    return Buffer.from(await doc.save({ useObjectStreams: false }));
}
