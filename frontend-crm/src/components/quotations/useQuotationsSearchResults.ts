import { useMemo } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { Quotation } from '@/types/quotation.types';
import type { QuotationListPill } from '@/services/quotation.service';

const NO_ROWS: Quotation[] = [];

/** "High Value" pill: Grand Total of ₹1 lakh or more (the server's `QUOTATION_HIGH_VALUE`). */
export const QUOTATION_HIGH_VALUE = 100000;

const isHighValue = (q: Quotation) => (Number(q.grandTotal) || 0) >= QUOTATION_HIGH_VALUE;

/**
 * The Quotations pills inside the global search results: counts over the matched records left by the Filter
 * dialog, and the records of the active pill (what the stage cards count). The list itself counts on the server
 * (POST /api/quotations/summary).
 */
export function useQuotationsSearchPills({
    rows,
    enabled,
    activeTab,
    username,
}: {
    rows: Quotation[];
    enabled: boolean;
    activeTab: QuotationListPill | 'all';
    username: string;
}) {
    return useMemo(() => {
        if (!enabled) return { counts: { high_value: 0, my_quotes: 0 }, tabRows: NO_ROWS };
        const isMine = (q: Quotation) => Boolean(username) && (q.assignedTo || '').includes(username);
        const highValue = rows.filter(isHighValue);
        const mine = rows.filter(isMine);
        const tabRows = activeTab === 'high_value' ? highValue : activeTab === 'my_quotes' ? mine : rows;
        return { counts: { high_value: highValue.length, my_quotes: mine.length }, tabRows };
    }, [enabled, rows, activeTab, username]);
}

/**
 * The Quotations table inside the global search results: the matched records of the active pill (a handful,
 * already loaded) narrowed to the active card, searched, sorted and paged in the browser. The Quotations list
 * itself does all of this on the server (POST /api/quotations/query).
 */
export function useQuotationsSearchResults({
    rows,
    enabled,
    matchesCard,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records in the active pill. */
    rows: Quotation[];
    enabled: boolean;
    /** The active stage card. */
    matchesCard: (row: Quotation) => boolean;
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
        const matched = rows.filter(matchesCard).filter(
            (item) =>
                !q ||
                (showNumber('quotation') && item.quotationCode && item.quotationCode.toLowerCase().includes(q)) ||
                (item.organizationName && item.organizationName.toLowerCase().includes(q)) ||
                (item.contact && item.contact.toLowerCase().includes(q)) ||
                (item.quotationTitle && item.quotationTitle.toLowerCase().includes(q)) ||
                (item.quotationSubject && item.quotationSubject.toLowerCase().includes(q)) ||
                (item.opportunity && item.opportunity.toLowerCase().includes(q)) ||
                (showNumber('opportunity') && item.opportunityCode && item.opportunityCode.toLowerCase().includes(q))
        );
        // Any column's field key: numbers compare as numbers, everything else as text.
        return [...matched].sort((a, b) => {
            const valA = (a as unknown as Record<string, unknown>)[sortField] ?? '';
            const valB = (b as unknown as Record<string, unknown>)[sortField] ?? '';
            if (typeof valA === 'number' && typeof valB === 'number') return sortOrder === 'asc' ? valA - valB : valB - valA;
            return sortOrder === 'asc' ? String(valA).localeCompare(String(valB)) : String(valB).localeCompare(String(valA));
        });
    }, [enabled, rows, matchesCard, searchQuery, showNumber, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
