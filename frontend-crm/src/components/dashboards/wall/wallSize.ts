import { useSyncExternalStore } from 'react';

/**
 * How large a wall is drawn. Everything on it is measured in design pixels, those of a 1920 x 1080 display, and
 * magnified to the window with CSS `zoom`: a 4K display shows the same picture at twice the size, a laptop a smaller one.
 */

/** `wide` fits the window and never scrolls; `tall` (a display on its side, a tablet) and `phone` stack, and scroll when they must. */
export type WallForm = 'wide' | 'tall' | 'phone';

export interface WallSize {
    form: WallForm;
    /** Real pixels per design pixel. */
    zoom: number;
    /** The window, in design pixels. */
    width: number;
    height: number;
}

/** The width each form is laid out for. A window of another shape has room left over, which the panels take. */
const DESIGN: Readonly<Record<WallForm, number>> = { wide: 1920, tall: 1080, phone: 540 };
const DESIGN_HEIGHT = 1080;
/** The smallest text is 24 design pixels: with this it is never under 16 real ones. */
const LEAST_ZOOM = 2 / 3;
/** Narrower than this a row of six numbers would leave each of them small: they stack instead. */
const LEAST_WIDE = 1120;

const onResize = (notify: () => void) => {
    window.addEventListener('resize', notify);
    return () => window.removeEventListener('resize', notify);
};
// As text, so that the same size is the same value.
const windowNow = () => `${window.innerWidth}x${window.innerHeight}`;

export function useWallSize(): WallSize {
    const [width, height] = useSyncExternalStore(onResize, windowNow, () => '1920x1080').split('x').map(Number);
    const form: WallForm = width >= LEAST_WIDE && height >= 600 && width >= height * 1.2 ? 'wide' : width >= 600 ? 'tall' : 'phone';
    const across = width / DESIGN[form];
    const zoom = Math.max(LEAST_ZOOM, form === 'wide' ? Math.min(across, height / DESIGN_HEIGHT) : across);
    return { form, zoom, width: width / zoom, height: height / zoom };
}
