import type { Theme } from '@mui/material';
import { WIDGET_SIZES, type WidgetSize } from '@/types/dashboard.types';
import { FLOAT_INSET, NAVBAR_HEIGHT } from '@/theme/glass';
import type { Sx } from '../../kit/dash';
import { GAP } from '../../kit/Layout';
import { cellsOf, put, rowsOf, sameSlot, shareRow, slotsOf, SPAN, type Cell, type Slot } from './arrange';

/**
 * The grid a board stands on: twelve columns, filled row by row from the left. The cards of a row are equally tall; where
 * cards stand under each other in one of its columns, each is as tall as what it shows. The same grid to look at and to
 * arrange, so that a card never moves because arranging starts.
 */

const COLUMNS = 12;

export const gridSx: Sx = { position: 'relative', display: 'grid', gridTemplateColumns: `repeat(${COLUMNS}, minmax(0, 1fr))`, gap: GAP, minWidth: 0 };

/** Columns by the width of the window; a cell that has nothing to show has none. */
type Spans = Record<'xs' | 'sm' | 'md' | 'lg', number>;

export interface Place {
    spans: Spans;
    /** A column of cards ends where it ends; so does the card beside it. */
    loose: boolean;
    /** Below the width of a laptop (`flatTo`) the cards of a column stand in the grid themselves, each this wide from `md` up. */
    flat: ReadonlyMap<string, number> | null;
    flatTo: 'md' | 'lg';
}

/** Whether the cards of a column stand in the grid themselves in a window of this width. */
const isFlat = ({ flat, flatTo }: Place, at: keyof Spans): boolean => flat !== null && (at !== 'lg' || flatTo === 'lg');

export interface GridOptions {
    /** A built-in tab. It gives its lists the whole width up to that of a laptop, and closes the gap of a card with nothing to show. */
    tab: boolean;
    /** The library or the editor stands beside it in a window that isn't wide enough for both: only small cards still stand side by side. */
    squeezed?: boolean;
    /** Whether a card is there; one that isn't leaves its room to the others of its row. */
    shows?: (id: string) => boolean;
}

/** Where every cell of a board stands, by its id. Pure. */
export function placesOf(cells: readonly Cell[], { tab, squeezed = false, shows = () => true }: GridOptions): Map<string, Place> {
    const there = (cell: Cell) => cell.widgets.some(({ id }) => shows(id));
    return new Map(
        rowsOf(cells).flatMap((row) => {
            const shares = shareRow(row, there);
            const loose = row.some(({ widgets }) => widgets.length > 1);
            // Three small cards still stand side by side on a tablet; anything else takes the row.
            const small = !loose && row.every(({ size }) => size === 'small');
            return row.map((cell, i): [string, Place] => {
                const span = shares[i];
                const narrow = span === 0 ? 0 : COLUMNS;
                const spans: Spans = squeezed
                    ? { xs: narrow, sm: narrow, md: narrow, lg: span && cell.size === 'small' ? COLUMNS / 2 : narrow }
                    : tab
                      ? { xs: narrow, sm: narrow, md: small ? span : narrow, lg: span }
                      : { xs: narrow, sm: span === SPAN.small ? COLUMNS / 2 : narrow, md: span, lg: span };
                return [cell.id, { spans, loose, flat: tab && cell.widgets.length > 1 ? flatSpans(cell, shows) : null, flatTo: squeezed ? 'lg' : 'md' }];
            });
        }),
    );
}

/** Small cards two by two, the first across both when their number is odd; anything wider takes the row. */
function flatSpans({ size, widgets }: Cell, shows: (id: string) => boolean): Map<string, number> {
    const there = widgets.filter(({ id }) => shows(id));
    return new Map(there.map(({ id }, i) => [id, size === 'small' && !(there.length % 2 && i === 0) ? COLUMNS / 2 : COLUMNS]));
}

const spanSx = (spans: Partial<Spans>): Sx => ({ gridColumn: Object.fromEntries(Object.entries(spans).map(([at, span]) => [at, `span ${span || COLUMNS}`])) });

/** A cell: a column of cards, mostly of one. */
export const cellSx = (place: Place): Sx => ({
    ...spanSx(place.spans),
    display: Object.fromEntries((Object.keys(place.spans) as (keyof Spans)[]).map((at) => [at, place.spans[at] === 0 ? 'none' : isFlat(place, at) ? 'contents' : 'flex'])),
    flexDirection: 'column',
    gap: GAP,
    minWidth: 0,
    ...(place.loose ? { alignSelf: 'start' } : {}),
});

/** A card in its cell: it fills a cell of its own, and stands in the grid itself where the cell has let it go. */
export const cardSx = ({ flat }: Place, id: string): Sx => ({
    display: 'grid',
    gridTemplateColumns: 'minmax(0, 1fr)',
    minWidth: 0,
    flex: '1 1 auto',
    ...(flat ? spanSx({ xs: COLUMNS, sm: COLUMNS, md: flat.get(id) ?? COLUMNS }) : {}),
});

/** Where the bar of the board stands while the page is scrolled: right under the CRM's own. */
export const BAR_TOP = FLOAT_INSET + NAVBAR_HEIGHT + 8;
/** What a card scrolled into view keeps free above it: both bars. The board's has two rows on a phone. */
export const UNDER_BARS = { xs: `${BAR_TOP + 88 + 16}px`, sm: `${BAR_TOP + 40 + 16}px` } as const;

// ── Widths ───────────────────────────────────────────────────────────────────

/** Bars of four: a third of the row is shown as one, half as two, two thirds as three. */
export const widthBars = (size: WidgetSize) => Math.round(SPAN[size] / 3);

