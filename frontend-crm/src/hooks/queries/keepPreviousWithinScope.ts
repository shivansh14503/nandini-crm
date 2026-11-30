import { hashKey, type QueryKey } from '@tanstack/react-query';

/**
 * `placeholderData` that keeps the previous query's data on screen only while the query's scope (what it can offer
 * at all) stays the same, unlike `keepPreviousData`, which keeps it across any key change (CRM-180).
 *
 * The scope is the last element of the query key. Typing in a search box or changing a filter keeps the previous rows
 * while the next ones load (no flicker); a change of scope, such as a product picker's Product Category, shows the
 * loading state instead of the previous scope's rows (which would flash and then be replaced or added to).
 */
export function keepPreviousWithinScope(scope: unknown) {
    const hash = hashKey([scope]);
    return <D>(previousData: D | undefined, previousQuery: { queryKey: QueryKey } | undefined): D | undefined => {
        const key = previousQuery?.queryKey;
        if (!key || key.length === 0) return undefined;
        return hashKey([key[key.length - 1]]) === hash ? previousData : undefined;
    };
}
