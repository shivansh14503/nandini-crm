import type { QueryClient } from '@tanstack/react-query';
import type { EntityQueryKeys } from './queryKeys';

/**
 * Reads and writes one record in a module's cached queries (CRM-157): a form opened from a list draws from the
 * list's row while the record loads, and a save puts the returned record into the detail cache and the list pages
 * instead of fetching the module again.
 */

type CachedRow = { id?: unknown };

/** The rows of a cached list query: a page (`{ data: rows }`, list engine and paginated lists) or a plain array. */
function rowsOf(data: unknown): CachedRow[] | undefined {
    if (Array.isArray(data)) return data as CachedRow[];
    const rows = data && typeof data === 'object' ? (data as { data?: unknown }).data : undefined;
    return Array.isArray(rows) ? (rows as CachedRow[]) : undefined;
}

/**
 * Queries under `lists()` that hold picker items (`recordLookupService`: id, label and a few columns), not list rows:
 * never a record's placeholder.
 */
const LOOKUP_ITEM_QUERIES = new Set(['suggestions', 'lookup-all', 'lookup-name', 'lookup-ids']);

/**
 * The record's row in any cached list of the module (`queryKeys.<module>.lists()`: list pages, rows by id, resolved records),
 * or undefined. A list row may be lean (opportunity and quotation rows carry no line items, CRM-159): use it only as
 * a placeholder until the record itself loads.
 */
export function findCachedListRow<T>(queryClient: QueryClient, keys: EntityQueryKeys, id: string): T | undefined {
    for (const [queryKey, data] of queryClient.getQueriesData({ queryKey: keys.lists() })) {
        // Picker items are a few columns only: a form drawn from one would show the record's other fields empty.
        if (LOOKUP_ITEM_QUERIES.has(String(queryKey[2]))) continue;
        const row = rowsOf(data)?.find((r) => r != null && r.id === id);
        if (row) return row as T;
    }
    return undefined;
}

/** `row` with the values `record` has for the row's own keys (a list row keeps its shape: no line items added). */
function mergeIntoRow(row: CachedRow, record: Record<string, unknown>): CachedRow {
    const next: Record<string, unknown> = { ...row };
    for (const key of Object.keys(row)) if (key in record) next[key] = record[key];
    return next;
}

/**
 * Puts a saved record into the cached list pages that show it, so a list drawn from the cache shows the change at
 * once. Membership, order and counts may still change: callers invalidate the lists too.
 */
export function patchCachedListRows(queryClient: QueryClient, keys: EntityQueryKeys, record: { id: string }): void {
    queryClient.setQueriesData({ queryKey: keys.lists() }, (data: unknown) => {
        const rows = rowsOf(data);
        const index = rows?.findIndex((r) => r != null && r.id === record.id) ?? -1;
        // undefined leaves the query as it is (its data and its updated time).
        if (!rows || index < 0) return undefined;
        const nextRows = rows.slice();
        nextRows[index] = mergeIntoRow(rows[index], record as Record<string, unknown>);
        return Array.isArray(data) ? nextRows : { ...(data as object), data: nextRows };
    });
}

/**
 * Writes the record a create / update returned into its detail query and the cached list pages. Fields only the
 * cached copy has (none, normally: `GET /:id` and the write return the same shape) are kept.
 */
export function writeRecordToCache(queryClient: QueryClient, keys: EntityQueryKeys, record: { id: string }): void {
    queryClient.setQueryData(keys.detail(record.id), (old: unknown) => (old && typeof old === 'object' ? { ...old, ...record } : record));
    patchCachedListRows(queryClient, keys, record);
}

/** Whether a value is a record a write returned (an object with a string id). */
export function isSavedRecord(value: unknown): value is { id: string } {
    return Boolean(value) && typeof value === 'object' && typeof (value as { id?: unknown }).id === 'string';
}
