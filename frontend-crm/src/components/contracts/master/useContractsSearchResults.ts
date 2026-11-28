import { useMemo } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { findCrmUser } from '@/services/masterData.store';
import type { Contract } from '@/types/contract.types';

const NO_ROWS: Contract[] = [];

const userName = (username: string | undefined) => (username ? findCrmUser(username)?.name || username : '');

/** Sort keys that aren't plain text: amounts as numbers, people by full name. */
const sortValue = (c: Contract, field: string): string | number => {
    switch (field) {
        case 'contractValue':
        case 'billAmount':
            // Contracts without an amount sort below any amount.
            return c[field] ? Number(c[field]) || 0 : -1;
        case 'assignedTo':
        case 'createdBy':
            return userName(c[field]).toLowerCase();
        default:
            return String((c as unknown as Record<string, unknown>)[field] ?? '').toLowerCase();
    }
};

/**
 * The Contracts table inside the global search results: the matched records (a handful, already loaded) searched,
 * sorted and paged in the browser. The Contracts list itself does all of this on the server
 * (POST /api/contracts/query).
 */
export function useContractsSearchResults({
    rows,
    enabled,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog. */
    rows: Contract[];
    enabled: boolean;
    searchQuery: string;
    sortField: string;
    sortOrder: 'asc' | 'desc';
    /** Zero-based. */
    page: number;
    rowsPerPage: number;
}) {
    const showNumber = useShowRecordNumber();
    const sortedRows = useMemo(() => {
        if (!enabled) return NO_ROWS;
        const q = searchQuery.toLowerCase().trim();
        const matched = q
            ? rows.filter((c) =>
                  [
                      showNumber('contract') ? c.contractNumber : '',
                      c.contractTitle,
                      c.organizationName,
                      c.contact,
                      c.opportunity,
                      c.assignedTo,
                      userName(c.assignedTo),
                  ].some((v) => (v || '').toLowerCase().includes(q))
              )
            : rows;
        const dir = sortOrder === 'asc' ? 1 : -1;
        return [...matched].sort((a, b) => {
            const va = sortValue(a, sortField);
            const vb = sortValue(b, sortField);
            const diff = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), undefined, { numeric: true });
            return diff * dir;
        });
    }, [enabled, rows, searchQuery, showNumber, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