/** The width nearest to so many columns, of the ones that fit into `room`. */
export const nearestSize = (columns: number, room: number): WidgetSize => {
    const off = (size: WidgetSize) => Math.abs(SPAN[size] - columns);
    return WIDGET_SIZES.map(({ value }) => value)
        .filter((size) => SPAN[size] <= room)
        .reduce((best, size) => (off(size) < off(best) ? size : best), WIDGET_SIZES[0].value);
};

const stepOf = (grid: HTMLElement) => {
    const { left, width } = grid.getBoundingClientRect();
    const gap = parseFloat(getComputedStyle(grid).columnGap) || 0;
    return { left, width, gap, step: (width + gap) / COLUMNS };
};

/** For a cell whose right edge is being pulled: the columns it takes with that edge at `x`, and how many there are from its left edge on. */
export function pulledTo(grid: HTMLElement, cell: HTMLElement, x: number): { columns: number; room: number } {
    const { left, gap, step } = stepOf(grid);
    const from = left + cell.offsetLeft;
    return { columns: (x - from + gap) / step, room: COLUMNS - Math.round(cell.offsetLeft / step) };
}

// ── Moving ───────────────────────────────────────────────────────────────────

/** The grid at the moment a card is lifted: how tall every card is by itself, and how wide a cell of each width is. */
export interface Track {
    heights: ReadonlyMap<string, number>;
    step: number;
    gap: number;
    /** The breakpoint of the window: it says how the cells stand. */
    at: keyof Spans;
}

const widthNow = ({ breakpoints: { values } }: Theme): keyof Spans => (window.innerWidth >= values.lg ? 'lg' : window.innerWidth >= values.md ? 'md' : window.innerWidth >= values.sm ? 'sm' : 'xs');

export function measureTrack(grid: HTMLElement, theme: Theme): Track {
    const { gap, step } = stepOf(grid);
    const cards = Array.from(grid.querySelectorAll<HTMLElement>('[data-cell]'));
    // The cards of a row are stretched to the tallest one: for this one look, each is as tall as what it shows.
    const { alignItems } = grid.style;
    grid.style.alignItems = 'start';
    const heights = new Map(cards.map((card) => [card.dataset.cell!, card.offsetHeight]));
    grid.style.alignItems = alignItems;
    return { heights, step, gap, at: widthNow(theme) };
}

/** Where a card stands when the board is `widgets`, and how many columns are left open on the way. */
function spotOf({ heights, step, gap, at }: Track, widgets: readonly Cell['widgets'][number][], id: string, options: GridOptions): { x: number; y: number; open: number } {
    const cells = cellsOf(widgets);
    const places = placesOf(cells, options);
    let column = 0;
    let y = 0;
    let row = 0;
    let open = 0;
    for (const cell of cells) {
        const place = places.get(cell.id)!;
        // Where the cards of a column have been let go, each is a cell of the row.
        const parts = isFlat(place, at) ? cell.widgets.map((widget) => ({ span: at === 'md' || at === 'lg' ? (place.flat!.get(widget.id) ?? COLUMNS) : COLUMNS, held: [widget] })) : [{ span: place.spans[at], held: cell.widgets }];
        for (const { span, held } of parts) {
            if (column + span > COLUMNS) {
                open += COLUMNS - column;
                y += row + gap;
                column = 0;
                row = 0;
            }
            let height = 0;
            for (const widget of held) {
                if (widget.id === id) return { x: column * step, y: y + height, open };
                height += (heights.get(widget.id) ?? 0) + gap;
            }
            column += span;
            row = Math.max(row, height - gap);
        }
    }
    return { x: 0, y, open };
}

/** Each column left open counts as this many pixels: of two places equally near, the one that leaves no hole wins. */
const OPEN = 4;
/** The place the card has now is this much nearer, so that a still hand never lets it flicker between two. */
const STAY = 14;
/** Where cards of a column stand like all the others, a place under one looks just like the next one: that is what is meant then. */
const UNSEEN = 1;

/**
 * The place that puts a carried card closest to where it is held (`held`: its top left corner, from the grid's). It is
 * worked out from the layout each place would make, never from the cards under the pointer: those move away as the place
 * changes, and would send the card back and forth.
 */
export function landingSlot<W extends Cell['widgets'][number]>(track: Track, others: readonly W[], card: W, now: Slot, held: { x: number; y: number }, options: GridOptions): Slot {
    let best = now;
    let least = Infinity;
    for (const slot of slotsOf(others)) {
        const { x, y, open } = spotOf(track, put(others, card, slot), card.id, options);
        const far = Math.hypot(x - held.x, y - held.y) + open * OPEN + (slot.under ? UNSEEN : 0) - (sameSlot(slot, now) ? STAY : 0);
        if (far < least) {
            least = far;
            best = slot;
        }
    }
    return best;
}

// ── Scrolling ────────────────────────────────────────────────────────────────

/**
 * Scrolls a card into view, clear of the bars at the top. What counts is its place in the grid, not where it is on the
 * way there.
 */
export function reveal(grid: HTMLElement, card: HTMLElement, still: boolean): void {
    let from = 0;
    for (let el: HTMLElement | null = card; el && el !== grid; el = el.offsetParent as HTMLElement | null) from += el.offsetTop;
    const top = grid.getBoundingClientRect().top + from;
    const above = top - (parseFloat(getComputedStyle(card).scrollMarginTop) || 0);
    const below = top + card.offsetHeight - (window.innerHeight - 24);
    const by = above < 0 ? above : below > 0 ? Math.min(below, above) : 0;
    if (Math.abs(by) > 1) window.scrollBy({ top: by, behavior: still ? 'auto' : 'smooth' });
}
