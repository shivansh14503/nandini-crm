'use client';

import React, { useEffect, useRef, type ComponentType } from 'react';
import { Fade, LinearProgress } from '@mui/material';
import { lazyCode, useLazyCode } from '@/hooks/useLazyCode';
import { whenIdle } from '@/utils/whenIdle';
import { reportCodeLoadFailed } from './CodeLoadNotice';

/** What a drawer or dialog built by `lazyOnOpen` takes on top of its own props. */
export interface LazyOnOpenProps {
    /**
     * Fetch the code in the background once the page is idle, so the first open doesn't wait for it. For the one
     * drawer a page is there to open (a list's record drawer); leave it off where many could open and few do.
     */
    preloadWhenIdle?: boolean;
}

interface OpenableProps {
    open: boolean;
    onClose?: () => void;
}

export interface LazyOnOpenOptions<P> {
    /** What to do when the code can't be fetched. Default: close (`props.onClose`). */
    whenUnavailable?: (props: P) => void;
}

export type LazyOnOpenComponent<P> = ComponentType<P & LazyOnOpenProps> & {
    /**
     * Fetches the code in the background, for a caller that only mounts the component while it is open and so can't
     * use `preloadWhenIdle`. A failed fetch says nothing: opening it tries again.
     */
    preload: () => void;
};

/**
 * A drawer or dialog whose code is fetched the first time it opens, instead of with every page that can open it
 * (CRM-760). A record drawer brings its related lists, PDF actions, follow-up history and email tools with it:
 * together more than the list it opens from.
 *
 *     const LeadDetailDrawer = lazyOnOpen(() => import('./LeadDetailDrawer').then((m) => m.LeadDetailDrawer));
 *
 * - Nothing is mounted (or downloaded) until `open` is first true. From then on the real component stays mounted,
 *   so it closes and opens again with its normal transition and keeps its state, exactly as when it was always there.
 * - While the code is on its way a thin bar runs along the top of the window (only when it takes a moment).
 * - When the code can't be fetched (connection lost) the page stays as it is: `onClose` is called (or
 *   `whenUnavailable`), a toast says so (`CodeLoadNotice`), and the next open tries again.
 *
 * Import the real component directly only from code that is itself loaded on demand.
 */
export function lazyOnOpen<P extends OpenableProps>(load: () => Promise<ComponentType<P>>, options: LazyOnOpenOptions<P> = {}): LazyOnOpenComponent<P> {
    const code = lazyCode(load);
    const whenUnavailable = options.whenUnavailable ?? ((props: P) => props.onClose?.());
    // A failed background fetch is not an error yet: opening it tries again.
    const preload = () => void code.fetch().catch(() => undefined);

    function LazyOnOpen({ preloadWhenIdle = false, ...rest }: P & LazyOnOpenProps) {
        const props = rest as unknown as P;
        const { loaded: Loaded, waiting, failed } = useLazyCode(code, props.open);

        const propsRef = useRef(props);
        useEffect(() => {
            propsRef.current = props;
        });
        useEffect(() => {
            if (!failed) return;
            reportCodeLoadFailed();
            whenUnavailable(propsRef.current);
        }, [failed]);

        useEffect(() => (preloadWhenIdle ? whenIdle(preload) : undefined), [preloadWhenIdle]);

        return (
            <>
                {Loaded && <Loaded {...props} />}
                <Fade in={waiting} unmountOnExit style={{ transitionDelay: waiting ? '250ms' : '0ms' }}>
                    <LinearProgress
                        aria-label="Opening"
                        sx={{ position: 'fixed', top: 0, left: 0, right: 0, height: 3, zIndex: (theme) => theme.zIndex.snackbar }}
                    />
                </Fade>
            </>
        );
    }
    return Object.assign(LazyOnOpen, { preload });
}
