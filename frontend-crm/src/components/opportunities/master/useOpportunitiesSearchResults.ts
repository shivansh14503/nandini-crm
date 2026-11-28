import { useMemo } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { Opportunity } from '@/types/opportunity.types';
import { opportunityAmountBeforeTax } from './stageScorecard';

const NO_ROWS: Opportunity[] = [];

/**
 * The Opportunities table inside the global search results: the matched records (a handful, already loaded)
 * searched, sorted and paged in the browser. The Opportunities list itself does all of this on the server
 * (POST /api/opportunities/query).
 */
export function useOpportunitiesSearchResults({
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
    rows: Opportunity[];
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
                  (opp) =>
                      opp.organizationName.toLowerCase().includes(q) ||
                      (showNumber('opportunity') && opp.opportunityCode.toLowerCase().includes(q)) ||
                      opp.contact.toLowerCase().includes(q) ||
                      (opp.contactNumber ?? '').includes(q) ||
                      (opp.contactEmail || '').toLowerCase().includes(q) ||
                      opp.salesStage.toLowerCase().includes(q) ||
                      opp.type.toLowerCase().includes(q) ||
                      leadSourceLabel(opp.leadSource).toLowerCase().includes(q) ||
                      opp.assignedTo.toLowerCase().includes(q) ||
                      (opp.productCategory || []).some((p) => p.toLowerCase().includes(q))
              )
            : rows;
        return [...matched].sort((a, b) => {
            if (sortField === 'grandTotal' || sortField === 'subtotal') {
                // The `subtotal` column shows Actual (Before Tax).
                const amountOf = (o: Opportunity) => (sortField === 'subtotal' ? opportunityAmountBeforeTax(o) : Number(o.grandTotal) || 0);
                return sortOrder === 'asc' ? amountOf(a) - amountOf(b) : amountOf(b) - amountOf(a);
            }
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
