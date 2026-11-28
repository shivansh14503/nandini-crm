import { useMemo } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { Lead } from '@/types/lead.types';

const NO_ROWS: Lead[] = [];

/**
 * The Leads table inside the global search results: the matched records (a handful, already loaded) searched,
 * sorted and paged in the browser. The Leads list itself does all of this on the server (POST /api/leads/query).
 */
export function useLeadsSearchResults({
    rows,
    enabled,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
    leadSourceLabel,
}: {
    /** The matched records left by the Filter dialog. */
    rows: Lead[];
    enabled: boolean;
    searchQuery: string;
    sortField: string;
    sortOrder: 'asc' | 'desc';
    /** Zero-based. */
    page: number;
    rowsPerPage: number;
    leadSourceLabel: (value: string) => string;
}) {
    const showNumber = useShowRecordNumber();
    const sortedRows = useMemo(() => {
        if (!enabled) return NO_ROWS;
        const q = searchQuery.toLowerCase().trim();
        const matched = q
            ? rows.filter(
                  (lead) =>
                      lead.name.toLowerCase().includes(q) ||
                      (showNumber('lead') && lead.leadCode.toLowerCase().includes(q)) ||
                      (lead.organizationName || '').toLowerCase().includes(q) ||
                      (lead.mobile || '').includes(q) ||
                      (lead.otherPhone || '').includes(q) ||
                      (lead.emailAddress || []).some((e) => e.email.toLowerCase().includes(q)) ||
                      (lead.productCategory || []).some((p) => p.toLowerCase().includes(q)) ||
                      lead.status.toLowerCase().includes(q) ||
                      leadSourceLabel(lead.leadSource).toLowerCase().includes(q) ||
                      lead.assignedTo.toLowerCase().includes(q)
              )
            : rows;
        return [...matched].sort((a, b) => {
            const valA = ((a as unknown as Record<string, unknown>)[sortField] || '').toString().toLowerCase();
            const valB = ((b as unknown as Record<string, unknown>)[sortField] || '').toString().toLowerCase();
            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
            return 0;
        });
    }, [enabled, rows, searchQuery, showNumber, leadSourceLabel, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
