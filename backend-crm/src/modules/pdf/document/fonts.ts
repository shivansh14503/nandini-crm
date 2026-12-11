/**
 * Fonts a template can print in (CRM-414). The set is fixed and ships with the server (`@fontsource/*` packages), so a
 * PDF never depends on what is installed on the machine that prints it. Noto Sans is the default and is always
 * embedded; a template names another font for its body text and / or its headings in `theme.fonts`.
 */

export const PDF_FONT_KEYS = ['notoSans', 'inter', 'roboto', 'openSans', 'poppins', 'montserrat', 'notoSerif', 'merriweather'] as const;
export type PdfFontKey = (typeof PDF_FONT_KEYS)[number];

export const DEFAULT_PDF_FONT: PdfFontKey = 'notoSans';

export interface PdfFont {
    label: string;
    /** Family name of the font's CSS in the browser (the `@fontsource` package's own name). */
    family: string;
    /** `@fontsource/<slug>`: the package, and the prefix of its font files. */
    slug: string;
    serif: boolean;
}

export const PDF_FONTS: Record<PdfFontKey, PdfFont> = {
    notoSans: { label: 'Noto Sans', family: 'Noto Sans', slug: 'noto-sans', serif: false },
    inter: { label: 'Inter', family: 'Inter', slug: 'inter', serif: false },
    roboto: { label: 'Roboto', family: 'Roboto', slug: 'roboto', serif: false },
    openSans: { label: 'Open Sans', family: 'Open Sans', slug: 'open-sans', serif: false },
    poppins: { label: 'Poppins', family: 'Poppins', slug: 'poppins', serif: false },
    montserrat: { label: 'Montserrat', family: 'Montserrat', slug: 'montserrat', serif: false },
    notoSerif: { label: 'Noto Serif', family: 'Noto Serif', slug: 'noto-serif', serif: true },
    merriweather: { label: 'Merriweather', family: 'Merriweather', slug: 'merriweather', serif: true },
};

/** Family name of the copy embedded in a printed PDF (kept apart from a font of the same name on the machine). */
export const embeddedFamily = (key: PdfFontKey): string => `${PDF_FONTS[key].family} PDF`;

const SANS_FALLBACK = 'Noto Sans PDF, Noto Sans, Segoe UI, Arial, sans-serif';
const SERIF_FALLBACK = 'Georgia, Times New Roman, serif';

/**
 * CSS `font-family` value for a font: the embedded copy, the browser's copy (the builder canvas), then fallbacks.
 * Written without quotes so it can sit inside a `style="…"` attribute and Chromium's header / footer templates.
 */
export function fontStack(key: PdfFontKey): string {
    if (key === DEFAULT_PDF_FONT) return SANS_FALLBACK;
    const font = PDF_FONTS[key];
    return `${embeddedFamily(key)}, ${font.family}, ${font.serif ? SERIF_FALLBACK : SANS_FALLBACK}`;
}

export interface ThemeFonts {
    body?: PdfFontKey;
    heading?: PdfFontKey;
}

/** The fonts a document prints in besides the default (the ones that must be embedded with it). */
export function chosenFonts(theme: { fonts?: ThemeFonts; textStyles?: Partial<Record<string, { font?: PdfFontKey }>> }): PdfFontKey[] {
    const keys = [theme.fonts?.body, theme.fonts?.heading, ...Object.values(theme.textStyles ?? {}).map((style) => style?.font)];
    return [...new Set(keys.filter((key): key is PdfFontKey => key !== undefined && key !== DEFAULT_PDF_FONT))];
}

/** The heading font's stack, or undefined when headings follow the body font. */
export function headingFontStack(fonts: ThemeFonts | undefined): string | undefined {
    return fonts?.heading && fonts.heading !== (fonts.body ?? DEFAULT_PDF_FONT) ? fontStack(fonts.heading) : undefined;
}

/** `font-family:…;` for headings, or nothing when headings follow the body font. */
export function headingFontCss(fonts: ThemeFonts | undefined): string {
    const stack = headingFontStack(fonts);
    return stack ? `font-family:${stack};` : '';
}

/** `font-family:…;` for a band's text, or nothing when the body font is the default (the page's own font). */
export function bodyFontCss(fonts: ThemeFonts | undefined): string {
    return fonts?.body && fonts.body !== DEFAULT_PDF_FONT ? `font-family:${fontStack(fonts.body)};` : '';
}
