/**
 * Runs `work` once the browser has nothing more urgent to do (at the latest after `timeout` ms; after 3 s in a
 * browser that can't say when it is idle). Returns the cancel, so it can be an effect's cleanup.
 */
export function whenIdle(work: () => void, timeout = 10_000): () => void {
    if (typeof window.requestIdleCallback === 'function') {
        const id = window.requestIdleCallback(work, { timeout });
        return () => window.cancelIdleCallback(id);
    }
    const id = window.setTimeout(work, 3_000);
    return () => window.clearTimeout(id);
}
