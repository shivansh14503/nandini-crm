import type { WallForm, WallSize } from './wallSize';

/** Where everything on a fixed wall goes, and how large its numbers can be, in design pixels (`wallSize.ts`). */

/** Around the wall, and between its parts. */
export const EDGE: Readonly<Record<WallForm, { x: number; top: number; bottom: number }>> = {
    wide: { x: 40, top: 28, bottom: 36 },
    tall: { x: 36, top: 32, bottom: 40 },
    phone: { x: 20, top: 20, bottom: 40 },
};
export const HEAD = 64;
export const GAP = 24;
export const TILE_GAP = 20;
/** Left and right in a tile. */
export const TILE_PAD: Readonly<Record<WallForm, number>> = { wide: 28, tall: 28, phone: 20 };

/** What a tile holds besides its number: the label and the space around it, a note, and a foot as high as it says. */
export const NOTE = 36;
const TILE_REST = 88;
const NO_FOOT = 14;
/** A number's line, of its type size. */
export const NUMBER_LINE = 1.1;

/** Type size of the numbers: what fits, up to these. A `big` one (what the wall is about, or what is wrong) stands out of its row. */
const LARGEST: Readonly<Record<WallForm, { number: number; big: number }>> = {
    wide: { number: 132, big: 172 },
    tall: { number: 104, big: 176 },
    phone: { number: 84, big: 112 },
};
const LEAST_NUMBER = 40;

/** Widths of the app font's characters at the numbers' weight and spacing, in em; the ones left out are as wide as a figure. */
const FIGURE = 0.62;
const EM: Readonly<Record<string, number>> = { '.': 0.24, ',': 0.24, ' ': 0.24, '₹': 0.5, B: 0.64, C: 0.71, K: 0.68, L: 0.54, M: 0.88, r: 0.38, h: 0.36, m: 0.5, '—': 0.97 };
/** Room for two figures at least: a tile doesn't move its neighbours when its count reaches 10. */
export const widthOf = (text: string): number => Math.max(2 * FIGURE, Array.from(text).reduce((sum, char) => sum + (EM[char] ?? FIGURE), 0));

export interface TileFace {
    /** The number as it is written. */
    text: string;
    big: boolean;
    /** The room its words need: the label, the note, what stands along the bottom. */
    words: number;
    /** It has a note under its number. */
    noted: boolean;
    /** The height of what stands along its bottom; 0 = nothing. */
    foot: number;
}

export interface TileFit {
    /** Type sizes. */
    number: number;
    big: number;
    /** `grid-template-columns`, and how many of its columns each tile takes. */
    columns: string;
    spans: number[];
    /** Each tile's height, and that of all rows with the gaps between them. */
    heights: number[];
    total: number;
    /** Which tiles have room for their foot: where they stack, the numbers come first. */
    feet: boolean[];
}

/** A tile's height, for its number's type and what the tiles it stands beside hold. */
const heightOf = (type: number, beside: readonly TileFace[], footed: boolean) =>
    Math.round(TILE_REST + type * NUMBER_LINE + (beside.some((tile) => tile.noted) ? NOTE : 0) + Math.max(NO_FOOT, ...(footed ? beside.map((tile) => tile.foot) : [])));

/** One row of tiles, each as wide as its number needs, with the largest type that lets them all in. */
function fitRow(tiles: readonly TileFace[], width: number, { number: largest, big: largestBig }: { number: number; big: number }): TileFit {
    const ratio = largestBig / largest;
    const pad = 2 * TILE_PAD.wide;
    const room = width - tiles.length * pad - (tiles.length - 1) * TILE_GAP;
    const needs = (type: number) => tiles.map((tile) => Math.max(tile.words, widthOf(tile.text) * type * (tile.big ? ratio : 1)));
    const fits = (type: number) => needs(type).reduce((sum, need) => sum + need, 0) <= room;
    let [low, high] = [LEAST_NUMBER, largest];
    if (fits(high)) low = high;
    while (high - low > 0.5) {
        const middle = (low + high) / 2;
        if (fits(middle)) low = middle;
        else high = middle;
    }
    const number = Math.floor(low);
    const big = Math.floor(number * ratio);
    const height = heightOf(tiles.some((tile) => tile.big) ? big : number, tiles, true);
    return {
        number,
        big,
        columns: needs(number)
            .map((need) => `minmax(0, ${Math.round(need + pad)}fr)`)
            .join(' '),
        spans: tiles.map(() => 1),
        heights: tiles.map(() => height),
        total: height,
        feet: tiles.map(() => true),
    };
}

