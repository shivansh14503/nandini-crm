import type { Orientation, PageSize, PdfMargins, RenderMeta } from '../pdf.types.js';

/** Everything a renderer needs; HTML is already compiled, sanitized and wrapped (see document.ts). */
export interface PdfRenderInput {
    html: string;
    /** Chromium header/footer templates (already wrapped by wrapHeaderFooter), or undefined for none. */
    headerHtml?: string;
    footerHtml?: string;
    /**
     * Footer templates of the first page, the last page and a one-page PDF's only page, when some footer sections
     * print on some pages only (CRM-426); `footerHtml` is then the footer of the pages in between.
     */
    footerPages?: { first: string; last: string; only: string };
    pageSize: PageSize;
    orientation: Orientation;
    margins: PdfMargins;
    /** Print Chromium's document outline: bookmarked Title blocks are headings (CRM-434). */
    outline?: boolean;
    /** Logged with timings. Document contents are never logged. */
    meta?: RenderMeta;
}

/**
 * HTML → PDF backend. The Puppeteer implementation lives in puppeteerRenderer.ts; a Gotenberg (or any other)
 * implementation only has to satisfy this interface and be returned from `getPdfRenderer()`.
 */
export interface PdfRenderer {
    renderPdf(input: PdfRenderInput): Promise<Buffer>;
    /**
     * Admin › System Health › Diagnostics (SYS-03): starts the browser when it isn't running yet and says which one runs.
     * Throws like a render when it can't start (the error names the cause).
     */
    check(): Promise<{ browser: string }>;
    shutdown(): Promise<void>;
}
