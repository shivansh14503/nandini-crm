import type { Query, QueryCacheNotifyEvent, QueryKey } from '@tanstack/react-query';

/**
 * What this browser's configuration copy (lib/queryPersistence.ts, CRM-158) may hold, and which cache events write it
 * again. Kept free of imports that run, so backend-crm/src/validators/queryPersistence.test.ts can load it.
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

function keyMatches(prefix: QueryKey, key: QueryKey): boolean {
    return prefix.length <= key.length && prefix.every((part, i) => part === key[i]);
}

export function isPersistedQueryKey(key: QueryKey): boolean {
    return PERSISTED_QUERY_KEYS.some((prefix) => keyMatches(prefix, key));
}

/**
 * What goes into the copy: the allow-listed queries that hold data, and never a mutation. Left to its default, the
 * library stores every save that is waiting for the network (a paused mutation) together with what was typed, so a
 * password changed while offline sat in localStorage in plain text (CRM-770).
 */
export const dehydrateOptions = {
    shouldDehydrateQuery: (query: Query) => query.state.status === 'success' && isPersistedQueryKey(query.queryKey),
    shouldDehydrateMutation: () => false,
};

/**
 * True for a cache event that can change the copy: an allow-listed query added, updated or removed. Lists, records
 * and notifications change all the time and are never in the copy, so they must not write it again (CRM-768).
 */
export function changesStoredCopy(event: QueryCacheNotifyEvent): boolean {
    return (event.type === 'added' || event.type === 'updated' || event.type === 'removed') && isPersistedQueryKey(event.query.queryKey);
}
