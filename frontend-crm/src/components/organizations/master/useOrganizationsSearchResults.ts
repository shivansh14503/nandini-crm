import { useMemo } from 'react';
import { sameOption, type PillOption } from '@/components/common/filterPills/useDropdownPillOptions';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { FilterTab } from './types';

const NO_ROWS: ExtendedOrganization[] = [];

/** Whether an organization belongs to a quick view pill (the browser twin of the list's SQL pills). */
export function matchesOrganizationPill(
    org: ExtendedOrganization,
    tab: FilterTab,
    distributorOption: PillOption | undefined,
    endUserOption: PillOption | undefined
): boolean {
    if (tab === 'recent') return Boolean(org.isRecentlyViewed);
    if (tab === 'my') return Boolean(org.isMyAccount);
    if (tab === 'distributor') return !distributorOption || sameOption(org.natureOfBusiness, distributorOption.value);
    if (tab === 'enduser') return !endUserOption || sameOption(org.customerType, endUserOption.value);
    return true;
}

/**
 * The Organizations table inside the global search results: the matched records (a handful, already loaded) in the
 * active pill (`matchesOrganizationPill`) put through the scorecard card and the search box, then sorted and paged in
 * the browser. The Organizations list itself does all of this on the server (POST /api/organizations/query).
 */
export function useOrganizationsSearchResults({
    tabRows,
    enabled,
    matchesScorecard,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog, in the active pill. */
    tabRows: ExtendedOrganization[];
    enabled: boolean;
    matchesScorecard: (row: ExtendedOrganization) => boolean;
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
        const matched = tabRows.filter((org) => {
            if (!matchesScorecard(org)) return false;
            if (!q) return true;
            return (
                org.organizationName.toLowerCase().includes(q) ||
                Boolean(org.natureOfBusiness?.toLowerCase().includes(q)) ||
                Boolean(org.customerType?.toLowerCase().includes(q)) ||
                Boolean(org.billingCity?.toLowerCase().includes(q)) ||
                Boolean(org.billingState?.toLowerCase().includes(q)) ||
                Boolean(org.billingStreet?.toLowerCase().includes(q)) ||
                Boolean(org.gstNumber?.toLowerCase().includes(q))
            );
        });
        return [...matched].sort((a, b) => {
            const valA = ((a as unknown as Record<string, unknown>)[sortField] || '').toString().toLowerCase();
            const valB = ((b as unknown as Record<string, unknown>)[sortField] || '').toString().toLowerCase();
            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
            return 0;
        });
    }, [enabled, tabRows, matchesScorecard, searchQuery, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
