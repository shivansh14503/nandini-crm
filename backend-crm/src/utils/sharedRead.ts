/**
 * One reading for everybody who asks for the same at nearly the same time: callers with the same key get the reading that is
 * under way, or one that began at most `ttlMs` ago. A reading that fails is not kept.
 *
 * It lives in this process's memory, so the value may be anything (Maps and Dates too) and nobody may change it. The key has
 * to name all that the value depends on, the viewer included where two of them may not see the same. For values that writes
 * have to drop, or that every process should share, use `cacheService`.
 */
export function sharedRead<T>(ttlMs: number): (key: string, read: () => Promise<T>) => Promise<T> {
    const kept = new Map<string, Promise<T>>();
    return (key, read) => {
        const known = kept.get(key);
        if (known) return known;
        const began = performance.now();
        const value = read();
        const drop = () => void (kept.get(key) === value && kept.delete(key));
        kept.set(key, value);
        value.then(() => {
            const left = ttlMs - (performance.now() - began);
            if (left > 0) setTimeout(drop, left).unref();
            else drop();
        }, drop);
        return value;
    };
}
