/** How wide the library and the editor of a dashlet are beside the board. */
export const PANEL_WIDTH = 384;
/** From this width of the window on, the CRM's own bar and three cards side by side still fit beside it. In a narrower one it stands under that bar, and the board gives way (`squeezed`). */
export const ROOMY = '(min-width: 1440px)';
/** What the page gives up at its right for one of them: it is centred, so on a very wide window there is room to spare. */
export const BESIDE_PANEL = `max(0px, min(50vw, 844px) - 50vw + ${PANEL_WIDTH + 4}px)`;
