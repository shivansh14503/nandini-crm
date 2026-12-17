import { useCallback, useEffect, useState } from 'react';

/**
 * A TV dashboard taller than its screen is shown a screenful at a time (CRM-609): the list scrolls on by itself every
 * `everyMs`, back to the top after the last screen, and whoever holds the remote can step through it.
 */

/** How long each screenful stays. */
export const TV_PAGE_MS = 20_000;
/** A sliver of the screen before stays in view, so the eye keeps its place. */
const STEP = 0.92;

export interface TvPages {
    /** Put on the scrolling element, as its `ref`. */
    attach: (element: HTMLDivElement | null) => void;
    /** Screens the dashboard takes (1 = it fits). */
    count: number;
    /** The screen showing, from 0. */
    index: number;
    /** Shows the next (1) or the previous (-1) screen, and starts the wait again. */
    step: (by: 1 | -1) => void;
}

export function useTvPages(smooth: boolean, everyMs = TV_PAGE_MS): TvPages {
    const [el, attach] = useState<HTMLDivElement | null>(null);
    const [{ count, index }, setPlace] = useState({ count: 1, index: 0 });
    /** Counts the steps made by hand: each one starts the wait for the next screen again. */
    const [nudged, setNudged] = useState(0);

    useEffect(() => {
        if (!el) return;
        const measure = () => {
            const view = el.clientHeight;
            if (view === 0) return;
            const last = Math.max(0, el.scrollHeight - view);
            const pages = last < 8 ? 1 : Math.ceil(last / (view * STEP)) + 1;
            const at = el.scrollTop >= last - 4 ? pages - 1 : Math.min(pages - 1, Math.round(el.scrollTop / (view * STEP)));
            setPlace((before) => (before.count === pages && before.index === at ? before : { count: pages, index: at }));
        };
        measure();
        // The widgets grow as their numbers arrive: every change of the content's height is measured again.
        const observer = new ResizeObserver(measure);
        observer.observe(el);
        if (el.firstElementChild) observer.observe(el.firstElementChild);
        el.addEventListener('scroll', measure, { passive: true });
        return () => {
            observer.disconnect();
            el.removeEventListener('scroll', measure);
        };
    }, [el]);

    const move = useCallback(
        (by: 1 | -1) => {
            if (!el) return;
            const last = el.scrollHeight - el.clientHeight;
            const next = by === 1 ? (el.scrollTop >= last - 4 ? 0 : el.scrollTop + el.clientHeight * STEP) : el.scrollTop <= 4 ? last : el.scrollTop - el.clientHeight * STEP;
            el.scrollTo({ top: Math.max(0, Math.min(last, next)), behavior: smooth ? 'smooth' : 'auto' });
        },
        [el, smooth],
    );

    useEffect(() => {
        if (count < 2) return;
        const timer = window.setInterval(() => move(1), everyMs);
        return () => window.clearInterval(timer);
    }, [count, everyMs, move, nudged]);

    const step = useCallback(
        (by: 1 | -1) => {
            move(by);
            setNudged((n) => n + 1);
        },
        [move],
    );

    return { attach, count, index, step };
}
