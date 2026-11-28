import { useMemo } from 'react';
import type { Contact } from '@/types/contact.types';

const NO_ROWS: Contact[] = [];

/**
 * The Contacts table inside the global search results: the matched records (a handful, already loaded) searched,
 * sorted and paged in the browser, as the list used to. The Contacts list itself does all of this on the server
 * (POST /api/contacts/query).
 */
export function useContactsSearchResults({
    rows,
    enabled,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog. */
    rows: Contact[];
    enabled: boolean;
    searchQuery: string;
    sortField: string;
    sortOrder: 'asc' | 'desc';
    /** Zero-based. */
    page: number;
    rowsPerPage: number;
}) {
    const sortedRows = useMemo(() => {
        if (!enabled) return NO_ROWS;
        const q = searchQuery.toLowerCase().trim();
        const matched = q
            ? rows.filter(
                  (c) =>
                      (c.name?.toLowerCase() || '').includes(q) ||
                      (c.organizationName?.toLowerCase() || '').includes(q) ||
                      (c.mobile || '').includes(q) ||
                      (c.emailAddress?.[0]?.email?.toLowerCase() || '').includes(q) ||
                      (c.designation?.toLowerCase() || '').includes(q)
              )
            : rows;
        if (!sortField) return matched;
        const valueOf = (c: Contact) =>
            (sortField === 'email' ? (c.emailAddress?.[0]?.email ?? '') : String((c as unknown as Record<string, unknown>)[sortField] ?? '')).toLowerCase();
        return [...matched].sort((a, b) => {
            const valA = valueOf(a);
            const valB = valueOf(b);
            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
            return 0;
        });
    }, [enabled, rows, searchQuery, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
