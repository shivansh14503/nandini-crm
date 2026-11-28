import { useMemo } from 'react';
import type { ExtendedPartnerCompany } from '@/types/partner.types';
import type { PartnerCompanyListPill } from '@/services/partnerCompany.service';
import { assigneeOf, cityOf, countryOf, primaryEmail } from './partnerCompanyDisplay';

const NO_ROWS: ExtendedPartnerCompany[] = [];
const WEEK_MS = 7 * 86400000;

const isRecent = (p: ExtendedPartnerCompany) => Boolean(p.createdAt) && Date.now() - new Date(p.createdAt).getTime() <= WEEK_MS;

/** Sort key per column id; dates sort chronologically, everything else case-insensitively. */
const SORT_VALUE: Record<string, (p: ExtendedPartnerCompany) => string | number> = {
    partnerName: (p) => p.partnerName.toLowerCase(),
    natureOfPartner: (p) => (p.natureOfPartner || '').toLowerCase(),
    officePhone: (p) => p.officePhone || '',
    email: (p) => primaryEmail(p).toLowerCase(),
    city: (p) => cityOf(p).toLowerCase(),
    billingCountry: (p) => countryOf(p).toLowerCase(),
    assignedTo: (p) => assigneeOf(p).toLowerCase(),
    createdAt: (p) => (p.createdAt ? new Date(p.createdAt).getTime() : 0),
};

/** Records in a quick view tab (the browser twin of the server's tab predicates). */
export function partnerCompaniesInTab(rows: ExtendedPartnerCompany[], tab: PartnerCompanyListPill | 'all', currentUsername: string): ExtendedPartnerCompany[] {
    if (tab === 'mine') return currentUsername ? rows.filter((p) => p.assignedTo === currentUsername) : NO_ROWS;
    if (tab === 'recently_added') return rows.filter(isRecent);
    return rows;
}

/** Tab counts over the records left by the Filter dialog. */
export function partnerCompanyTabCounts(rows: ExtendedPartnerCompany[], currentUsername: string): Record<PartnerCompanyListPill, number> {
    return {
        mine: currentUsername ? rows.filter((p) => p.assignedTo === currentUsername).length : 0,
        recently_added: rows.filter(isRecent).length,
    };
}

/**
 * The Partner Companies table inside the global search results: the matched records (a handful, already loaded)
 * narrowed by the tab and card, searched, sorted and paged in the browser. The list itself does all of this on the
 * server (POST /api/partner-companies/query).
 */
export function usePartnerCompaniesSearchResults({
    tabRows,
    enabled,
    matchesCard,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog, in the active tab. */
    tabRows: ExtendedPartnerCompany[];
    enabled: boolean;
    /** The active scorecard card's test. */
    matchesCard: (row: ExtendedPartnerCompany) => boolean;
    searchQuery: string;
    sortField: string;
    sortOrder: 'asc' | 'desc';
    /** Zero-based. */
    page: number;
    rowsPerPage: number;
}) {
    const sortedRows = useMemo(() => {
        if (!enabled) return NO_ROWS;
        let result = tabRows.filter(matchesCard);
        const q = searchQuery.trim().toLowerCase();
        if (q) {
            result = result.filter((p) =>
                [p.partnerName, p.natureOfPartner, p.officePhone, primaryEmail(p), cityOf(p), countryOf(p), assigneeOf(p), p.principalCompany].some((v) =>
                    (v || '').toLowerCase().includes(q)
                )
            );
        }
        const sortValue = SORT_VALUE[sortField];
        if (sortValue) {
            const dir = sortOrder === 'asc' ? 1 : -1;
            result = [...result].sort((a, b) => {
                const x = sortValue(a);
                const y = sortValue(b);
                return x < y ? -dir : x > y ? dir : 0;
            });
        }
        return result;
    }, [enabled, tabRows, matchesCard, searchQuery, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
