import type { Selection } from '../state/docOps';

/**
 * Finding sections, columns and blocks on the canvas from outside it (the Layers panel): the canvas marks each with a
 * `data-section-id` / `data-column-id` / `data-block-id` attribute.
 */

/** The scrolling area around the page. */
export const CANVAS_SCROLL_ATTR = 'data-pdf-canvas';
/** Set on the element a Layers row points at (Canvas.tsx outlines it). */
export const LAYER_HOVER_ATTR = 'data-layer-hover';

/** Marks a handle inside a block that is dragged by itself (a resize bar, a table's row / column grip): a press on it doesn't drag the block. */
export const OWN_DRAG_ATTR = 'data-own-drag';

const ID_ATTR: Record<Selection['kind'], string> = { section: 'data-section-id', column: 'data-column-id', block: 'data-block-id' };

function canvasElement(selection: Selection): HTMLElement | null {
    return document.querySelector<HTMLElement>(`[${CANVAS_SCROLL_ATTR}] [${ID_ATTR[selection.kind]}="${CSS.escape(selection.id)}"]`);
}

/**
 * Scrolls `scroller` (and nothing else) so that `el` shows, when it doesn't already: on a phone the panel sits above
 * the canvas, and the window must stay where the user is working. A tall element starts near the top, a short one
 * is centred (`centre`) or just brought inside.
 */
export function scrollInside(el: HTMLElement, scroller: HTMLElement | null, margin: number, centre = false): void {
    if (!scroller) return;
    const box = el.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    if (box.top >= view.top + margin && box.bottom <= view.bottom - margin) return;
    const fits = box.height <= view.height - 2 * margin;
    const offset = !fits ? margin : centre ? (view.height - box.height) / 2 : box.top < view.top + margin ? margin : view.height - box.height - margin;
    scroller.scrollTo({ top: scroller.scrollTop + box.top - view.top - offset, behavior: 'smooth' });
}

/** Brings an item into view on the canvas. */
export function scrollCanvasTo(selection: Selection): void {
    const el = canvasElement(selection);
    if (el) scrollInside(el, el.closest<HTMLElement>(`[${CANVAS_SCROLL_ATTR}]`), 48, true);
}

/** Outlines the item a Layers row points at (null: none). */
export function markOnCanvas(selection: Selection | null): void {
    document.querySelectorAll(`[${CANVAS_SCROLL_ATTR}] [${LAYER_HOVER_ATTR}]`).forEach((el) => el.removeAttribute(LAYER_HOVER_ATTR));
    if (selection) canvasElement(selection)?.setAttribute(LAYER_HOVER_ATTR, '');
}
