import type { PageMargins } from './schema.js';

/**
 * Chromium prints the header / footer inside the top / bottom page margin and starts the body at that margin, so a
 * header taller than the margin would be painted over the top of the body (CRM-333). The builder canvas stacks the
 * bands instead, so the PDF renderer measures each band and grows its margin to fit, and the canvas warns when that
 * happens. Shared here so both use the same numbers.
 */

/** Chromium's header/footer frame pads its content 0.4cm from the page edge, plus about a millimetre more. */
export const CHROMIUM_BAND_INSET_MM = 5.4;
/** Breathing room kept between a grown header / footer and the body. */
export const BAND_GAP_MM = 2;

/** The margin a header / footer whose content (offset padding included) is `contentMm` tall needs; 0 when empty. */
export function bandMarginMm(contentMm: number): number {
    return contentMm > 0 ? Math.ceil((contentMm + CHROMIUM_BAND_INSET_MM + BAND_GAP_MM) * 10) / 10 : 0;
}

/** The margins to print with: top / bottom grow to hold a header / footer taller than the template's margin. */
export function fitMarginsToBands<M extends Pick<PageMargins, 'top' | 'bottom'>>(margins: M, bands: { headerMm?: number; footerMm?: number }): M {
    return { ...margins, top: Math.max(margins.top, bandMarginMm(bands.headerMm ?? 0)), bottom: Math.max(margins.bottom, bandMarginMm(bands.footerMm ?? 0)) };
}

/**
 * Page 1's top margin when the header prints on the first page only (CRM-348): the header then opens the body, so
 * page 1 starts where a repeating header would print (its offset plus Chromium's inset) and later pages keep the
 * template's top margin, reserving nothing for the header.
 */
export function firstPageTopMm(margins: Pick<PageMargins, 'header'>): number {
    return Math.round((margins.header + CHROMIUM_BAND_INSET_MM) * 10) / 10;
}
