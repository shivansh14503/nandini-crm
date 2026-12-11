import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { logger } from '../../config/logger.js';
import { chosenFonts, DEFAULT_PDF_FONT, embeddedFamily, PDF_FONTS, renderDocument, type PdfDocument, type PdfFontKey, type RenderContext, type ShowRule, type Theme, walkBlocks } from './document/index.js';
import type { Orientation, PageSize } from './pdf.types.js';
import type { PdfRenderInput } from './renderer/PdfRenderer.js';

/**
 * Wraps rendered template HTML in a complete document: embedded fonts (latin + latin-ext, which carries the ₹ glyph)
 * and print CSS that keeps table rows together and repeats table headers. The document's own styles are inline
 * (document/render.ts). Chromium never fetches anything, so fonts are inlined.
 *
 * Noto Sans is always embedded; the fonts a template chose (document/fonts.ts) are added for that template. Font files
 * are read once from `src/modules/pdf/assets/fonts/` when present, else from the font's `@fontsource` package. When
 * neither is available the system font is used and a warning is logged.
 */

const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const LATIN_EXT = 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';

/** The cuts embedded of every font: regular, bold and italic. `file` follows the font's slug. */
const FONT_CUTS = [
    { file: 'latin-400-normal.woff2', weight: 400, style: 'normal', range: LATIN },
    { file: 'latin-ext-400-normal.woff2', weight: 400, style: 'normal', range: LATIN_EXT },
    { file: 'latin-700-normal.woff2', weight: 700, style: 'normal', range: LATIN },
    { file: 'latin-ext-700-normal.woff2', weight: 700, style: 'normal', range: LATIN_EXT },
    { file: 'latin-400-italic.woff2', weight: 400, style: 'italic', range: LATIN },
] as const;

const LOCAL_FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'assets', 'fonts');

function readFont(slug: string, file: string): Buffer | null {
    const local = path.join(LOCAL_FONT_DIR, file);
    if (existsSync(local)) return readFileSync(local);
    try {
        const require = createRequire(import.meta.url);
        return readFileSync(require.resolve(`@fontsource/${slug}/files/${file}`));
    } catch {
        return null;
    }
}

const fontFaceCss = new Map<PdfFontKey, string>();

/** One font's `@font-face` rules with base64 files (built once per font, ~150 KB). */
function fontFaceCssOf(key: PdfFontKey): string {
    const cached = fontFaceCss.get(key);
    if (cached !== undefined) return cached;
    const { slug, label } = PDF_FONTS[key];
    const rules: string[] = [];
    for (const cut of FONT_CUTS) {
        const data = readFont(slug, `${slug}-${cut.file}`);
        if (!data) continue;
        rules.push(
            `@font-face{font-family:'${embeddedFamily(key)}';font-style:${cut.style};font-weight:${cut.weight};font-display:block;` +
                `src:url(data:font/woff2;base64,${data.toString('base64')}) format('woff2');unicode-range:${cut.range};}`,
        );
    }
    if (rules.length === 0) logger.warn(`PDF font ${label} not found (assets/fonts or @fontsource/${slug}); falling back to a system font`);
    const css = rules.join('\n');
    fontFaceCss.set(key, css);
    return css;
}

/** `@font-face` rules of Noto Sans, the font every PDF carries. */
export function getFontFaceCss(): string {
    return fontFaceCssOf(DEFAULT_PDF_FONT);
}

/** `@font-face` rules of the fonts a template chose besides Noto Sans ('' when it chose none). */
export function getChosenFontFaceCss(theme: Pick<Theme, 'fonts' | 'textStyles'>): string {
    return chosenFonts(theme).map(fontFaceCssOf).filter(Boolean).join('\n');
}

export const FONT_STACK = `'Noto Sans PDF', 'Noto Sans', 'Segoe UI', Arial, sans-serif`;

const BASE_CSS = `
*,*::before,*::after{box-sizing:border-box}
html,body{margin:0;padding:0}
body{font-family:${FONT_STACK};font-size:10pt;line-height:1.4;color:#1f2937;overflow-wrap:break-word;-webkit-print-color-adjust:exact;print-color-adjust:exact}
img{max-width:100%}
table{border-collapse:collapse;width:100%;page-break-inside:auto}
tr{page-break-inside:avoid;break-inside:avoid}
thead{display:table-header-group}
tfoot{display:table-footer-group}
.page-break{page-break-before:always;break-before:page}
.avoid-break{page-break-inside:avoid;break-inside:avoid}
.text-right{text-align:right}.text-center{text-align:center}.text-left{text-align:left}
.muted{color:#64748b}
`;

