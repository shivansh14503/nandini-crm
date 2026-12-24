'use client';

import { useEffect, useRef, useSyncExternalStore, type PointerEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Box } from '@mui/material';
import { dash, tnum } from './dash';

const TAP_STAYS_MS = 4_000;

/** What an element's tooltip says; '' = nothing. */
const textOf = (el: Element): string => [el.hasAttribute('data-tip-cut') && el.scrollWidth > el.clientWidth && el.textContent, el.getAttribute('data-tip')].filter(Boolean).join('\n');

/**
 * The one tooltip of the dashboards. Any element inside with `data-tip` shows it on hover, on a tap and on keyboard focus:
 * the first line large (usually the exact figure), the lines after a line break small and muted. What a tap shows stays a
 * while, unless the element does something of its own: that is what the tap was for. Give the element an
 * `aria-label` of its own; the tooltip is for eyes only. `data-tip-at` on something inside it (the bar of a full-height
 * column) moves the tooltip there; `data-tip-below` puts it under the element instead of over it. `data-tip-cut` is for a
 * line that ends in "…" where it has no room: there its tooltip begins with all of it.
 */
export function TipLayer({ children }: { children: ReactNode }) {
    const box = useRef<HTMLDivElement>(null);
    const shown = useRef<Element | null>(null);
    const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const mounted = useSyncExternalStore(
        () => () => undefined,
        () => true,
        () => false,
    );

    const hide = () => {
        clearTimeout(timer.current);
        shown.current = null;
        if (box.current) box.current.style.opacity = '0';
    };

    const leave = ({ pointerType }: PointerEvent) => {
        if (pointerType === 'mouse' || shown.current?.closest('button, a')) return hide();
        // The finger is up already.
        timer.current = setTimeout(hide, TAP_STAYS_MS);
    };

    const show = (target: EventTarget | null) => {
        clearTimeout(timer.current);
        const el = target instanceof Element ? target.closest('[data-tip], [data-tip-cut]') : null;
        const tip = box.current;
        const text = el && textOf(el);
        if (!el || !tip || !text) return hide();
        const [head, ...rest] = text.split('\n');
        const strong = document.createElement('strong');
        strong.textContent = head;
        const lines = rest.filter(Boolean).map((line) => {
            const span = document.createElement('span');
            span.textContent = line;
            return span;
        });
        tip.replaceChildren(strong, ...lines);
        tip.dataset.only = String(lines.length === 0);

        const at = (el.matches('[data-tip-at]') ? el : (el.querySelector('[data-tip-at]') ?? el)).getBoundingClientRect();
        const { offsetWidth: width, offsetHeight: height } = tip;
        const left = Math.max(8, Math.min(window.innerWidth - width - 8, at.left + at.width / 2 - width / 2));
        const [over, under] = [at.top - height - 8, at.bottom + 8];
        const isBelow = over < 8 || (el.hasAttribute('data-tip-below') && under + height <= window.innerHeight - 8);
        tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(isBelow ? Math.min(under, window.innerHeight - height - 8) : over)}px)`;
        tip.style.opacity = '1';
        shown.current = el;
    };

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => event.key === 'Escape' && hide();
        // The marked element can leave the page while its tooltip shows (a row done, a chart redrawn).
        const onScroll = () => hide();
        const watch = new MutationObserver(() => shown.current && !shown.current.isConnected && hide());
        watch.observe(document.body, { childList: true, subtree: true });
        document.addEventListener('scroll', onScroll, true);
        document.addEventListener('keydown', onKey);
        return () => {
            watch.disconnect();
            document.removeEventListener('scroll', onScroll, true);
            document.removeEventListener('keydown', onKey);
        };
    }, []);

    return (
        // React events of drawers and dialogs opened from in here bubble up to this element too.
        <Box
            sx={{ display: 'contents' }}
            onPointerOver={(event) => show(event.target)}
            onPointerLeave={leave}
            onFocus={(event) => event.target instanceof Element && event.target.matches(':focus-visible') && show(event.target)}
            onBlur={hide}
        >
            {children}
            {mounted &&
                createPortal(
                    <Box
                        ref={box}
                        aria-hidden
                        sx={{
                            position: 'fixed',
                            top: 0,
                            left: 0,
                            zIndex: 2100,
                            maxWidth: 'min(300px, calc(100vw - 16px))',
                            px: 1.25,
                            py: 0.9,
                            display: 'grid',
                            gap: '2px',
                            borderRadius: '10px',
                            backgroundColor: dash.tip,
                            color: dash.tipInk,
                            boxShadow: dash.shadowPop,
                            fontSize: '0.75rem',
                            lineHeight: 1.4,
                            opacity: 0,
                            pointerEvents: 'none',
                            transition: 'opacity 100ms ease-out',
                            ...tnum,
                            '& strong': { fontSize: '0.9375rem', fontWeight: 600, letterSpacing: '-0.01em', lineHeight: 1.3 },
                            '&[data-only="true"] strong': { fontSize: '0.75rem', fontWeight: 500, letterSpacing: 0, lineHeight: 1.4 },
                            '& span': { color: dash.tipMuted },
                        }}
                    />,
                    document.body,
                )}
        </Box>
    );
}
