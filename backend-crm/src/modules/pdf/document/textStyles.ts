import type { PdfFontKey } from './fonts.js';

/**
 * Named text styles (CRM-416). A template can restyle each of them in `theme.textStyles`; a block takes one by name
 * (`style.textStyle`), Title blocks follow Heading 1 to 3 by their level, and labels and table headings follow
 * Label / Table heading once those are customised. Body text is the theme's base size, line height, colour and
 * body font, so it has no entry here.
 */

export const TEXT_STYLE_KEYS = ['h1', 'h2', 'h3', 'small', 'label', 'tableHeading'] as const;
export type TextStyleKey = (typeof TEXT_STYLE_KEYS)[number];

export const TEXT_STYLE_LABELS: Record<TextStyleKey, string> = {
    h1: 'Heading 1',
    h2: 'Heading 2',
    h3: 'Heading 3',
    small: 'Small',
    label: 'Label',
    tableHeading: 'Table heading',
};

export interface TextStyle {
    font?: PdfFontKey;
    /** Points. */
    fontSize?: number;
    fontWeight?: 'normal' | 'bold';
    fontStyle?: 'normal' | 'italic';
    /** A colour value as anywhere else in the document (hex, accent, a palette colour). */
    color?: string;
    lineHeight?: number;
    /** Pixels. */
    letterSpacing?: number;
    textTransform?: 'none' | 'uppercase';
}

export type TextStyles = Partial<Record<TextStyleKey, TextStyle>>;

/** Point sizes of Title blocks by level: the default sizes of Heading 1 to 3. */
export const TITLE_SIZES: Record<1 | 2 | 3, number> = { 1: 20, 2: 15, 3: 12 };

export const HEADING_STYLE: Record<1 | 2 | 3, TextStyleKey> = { 1: 'h1', 2: 'h2', 3: 'h3' };

const half = (value: number): number => Math.round(value * 2) / 2;

/** A style as it is before a template changes it. `baseSize` is the theme's base font size (points). */
export function defaultTextStyle(key: TextStyleKey, baseSize: number): TextStyle {
    switch (key) {
        case 'h1':
            return { fontSize: TITLE_SIZES[1], fontWeight: 'bold', lineHeight: 1.2 };
        case 'h2':
            return { fontSize: TITLE_SIZES[2], fontWeight: 'bold', lineHeight: 1.2 };
        case 'h3':
            return { fontSize: TITLE_SIZES[3], fontWeight: 'bold', lineHeight: 1.2 };
        case 'small':
            return { fontSize: half(baseSize * 0.85) };
        case 'label':
            return { fontWeight: 'bold', color: '#64748b' };
        case 'tableHeading':
            return { fontWeight: 'bold' };
    }
}

/** The style in force: the template's own version, else the default. */
export function textStyleOf(theme: { fontSize: number; textStyles?: TextStyles }, key: TextStyleKey): TextStyle {
    return theme.textStyles?.[key] ?? defaultTextStyle(key, theme.fontSize);
}