export interface BuildDocumentInput {
    bodyHtml: string;
    theme: Theme;
    pageSize: PageSize;
    orientation: Orientation;
    title?: string;
    /** Page 1's top margin when the header prints on the first page only (RenderedDocument.firstPageTopMm). */
    firstPageTopMm?: number;
    /** `getChosenFontFaceCss` of the template's theme, when it prints in fonts other than Noto Sans. */
    chosenFontCss?: string;
}

const escapeHtmlText = (value: string): string =>
    value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Full HTML document for the body band. */
export function buildHtmlDocument(input: BuildDocumentInput): string {
    const firstPage = input.firstPageTopMm === undefined ? '' : `@page:first{margin-top:${input.firstPageTopMm}mm}`;
    const pageCss = `@page{size:${input.pageSize} ${input.orientation}}${firstPage}`;
    const textColor = /^#[0-9a-f]{3,6}$/i.test(input.theme.textColor) ? input.theme.textColor : '#1f2937';
    return [
        '<!DOCTYPE html>',
        '<html lang="en"><head><meta charset="utf-8">',
        `<title>${escapeHtmlText(input.title ?? 'Document')}</title>`,
        `<style>${getFontFaceCss()}</style>`,
        input.chosenFontCss ? `<style>${input.chosenFontCss}</style>` : '',
        `<style>${pageCss}${BASE_CSS}body{color:${textColor}}p{margin:0}</style>`,
        '</head><body>',
        input.bodyHtml,
        '</body></html>',
    ].join('');
}

/**
 * Chromium renders header/footer templates in a separate context: page CSS and web fonts aren't inherited
 * and the default font size is tiny, so each gets inline styles (the band itself carries the theme's size).
 * `offsetMm` (margins.header / margins.footer) pushes the content away from the page edge.
 * `<span class="pageNumber">` / `totalPages` keep working.
 *
 * `fontCss` embeds a template's chosen fonts. Header and footer share one frame document, so the band that carries it
 * serves both: pass it to the first band that prints.
 */
export function wrapHeaderFooter(html: string | null | undefined, kind: 'header' | 'footer', layout: { offsetMm: number; leftMm: number; rightMm: number }, fontCss = ''): string {
    if (!html || !html.trim()) return '<span></span>';
    const fonts = fontCss ? `<style>${fontCss}</style>` : '';
    const padding = kind === 'header' ? `padding-top:${layout.offsetMm}mm` : `padding-bottom:${layout.offsetMm}mm`;
    return (
        fonts +
        `<div style="box-sizing:border-box;width:100%;font-family:${FONT_STACK.replace(/'/g, '')};font-size:8pt;line-height:1.35;color:#475569;` +
        `-webkit-print-color-adjust:exact;print-color-adjust:exact;${padding};` +
        `padding-left:${layout.leftMm}mm;padding-right:${layout.rightMm}mm;">${html}</div>`
    );
}

/**
 * Template + record context → everything Chromium gets (body page, header / footer templates, page setup). Pure, so the
 * golden render tests (golden/golden.ts) hash exactly what the server prints.
 */
export function buildPdfRenderInput(document: PdfDocument, context: RenderContext, assetSrc: (key: string) => string | null, title: string, shows?: (rule: ShowRule) => boolean): Omit<PdfRenderInput, 'meta'> {
    const rendered = renderDocument(document, context, { mode: 'pdf', assetSrc, shows });
    const { margins } = document.page;
    const layout = (offsetMm: number) => ({ offsetMm, leftMm: margins.left, rightMm: margins.right });
    const chosenFontCss = getChosenFontFaceCss(document.theme);
    const wrapFooter = (html: string) => wrapHeaderFooter(html, 'footer', layout(margins.footer), rendered.header ? '' : chosenFontCss);
    return {
        html: buildHtmlDocument({ bodyHtml: rendered.body, theme: document.theme, pageSize: document.page.size, orientation: document.page.orientation, title, firstPageTopMm: rendered.firstPageTopMm, chosenFontCss }),
        headerHtml: rendered.header ? wrapHeaderFooter(rendered.header, 'header', layout(margins.header), chosenFontCss) : undefined,
        footerHtml: rendered.footer ? wrapFooter(rendered.footer) : undefined,
        ...(rendered.footerPages && { footerPages: { first: wrapFooter(rendered.footerPages.first), last: wrapFooter(rendered.footerPages.last), only: wrapFooter(rendered.footerPages.only) } }),
        pageSize: document.page.size,
        orientation: document.page.orientation,
        margins,
        ...(hasBookmarks(document) && { outline: true }),
    };
}

/** A Title block in the body is marked to be a PDF bookmark (CRM-434). */
const hasBookmarks = (document: PdfDocument): boolean => {
    let found = false;
    document.body.forEach((section) => walkBlocks(section.columns, [], (block) => void (found ||= block.type === 'title' && block.props.bookmark === true)));
    return found;
};
