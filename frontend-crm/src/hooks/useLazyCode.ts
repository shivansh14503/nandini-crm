import { useEffect, useState, useSyncExternalStore } from 'react';

/** Code that is fetched on demand, at most once. */
export interface LazyCode<T> {
    /** The code once it is here, `null` before. */
    readonly ready: T | null;
    /** Fetches it (once: later calls share the answer). A failed fetch is not kept, so the next call tries again. */
    fetch(): Promise<T>;
    /** Calls `listener` when the code arrives. Returns the unsubscribe. */
    subscribe(listener: () => void): () => void;
}

/**
 * Wraps a dynamic `import()` so the pieces that need it can ask whether it is here yet, wait for it, and try again
 * after a failed fetch (CRM-760). Make it once, at module level, with a literal import path:
 *
 *     const editorCode = lazyCode(() => import('./FormattedTextEditor').then((m) => m.FormattedTextEditor));
 */
export function lazyCode<T>(load: () => Promise<T>): LazyCode<T> {
    let ready: T | null = null;
    let pending: Promise<T> | null = null;
    const listeners = new Set<() => void>();
    return {
        get ready() {
            return ready;
        },
        fetch() {
            pending ??= load().then(
                (value) => {
                    ready = value;
                    listeners.forEach((listener) => listener());
                    return value;
                },
                (error: unknown) => {
                    pending = null;
                    throw error;
                }
            );
            return pending;
        },
        subscribe(listener) {
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
            };
        },
    };
}

export interface LazyCodeState<T> {
    /** The code, once it is here and was wanted. Stays set afterwards. */
    loaded: T | null;
    /** Wanted and on its way. */
    waiting: boolean;
    /** The last fetch failed (connection lost, or the file is gone after an update). */
    failed: boolean;
    /** Try again after a failure. Not needed when `wanted` goes off and on again: that retries by itself. */
    retry: () => void;
}

/**
 * Fetches `code` the first time it is `wanted` and hands it over when it arrives, to every place that waits for it
 * (one field's "Try again" brings the editor to the others too). Code that is already here shows in the same
 * render. A failed fetch never throws (a thrown chunk error would replace the page, unsaved edits included): it comes
 * back as `failed`, for the caller to say so and offer another try.
 */
export function useLazyCode<T>(code: LazyCode<T>, wanted: boolean): LazyCodeState<T> {
    const ready = useSyncExternalStore(
        code.subscribe,
        () => code.ready,
        () => null
    );
    const [everWanted, setEverWanted] = useState(wanted);
    if (wanted && !everWanted) setEverWanted(true);
    const [failed, setFailed] = useState(false);
    if (failed && (!wanted || ready)) setFailed(false);

    const waiting = wanted && !ready && !failed;
    useEffect(() => {
        if (!waiting) return;
        let current = true;
        code.fetch().catch(() => {
            if (current) setFailed(true);
        });
        return () => {
            current = false;
        };
    }, [waiting, code]);

    return { loaded: everWanted ? ready : null, waiting, failed: failed && !ready, retry: () => setFailed(false) };
}
