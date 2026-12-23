/** How wide the library and the editor of a dashlet are beside the board. */
export const PANEL_WIDTH = 384;
/** What the page gives up at its right for one of them: it is centred, so on a very wide window there is room to spare. */
export const BESIDE_PANEL = `max(0px, min(50vw, 844px) - 50vw + ${PANEL_WIDTH + 4}px)`;
