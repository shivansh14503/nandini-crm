import type { PdfInfo } from './document/index.js';
import { drawLetterhead, type LetterheadImage } from './letterhead.js';

/** What the PDF names as its creator and producer. */
export const PDF_CREATOR = 'Nandini CRM';

/**
 * Chromium's PDF, finished in one pass: the letterhead behind the content (CRM-423) and the document properties a PDF
 * viewer shows (CRM-434: title, also in the window title bar, author, subject, creator and producer). Chromium's creation date is kept.
 * pdf-lib is loaded by the first PDF, not with the API (CRM-769).
 */
export async function finishPdf(pdf: Buffer, { letterhead, info }: { letterhead: LetterheadImage | null; info: PdfInfo }): Promise<Buffer> {
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.load(pdf, { updateMetadata: false });
    if (letterhead) await drawLetterhead(doc, letterhead);
    if (info.title) doc.setTitle(info.title, { showInWindowTitleBar: true });
    if (info.author) doc.setAuthor(info.author);
    if (info.subject) doc.setSubject(info.subject);
    doc.setCreator(PDF_CREATOR);
    doc.setProducer(PDF_CREATOR);
    return Buffer.from(await doc.save({ useObjectStreams: false }));
}
