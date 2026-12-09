import type { Query, QueryClient, QueryKey } from '@tanstack/react-query';
import { createSyncStoragePersister } from '@tanstack/query-sync-storage-persister';
import { persistQueryClientRestore, persistQueryClientSubscribe, type Persister } from '@tanstack/react-query-persist-client';
import { clearMasterData, setFormConfigs } from '@/services/masterData.store';
import type { FormConfigsPayload } from '@/types/formConfig.types';
import type { CompanyFormatsDto } from '@/types/companyFormats.types';
import { setCompanyFormats } from '@/utils/formats';

/**
 * Keeps the slow-changing configuration queries across reloads (CRM-158), so a reload paints forms, dropdowns and
 * scorecards from this browser's copy while the live requests refresh them in the background.
 *
 * - Only the queries in PERSISTED_QUERY_KEYS are written (an allow-list): admin configuration and dropdowns. Record
 *   data (lists, records, activities, notifications, search, the lookup masters) never is.
 * - The copy belongs to one signed-in user and one build: its buster is `<build id>:<user id>`. It is restored only
 *   for the user who last signed in on this browser, and `claimQueryCache` drops it (before the user is set) when
 *   GET /api/auth/me or a sign-in answers with anyone else. Sign out and any session ending (401) remove it
 *   (`clearQueryCache`), so one person's configuration is never shown to another.
 * - A new build (NEXT_PUBLIC_CRM_BUILD_ID, set in next.config.ts) discards it, so a changed payload shape never
 *   reaches new code. Entries older than PERSIST_MAX_AGE_MS are dropped on restore.
 *
 * localStorage only holds this browser's copy; nothing here is required: blocked storage simply means no copy.
 */

/**
 * The queries kept across reloads (prefix match on the query key). Configuration only, never record data: the lookup
 * masters (`['masters']`: users with their phones and emails) are records, so
 * they are fetched on every load (started alongside the session check) and never written to storage.
 */
export const PERSISTED_QUERY_KEYS: readonly QueryKey[] = [
    ['form-configs'],
    ['drawer-layouts'],
    ['scorecards'],
    ['company-formats'],
    ['company-settings'],
    ['document-series', 'shown-modules'],
    // The quotation Currency dropdown (CRM-375): offered from this copy when a later request fails.
    ['currencies', 'quotation'],
];

export const PERSIST_MAX_AGE_MS = 24 * 60 * 60 * 1000;
const STORAGE_KEY = 'crm.queryCache';
/** The id of the user the stored copy belongs to (set when someone signs in, removed on sign-out / 401). */
const OWNER_KEY = 'crm.queryCache.owner';
const BUILD_ID = process.env.NEXT_PUBLIC_CRM_BUILD_ID || 'dev';

function keyMatches(prefix: QueryKey, key: QueryKey): boolean {
    return prefix.length <= key.length && prefix.every((part, i) => part === key[i]);
}

export function isPersistedQueryKey(key: QueryKey): boolean {
    return PERSISTED_QUERY_KEYS.some((prefix) => keyMatches(prefix, key));
}

function readOwner(): string | null {
    try {
        return window.localStorage.getItem(OWNER_KEY);
    } catch {
        return null;
    }
}

function writeOwner(id: string | null): void {
    try {
        if (id) window.localStorage.setItem(OWNER_KEY, id);
        else window.localStorage.removeItem(OWNER_KEY);
    } catch {
        // Storage blocked: nothing is kept, nothing to clean up.
    }
}

/** True when someone signed in on this browser and has not signed out since (start-up requests are worth sending). */
export function hasQueryCacheOwner(): boolean {
    return typeof window !== 'undefined' && Boolean(readOwner());
}

const busterFor = (owner: string) => `${BUILD_ID}:${owner}`;

/**
 * localStorage, but a write only lands while it is the current owner's copy. Saves are throttled, so one can fire
 * after sign-out, a 401 or a change of user has already unsubscribed and removed the copy; this drops it.
 */
const ownedStorage = {
    getItem: (key: string) => window.localStorage.getItem(key),
    setItem: (key: string, value: string) => {
        const owner = readOwner();
        if (owner && value.includes(`"buster":${JSON.stringify(busterFor(owner))}`)) window.localStorage.setItem(key, value);
    },
    removeItem: (key: string) => window.localStorage.removeItem(key),
};

let persister: Persister | null | undefined;
function getPersister(): Persister | null {
    if (persister !== undefined) return persister;
    try {
        // Touching localStorage can throw (blocked site data): then nothing is kept.
        void window.localStorage.length;
        persister = createSyncStoragePersister({ storage: ownedStorage, key: STORAGE_KEY, throttleTime: 1000 });
    } catch {
        persister = null;
    }
    return persister;
}

