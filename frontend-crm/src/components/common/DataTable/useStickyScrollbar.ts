'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';

/** Pointer devices that use a scrollbar (mouse / trackpad). Touch screens swipe the table itself instead. */
export const FINE_POINTER_QUERY = '@media (hover: hover) and (pointer: fine)';

/**
 * Horizontal scrollbar for a page-scrolled table that stays at the bottom of the screen.
 *
 * In a list page the table grows with its rows and the page scrolls, so the table's own horizontal scrollbar sits
 * below the last row, often far off screen. Instead the native one is hidden and a "rail" (a `position: sticky;
 * bottom: 0` box after the table holding an empty element as wide as the table) shows a scrollbar that sticks to
 * the bottom of the window while the table is on screen and settles under the last row at the end. The two are
 * kept in step both ways.
 *
 * Returns a ref for the rail, the width of its inner element and whether the table is wider than its box.
 */
export function useStickyScrollbar(enabled: boolean, container: RefObject<HTMLElement | null>) {
    const railRef = useRef<HTMLDivElement | null>(null);
    // Bumped when the rail mounts / unmounts so the syncing effect re-attaches.
    const [railVersion, setRailVersion] = useState(0);
    const setRail = useCallback((el: HTMLDivElement | null) => {
        railRef.current = el;
        setRailVersion((v) => v + 1);
    }, []);
    const [scrollWidth, setScrollWidth] = useState(0);
    const [overflowing, setOverflowing] = useState(false);

    useEffect(() => {
        const box = container.current;
        if (!enabled || !box) return;
        // A ResizeObserver also reports once as soon as it starts observing: that is the first measurement.
        const observer = new ResizeObserver(() => {
            setScrollWidth(box.scrollWidth);
            setOverflowing(box.scrollWidth > box.clientWidth + 1);
        });
        observer.observe(box);
        if (box.firstElementChild) observer.observe(box.firstElementChild);
        return () => observer.disconnect();
    }, [enabled, container]);

    useEffect(() => {
        const box = container.current;
        const rail = railRef.current;
        if (!enabled || !box || !rail) return;
        // Setting the same scrollLeft fires no scroll event, so comparing first stops the two feeding each other.
        const fromTable = () => {
            if (rail.scrollLeft !== box.scrollLeft) rail.scrollLeft = box.scrollLeft;
        };
        const fromRail = () => {
            if (box.scrollLeft !== rail.scrollLeft) box.scrollLeft = rail.scrollLeft;
        };
        fromTable();
        box.addEventListener('scroll', fromTable, { passive: true });
        rail.addEventListener('scroll', fromRail, { passive: true });
        return () => {
            box.removeEventListener('scroll', fromTable);
            rail.removeEventListener('scroll', fromRail);
        };
    }, [enabled, container, railVersion, overflowing]);

    return { setRail, scrollWidth, overflowing };
}
