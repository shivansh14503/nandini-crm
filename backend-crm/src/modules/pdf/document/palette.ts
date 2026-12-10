/**
 * A template's brand palette (CRM-415): named colours kept in `theme.palette`. A colour anywhere in the document can
 * name one (`palette:<id>`) instead of a hex value, so changing the palette colour changes every place that uses it.
 */

export const PALETTE_LIMIT = 12;

export interface PaletteColor {
    id: string;
    name: string;
    /** Hex. */
    color: string;
}

/** Shape of a palette id, and of the colour value naming it (shared with schema.ts). */
export const PALETTE_ID_PATTERN = '[a-z0-9]{1,16}';
const REF = new RegExp(`^palette:(${PALETTE_ID_PATTERN})$`);

/** An id for a new palette colour. */
export const newPaletteId = (): string => Math.random().toString(36).slice(2, 10) || 'c';

export const paletteRef = (id: string): string => `palette:${id}`;

/** The palette id a colour value names, when it names one. */
export const paletteIdOf = (color: string | null | undefined): string | undefined => (color ? REF.exec(color)?.[1] : undefined);

/** The palette colour a colour value names; undefined for a plain colour or a palette colour that no longer exists. */
export function paletteColorOf(color: string | null | undefined, palette: readonly PaletteColor[] | undefined): PaletteColor | undefined {
    const id = paletteIdOf(color);
    return id === undefined ? undefined : palette?.find((c) => c.id === id);
}

/**
 * A copy of any part of a document with palette colours written out as their hex values: for content that leaves its
 * template (a saved item, a paste into another template) and for a palette colour being removed. `keep` says which
 * palette ids stay as they are; a colour that is neither kept nor in `palette` is left alone.
 */
export function withPaletteColors<T>(value: T, palette: readonly PaletteColor[] | undefined, keep: (id: string) => boolean = () => false): T {
    const walk = (node: unknown): unknown => {
        if (typeof node === 'string') {
            const id = paletteIdOf(node);
            return id === undefined || keep(id) ? node : (palette?.find((c) => c.id === id)?.color ?? node);
        }
        if (Array.isArray(node)) return node.map(walk);
        if (node && typeof node === 'object') return Object.fromEntries(Object.entries(node).map(([key, child]) => [key, walk(child)]));
        return node;
    };
    return walk(value) as T;
}