/** How `count` tiles stack in rows of up to `most`, without one left over beside two that aren't. */
function rowsOf(count: number, most: number): number[] {
    const rows: number[] = [];
    for (let left = count; left > 0; left -= rows[rows.length - 1]) rows.push(most === 3 && left === 4 ? 2 : Math.min(most, left));
    return rows;
}

/** The big tile across, the others in even rows under it, all of them with numbers of one size. */
function fitStack(tiles: readonly TileFace[], width: number, form: 'tall' | 'phone'): TileFit {
    const most = form === 'tall' ? 3 : 2;
    const units = most === 3 ? 6 : 2;
    const across = tiles.findIndex((tile) => tile.big);
    const rest = tiles.flatMap((_, i) => (i === across ? [] : [i]));
    const rows = rowsOf(rest.length, most);
    const roomIn = (inRow: number) => (width - (inRow - 1) * TILE_GAP) / inRow - 2 * TILE_PAD[form];
    const inRow = rows.flatMap((count) => Array.from({ length: count }, () => count));
    const largest = LARGEST[form];
    const number = Math.floor(Math.max(LEAST_NUMBER, Math.min(largest.number, ...rest.map((tile, i) => roomIn(inRow[i]) / widthOf(tiles[tile].text)))));
    const big = across < 0 ? number : Math.floor(Math.min(largest.big, roomIn(1) / widthOf(tiles[across].text)));
    const spans = tiles.map((_, i) => (i === across ? units : units / inRow[rest.indexOf(i)]));
    const first = across < 0 ? 0 : heightOf(big, [tiles[across]], true) + TILE_GAP;
    const other = heightOf(number, rest.map((i) => tiles[i]), false);
    return {
        number,
        big,
        columns: `repeat(${units}, minmax(0, 1fr))`,
        spans,
        heights: tiles.map((_, i) => (i === across ? first - TILE_GAP : other)),
        total: first + rows.length * (other + TILE_GAP) - TILE_GAP,
        feet: tiles.map((_, i) => i === across),
    };
}

export function fitTiles(tiles: readonly TileFace[], { form, width }: WallSize): TileFit {
    const inner = width - 2 * EDGE[form].x;
    return form === 'wide' ? fitRow(tiles, inner, LARGEST.wide) : fitStack(tiles, inner, form);
}

export interface PanelFit {
    /** `grid-template-columns` of the panels. */
    columns: string;
    heights: number[];
}

/**
 * The panels under the numbers: side by side in all the height that is left, or one under the other, each at least as
 * high as it needs to be. What a tall display has to spare is theirs too.
 */
export function fitPanels(panels: readonly { share: number; least: number }[], tiles: number, { form, height }: WallSize): PanelFit {
    const { top, bottom } = EDGE[form];
    const left = height - top - HEAD - GAP - tiles - GAP - bottom;
    if (form === 'wide') return { columns: panels.map(({ share }) => `minmax(0, ${share}fr)`).join(' '), heights: panels.map(() => Math.floor(left)) };
    const needed = panels.reduce((sum, { least }) => sum + least, 0);
    const more = form === 'tall' ? Math.max(1, (left - (panels.length - 1) * GAP) / needed) : 1;
    return { columns: 'minmax(0, 1fr)', heights: panels.map(({ least }) => Math.floor(least * more)) };
}
