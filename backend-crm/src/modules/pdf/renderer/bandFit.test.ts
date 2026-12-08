import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { BAND_GAP_MM, CHROMIUM_BAND_INSET_MM, fitMarginsToBands } from '../document/bandFit.js';
import { bandMeasureHtml, pageWidthPx, pxToMm } from './bandFit.js';

const margins = { top: 12, right: 10, bottom: 18, left: 10, header: 0, footer: 5 };

describe('fitMarginsToBands', () => {
    it('keeps the margins when the header and footer fit', () => {
        assert.deepEqual(fitMarginsToBands(margins, { headerMm: 4, footerMm: 8 }), margins);
        assert.deepEqual(fitMarginsToBands(margins, {}), margins);
    });

    it('grows the top margin to hold a tall header (CRM-333)', () => {
        const fitted = fitMarginsToBands(margins, { headerMm: 30 });
        assert.equal(fitted.top, Math.ceil((30 + CHROMIUM_BAND_INSET_MM + BAND_GAP_MM) * 10) / 10);
        assert.equal(fitted.bottom, 18);
        assert.equal(fitted.left, 10);
    });

    it('grows the bottom margin to hold a tall footer', () => {
        const fitted = fitMarginsToBands(margins, { footerMm: 25 });
        assert.ok(fitted.bottom >= 25 + CHROMIUM_BAND_INSET_MM);
        assert.equal(fitted.top, 12);
    });
});

describe('band measuring helpers', () => {
    it('converts CSS pixels to millimetres', () => {
        assert.equal(Math.round(pxToMm(96) * 10) / 10, 25.4);
    });

    it('measures at the full page width, landscape included', () => {
        assert.equal(pageWidthPx('A4', 'portrait'), 794);
        assert.equal(pageWidthPx('A4', 'landscape'), 1123);
    });

    it('puts each band in its own measurable box', () => {
        const html = bandMeasureHtml('<b>H</b>', undefined);
        assert.match(html, /<div id="pdf-band-header"><b>H<\/b><\/div>/);
        assert.match(html, /<div id="pdf-band-footer"><\/div>/);
    });
});
