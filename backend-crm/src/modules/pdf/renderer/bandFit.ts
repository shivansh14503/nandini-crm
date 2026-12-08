import type { Orientation, PageSize } from '../pdf.types.js';

/**
 * Measuring the header / footer before printing (see document/bandFit.ts for why and how margins grow). The bands
 * span the full page width and are laid out without page CSS or web fonts, as in Chromium's header/footer frame.
 */

const PX_PER_MM = 96 / 25.4;

const PAGE_WIDTH_MM: Record<PageSize, { portrait: number; landscape: number }> = {
    A4: { portrait: 210, landscape: 297 },
    Letter: { portrait: 215.9, landscape: 279.4 },
    Legal: { portrait: 215.9, landscape: 355.6 },
};

export const pxToMm = (px: number): number => px / PX_PER_MM;

/** Page width in CSS pixels: the viewport the bands are measured at. */
export function pageWidthPx(pageSize: PageSize, orientation: Orientation): number {
    return Math.ceil(PAGE_WIDTH_MM[pageSize][orientation] * PX_PER_MM);
}

/** Measuring page holding the wrapped header / footer templates, each in its own box. */
export function bandMeasureHtml(headerHtml?: string, footerHtml?: string): string {
    return (
        '<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="margin:0">' +
        `<div id="pdf-band-header">${headerHtml ?? ''}</div><div id="pdf-band-footer">${footerHtml ?? ''}</div></body></html>`
    );
}
