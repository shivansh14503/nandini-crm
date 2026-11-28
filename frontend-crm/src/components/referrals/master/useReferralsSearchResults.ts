import { useMemo } from 'react';
import type { Referral } from '@/types/referral.types';

const NO_ROWS: Referral[] = [];

/**
 * The Referrals table inside the global search results: the matched records (a handful, already loaded) narrowed by
 * the pill and scorecard card, searched, sorted and paged in the browser. The Referrals list itself does all of this
 * on the server (POST /api/referrals/query).
 */
export function useReferralsSearchResults({
    rows,
    enabled,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog, the pill and the scorecard card. */
    rows: Referral[];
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
            ? rows.filter((r) =>
                  [r.name, r.companyName, r.mobile, r.officePhone, r.designation, r.status, ...(r.emailAddress ?? []).map((e) => e.email)].some((v) =>
                      (v || '').toLowerCase().includes(q)
                  )
              )
            : rows;
        if (!sortField) return matched;
        return [...matched].sort((a, b) => {
            const pick = (r: Referral) =>
                sortField === 'email' ? (r.emailAddress?.[0]?.email ?? '') : String((r as unknown as Record<string, unknown>)[sortField] ?? '');
            const valA = pick(a).toLowerCase();
            const valB = pick(b).toLowerCase();
            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
            return 0;
        });
    }, [enabled, rows, searchQuery, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
