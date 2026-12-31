'use client';

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { DataTablePaginationProps } from './types';

/** Page sizes the pagination bar offers when the view doesn't set its own (DataTablePagination's default). */
export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100];

const STORAGE_PREFIX = 'crm_rows_per_page_';

function readStoredChoice(tableId: string | undefined): number | null {
    if (!tableId || typeof window === 'undefined') return null;
    try {
        const value = Number(window.localStorage.getItem(`${STORAGE_PREFIX}${tableId}`));
        return Number.isFinite(value) && value > 0 ? value : null;
    } catch {
        return null;
    }
}

function writeStoredChoice(tableId: string | undefined, size: number) {
    if (!tableId || typeof window === 'undefined') return;
    try {
        window.localStorage.setItem(`${STORAGE_PREFIX}${tableId}`, String(size));
    } catch {
        // Storage blocked (private mode): the choice still holds for this visit.
    }
}

/**
 * The smallest offered page size that shows every record (50 records → 50), or the largest size when there are
 * more records than that.
 */
export function pickAutoPageSize(totalCount: number, options: readonly number[]): number {
    const sorted = [...options].sort((a, b) => a - b);
    return sorted.find((size) => size >= totalCount) ?? sorted[sorted.length - 1];
}

/**
 * A list's rows-per-page state, right from its first request: the size the user picked for this table (`tableId`,
 * the one the list gives its view), or the largest size offered while the size is automatic. A list opened at a
 * smaller size asked for its rows twice: that page, then the automatic size once the count was known.
 */
export function useListPageSize(tableId: string, options: readonly number[] = DEFAULT_PAGE_SIZE_OPTIONS) {
    return useState(() => {
        const stored = readStoredChoice(tableId);
        return stored !== null && options.includes(stored) ? stored : Math.max(...options);
    });
}

/**
 * Rows per page that grows with the list: until the user picks a size in the rows-per-page selector, the selector
 * shows the smallest page size that fits all the list's (filtered) records, capped at the largest size offered. A
 * size the user picks is kept per table (`tableId`, in localStorage) and is never overridden.
 *
 * While the size is automatic the list itself reads its largest page (`useListPageSize`): that page holds exactly
 * the rows any automatic size shows (all of them, or the first page of the largest size), so the size shown can
 * follow the count without another request.
 *
 * Returns the config to render, whose `onRowsPerPageChange` records the user's choice.
 */
export function useAutoPageSize(
    tableId: string | undefined,
    config: DataTablePaginationProps | null,
    loading?: boolean
): DataTablePaginationProps | null {
    const [choice, setChoice] = useState<number | null>(() => readStoredChoice(tableId));
    const options = config?.pageSizeOptions ?? DEFAULT_PAGE_SIZE_OPTIONS;
    // A saved size the list no longer offers is ignored (back to automatic).
    const userSize = choice !== null && options.includes(choice) ? choice : null;
    const largestSize = Math.max(...options);
    const total = config?.totalCount ?? 0;

    const rowsPerPage = config?.rowsPerPage;
    const onRowsPerPageChange = config?.onRowsPerPageChange;
    const userSizeApplied = useRef(false);
    useLayoutEffect(() => {
        if (rowsPerPage === undefined || !onRowsPerPageChange) return;
        if (userSize !== null) {
            // Applied once when the list opens; later changes (e.g. the jump after an import) are left alone.
            if (userSizeApplied.current) return;
            userSizeApplied.current = true;
            if (rowsPerPage !== userSize) onRowsPerPageChange(userSize);
            return;
        }
        // Automatic: a list that opened at another size (not through useListPageSize) moves to the largest page.
        if (rowsPerPage !== largestSize) onRowsPerPageChange(largestSize);
        // onRowsPerPageChange is a fresh arrow each render in the views; it is only called, never tracked.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [userSize, largestSize, rowsPerPage]);

    const handleUserChange = useCallback(
        (size: number) => {
            userSizeApplied.current = true;
            setChoice(size);
            writeStoredChoice(tableId, size);
            onRowsPerPageChange?.(size);
        },
        [tableId, onRowsPerPageChange]
    );

    // While the first load runs the count is not known yet: the selector shows the size being read until it is.
    const shownSize = userSize === null && !loading ? pickAutoPageSize(total, options) : rowsPerPage;
    return useMemo(
        () => (config && shownSize !== undefined ? { ...config, rowsPerPage: shownSize, onRowsPerPageChange: handleUserChange } : null),
        [config, shownSize, handleUserChange]
    );
}