const dehydrateOptions = {
    shouldDehydrateQuery: (query: Query) => query.state.status === 'success' && isPersistedQueryKey(query.queryKey),
};

/**
 * Non-React code reads form configs and display formats from module stores that the query functions fill. A restored
 * query never ran its function, so the restored data is copied into the stores here.
 */
function fillStoresFromCache(queryClient: QueryClient): void {
    const configs = queryClient.getQueryData<FormConfigsPayload>(['form-configs']);
    if (configs) setFormConfigs(configs);
    const formats = queryClient.getQueryData<CompanyFormatsDto>(['company-formats']);
    if (formats) setCompanyFormats(formats);
}

let unsubscribe: (() => void) | null = null;
let restored: Promise<void> | null = null;

function subscribe(queryClient: QueryClient, owner: string | null): void {
    unsubscribe?.();
    unsubscribe = null;
    const store = getPersister();
    if (!store || !owner) return;
    unsubscribe = persistQueryClientSubscribe({ queryClient, persister: store, buster: busterFor(owner), dehydrateOptions });
}

/**
 * Restores the last signed-in user's configuration into the cache (once per page load) and starts writing changes
 * back. Resolves when the restore is done, so start-up prefetches skip queries the copy already holds fresh.
 */
export function startQueryPersistence(queryClient: QueryClient): Promise<void> {
    if (restored) return restored;
    // Persisted queries outlive their observers as long as the copy does (gcTime must cover maxAge).
    for (const key of PERSISTED_QUERY_KEYS) queryClient.setQueryDefaults(key, { gcTime: PERSIST_MAX_AGE_MS });
    const store = getPersister();
    const owner = readOwner();
    if (!store) {
        restored = Promise.resolve();
        return restored;
    }
    if (!owner) {
        // Nobody to restore for: never keep a copy without an owner.
        restored = Promise.resolve(store.removeClient()).then(
            () => undefined,
            () => undefined,
        );
        return restored;
    }
    restored = persistQueryClientRestore({ queryClient, persister: store, maxAge: PERSIST_MAX_AGE_MS, buster: busterFor(owner) })
        .catch(() => undefined)
        .then(() => {
            // Signed in as someone else, or signed out, while restoring: that path already reset the copy.
            if (readOwner() !== owner) return;
            fillStoresFromCache(queryClient);
            // Painted from the copy at once, but never trusted as fresh: an admin may have changed a dropdown, form
            // or scorecard while this tab was closed (the live sync events only reach open tabs). Marked stale (not
            // refetched here), so the start-up prefetches and the first observers refresh them in the background.
            void queryClient.invalidateQueries({ predicate: (query) => isPersistedQueryKey(query.queryKey), refetchType: 'none' });
            subscribe(queryClient, owner);
        });
    return restored;
}

/**
 * Called with the user GET /api/auth/me (or a sign-in) answered with, before that user is set. When the copy in the
 * cache or in storage belongs to someone else, it is dropped first; from now on it is kept for this user.
 */
export function claimQueryCache(queryClient: QueryClient, id: string | number): void {
    if (typeof window === 'undefined') return;
    const userId = String(id);
    const owner = readOwner();
    if (owner === userId) {
        if (!unsubscribe && restored) subscribe(queryClient, userId);
        return;
    }
    if (owner) {
        // Restored for (or fetched by) the previous user of this browser: never shown to this one.
        queryClient.removeQueries({ predicate: (query) => isPersistedQueryKey(query.queryKey) });
        clearMasterData();
        setFormConfigs(null);
    }
    void getPersister()?.removeClient();
    writeOwner(userId);
    subscribe(queryClient, userId);
}

/**
 * The signed-in user changed in place ("Sign in as" and back, SEC-11c; also in a tab that heard of it from another):
 * drops every cached query and module store, and the stored copy, whoever owned it, then keeps a copy for `id` from
 * now on. Unlike `claimQueryCache` it never keeps anything when the stored owner already reads `id` (the tab that
 * switched wrote it).
 */
export function switchQueryCacheOwner(queryClient: QueryClient, id: string | number): void {
    queryClient.clear();
    if (typeof window === 'undefined') return;
    clearMasterData();
    setFormConfigs(null);
    unsubscribe?.();
    unsubscribe = null;
    void getPersister()?.removeClient();
    const userId = String(id);
    writeOwner(userId);
    subscribe(queryClient, userId);
}

/** Sign-out or a session that ended (401): stop keeping a copy and remove the stored one. */
export function clearQueryCache(): void {
    if (typeof window === 'undefined') return;
    unsubscribe?.();
    unsubscribe = null;
    writeOwner(null);
    void getPersister()?.removeClient();
}
