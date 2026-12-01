/**
 * "Recently opened" admin pages on the admin home (admin plan F-06): the keys of the last admin pages this browser
 * opened, newest first. A per-viewer convenience kept in localStorage; every read and write tolerates storage being
 * unavailable (private windows, blocked site data), in which case the row simply doesn't show.
 */
const STORAGE_KEY = 'crm.admin.recentPages';
export const ADMIN_RECENT_LIMIT = 4;

/** The list with `key` moved to the front, without duplicates, capped at the limit. Pure. */
export function withRecentPage(list: readonly string[], key: string, limit = ADMIN_RECENT_LIMIT): string[] {
    return [key, ...list.filter((k) => k !== key)].slice(0, limit);
}

const NONE: readonly string[] = [];
let cache: { raw: string | null; list: readonly string[] } = { raw: null, list: NONE };

/** The stored list; the same array while storage is unchanged (a stable `useSyncExternalStore` snapshot). */
export function readRecentAdminPages(): readonly string[] {
    try {
        if (typeof window === 'undefined') return NONE;
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (raw === cache.raw) return cache.list;
        const parsed: unknown = JSON.parse(raw ?? '[]');
        const list = Array.isArray(parsed) ? parsed.filter((k): k is string => typeof k === 'string').slice(0, ADMIN_RECENT_LIMIT) : NONE;
        cache = { raw, list };
        return list;
    } catch {
        return NONE;
    }
}

/** Server render and first hydration pass: nothing recent (storage is browser-only). */
export const serverRecentAdminPages = (): readonly string[] => NONE;

/** Recently opened pages only change on navigation, so the admin home doesn't need to hear about writes. */
export const subscribeRecentAdminPages = (): (() => void) => () => {};

export function recordRecentAdminPage(key: string): void {
    try {
        if (typeof window === 'undefined') return;
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(withRecentPage(readRecentAdminPages(), key)));
    } catch {
        // Storage unavailable: nothing to remember.
    }
}
