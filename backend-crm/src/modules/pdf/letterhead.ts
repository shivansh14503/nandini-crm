import type { PDFDocument } from 'pdf-lib';
import type { PdfDocument } from './document/index.js';

/**
 * The letterhead (CRM-423): an uploaded image printed edge to edge behind the content of every page, or of the first
 * page only. Chromium can't paint into the page margins from the body, and its header template paints over the content,
 * so the image goes in after printing: a content stream drawing it is put before each page's own, which keeps the text,
 * links and fonts of the page as Chromium made them.
 *
 * pdf-lib and sharp are loaded by the first PDF that needs them, not with the API (CRM-769).
 */

export interface LetterheadImage {
    /** `data:image/png;base64,…` (PNG, JPEG or WebP), as the asset store serves it. */
    dataUri: string;
    pages: 'all' | 'first';
}

/** The template's letterhead with its image, or null when it has none (or the image is gone). */
export function letterheadOf(document: PdfDocument, assetSrc: (key: string) => string | null): LetterheadImage | null {
    const letterhead = document.theme.letterhead;
    if (!letterhead) return null;
    const dataUri = assetSrc(letterhead.assetKey);
    return dataUri?.startsWith('data:image/') ? { dataUri, pages: letterhead.pages } : null;
}

/** The image's bytes in a form PDFs embed: PNG and JPEG as they are, anything else (WebP) as PNG. */
async function embeddable(dataUri: string): Promise<{ kind: 'png' | 'jpg'; bytes: Buffer }> {
    const match = /^data:image\/([\w.+-]+);base64,(.*)$/s.exec(dataUri);
    if (!match) throw new Error('The letterhead image is not a data URI.');
    const bytes = Buffer.from(match[2], 'base64');
    if (match[1] === 'png') return { kind: 'png', bytes };
    if (match[1] === 'jpeg' || match[1] === 'jpg') return { kind: 'jpg', bytes };
    const { default: sharp } = await import('sharp');
    return { kind: 'png', bytes: await sharp(bytes).png().toBuffer() };
}

/** Draws the letterhead behind the content, stretched to each page. */
export async function drawLetterhead(doc: PDFDocument, letterhead: LetterheadImage): Promise<void> {
    const { concatTransformationMatrix, drawObject, PDFArray, popGraphicsState, pushGraphicsState } = await import('pdf-lib');
    const { kind, bytes } = await embeddable(letterhead.dataUri);
    const image = kind === 'png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const pages = letterhead.pages === 'first' ? doc.getPages().slice(0, 1) : doc.getPages();
    for (const page of pages) {
        const { x, y, width, height } = page.getMediaBox();
        const name = page.node.newXObject('Letterhead', image.ref);
        const stream = doc.context.contentStream([pushGraphicsState(), concatTransformationMatrix(width, 0, 0, height, x, y), drawObject(name), popGraphicsState()]);
        page.node.normalize();
        const contents = page.node.normalizedEntries().Contents;
        if (contents instanceof PDFArray) contents.insert(0, doc.context.register(stream));
        else page.node.addContentStream(doc.context.register(stream));
    }
}
