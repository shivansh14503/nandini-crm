import { WIDGET_SIZES, type WidgetSize } from '@/types/dashboard.types';
import { FLOAT_INSET, NAVBAR_HEIGHT } from '@/theme/glass';
import type { Sx } from '../../kit/dash';
import { GAP } from '../../kit/Layout';
import { WIDGET_COLUMNS } from '../widgetFace';

/**
 * The grid a saved dashboard stands on: twelve columns, filled row by row from the left, the cards of a row equally tall.
 * The same grid to look at and to arrange, so that a card never moves because arranging starts.
 */

const COLUMNS = 12;

export const gridSx: Sx = { position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`, gap: GAP, minWidth: 0 };

/** A widget's place: as wide as it was given, as tall as its row. The card in it fills it. */
export const cellSx = (size: WidgetSize): Sx => {
    const { xs, sm, md } = WIDGET_COLUMNS[size];
    return { gridColumn: { xs: `span ${xs}`, sm: `span ${sm}`, md: `span ${md}` }, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', minWidth: 0 };
};

/** Where the bar of the board stands while the page is scrolled: right under the CRM's own. */
export const BAR_TOP = FLOAT_INSET + NAVBAR_HEIGHT + 8;
/** What a card scrolled into view keeps free above it: both bars. The board's has two rows on a phone. */
export const UNDER_BARS = { xs: `${BAR_TOP + 88 + 16}px`, sm: `${BAR_TOP + 40 + 16}px` } as const;

// ── Widths ───────────────────────────────────────────────────────────────────

/** Bars of four: a third of the row is shown as one, half as two, two thirds as three. */
export const widthBars = (size: WidgetSize) => Math.round(WIDGET_COLUMNS[size].md / 3);

/** The width nearest to so many columns, of the ones that fit into `room`. */
export const nearestSize = (columns: number, room: number): WidgetSize => {
    const off = (size: WidgetSize) => Math.abs(WIDGET_COLUMNS[size].md - columns);
    return WIDGET_SIZES.map(({ value }) => value)
        .filter((size) => WIDGET_COLUMNS[size].md <= room)
        .reduce((best, size) => (off(size) < off(best) ? size : best), WIDGET_SIZES[0].value);
};

const stepOf = (grid: HTMLElement) => {
    const { left, width } = grid.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    return { left, width, gap, step: (width + gap) / COLUMNS };
};

/** For a card whose right edge is being pulled: the columns it takes with that edge at `x`, and how many there are from its left edge on. */
export function pulledTo(grid: HTMLElement, cell: HTMLElement, x: number): { columns: number; room: number } {
    const { left, gap, step } = stepOf(grid);
    const from = left + cell.offsetLeft;
    return { columns: (x - from + gap) / step, room: COLUMNS - Math.round(cell.offsetLeft / step) };
}

// ── Moving ───────────────────────────────────────────────────────────────────

/** The grid at the moment a card is lifted: for every card the columns it takes, and how tall it is by itself. */
export interface Track {
    cards: { columns: number; height: number }[];
    step: number;
    gap: number;
}

export function measureTrack(grid: HTMLElement): Track {
    const cells = Array.from(grid.children) as HTMLElement[];
    const { gap, step } = stepOf(grid);
    const columns = cells.map((cell) => Math.round((cell.offsetWidth + gap) / step));
    // The cards of a row are stretched to the tallest one: for this one look, each is as tall as what it shows.
    const { alignItems } = grid.style;
    grid.style.alignItems = 'start';
    const heights = cells.map((cell) => cell.offsetHeight);
    grid.style.alignItems = alignItems;
    return { cards: cells.map((_, i) => ({ columns: columns[i], height: heights[i] })), step, gap };
}

/** Where `card` stands when the grid lays the cards out in this order, and how many columns are left open on the way. */
function placeOf({ cards, step, gap }: Track, order: readonly number[], card: number): { x: number; y: number; open: number } {
    let column = 0;
    let y = 0;
    let row = 0;
    let open = 0;
    let at = { x: 0, y: 0 };
    for (const i of order) {
        const { columns, height } = cards[i];
        if (column + columns > COLUMNS) {
            open += COLUMNS - column;
            y += row + gap;
            column = 0;
            row = 0;
        }
        if (i === card) at = { x: column * step, y };
        column += columns;
        row = Math.max(row, height);
    }
    return { ...at, open };
}

/** Each column left open counts as this many pixels: of two places equally near, the one that leaves no hole wins. */
const OPEN = 4;
/** The place the card has now is this much nearer, so that a still hand never lets it flicker between two. */
const STAY = 14;

/**
 * The place in the list that puts a carried card closest to where it is held (`at`: its top left corner, from the grid's).
 * It is worked out from the layout of every possible order, never from the cards under the pointer: those move away as
 * the list changes, and would send the card back and forth.
 */
export function landingPlace(track: Track, card: number, now: number, at: { x: number; y: number }): number {
    const others = track.cards.map((_, i) => i).filter((i) => i !== card);
    let best = now;
    let least = Infinity;
    for (let to = 0; to <= others.length; to += 1) {
        const { x, y, open } = placeOf(track, [...others.slice(0, to), card, ...others.slice(to)], card);
        const far = Math.hypot(x - at.x, y - at.y) + open * OPEN - (to === now ? STAY : 0);
        if (far < least) {
            least = far;
            best = to;
        }
    }
    return best;
}

// ── Scrolling ────────────────────────────────────────────────────────────────

/**
 * Scrolls a card into view, clear of the bars at the top. What counts is its place in the grid, not where it is on the
 * way there.
 */
export function reveal(grid: HTMLElement, cell: HTMLElement, still: boolean): void {
    const top = grid.getBoundingClientRect().top + cell.offsetTop;
    const above = top - (parseFloat(getComputedStyle(cell).scrollMarginTop) || 0);
    const below = top + cell.offsetHeight - (window.innerHeight - 24);
    const by = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
    if (Math.abs(by) > 1) window.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' });
}
