import { useMemo } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import type { Product } from '@/types/product.types';

const NO_ROWS: Product[] = [];

/**
 * The Products table inside the global search results: the matched records (a handful, already loaded) searched,
 * sorted and paged in the browser. The Products list itself does all of this on the server (POST /api/products/query).
 */
export function useProductsSearchResults({
    rows,
    enabled,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog. */
    rows: Product[];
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
            ? rows.filter(
                  (p) =>
                      p.productName.toLowerCase().includes(q) ||
                      (p.productCategory || '').toLowerCase().includes(q) ||
                      (p.manufacturer || '').toLowerCase().includes(q) ||
                      (p.hsnCode || '').toLowerCase().includes(q) ||
                      (showNumber('product') && p.productCode.toLowerCase().includes(q))
              )
            : rows;
        return [...matched].sort((a, b) => {
            const valA = ((a as unknown as Record<string, unknown>)[sortField] || '').toString().toLowerCase();
            const valB = ((b as unknown as Record<string, unknown>)[sortField] || '').toString().toLowerCase();
            if (valA < valB) return sortOrder === 'asc' ? -1 : 1;
            if (valA > valB) return sortOrder === 'asc' ? 1 : -1;
            return 0;
        });
    }, [enabled, rows, searchQuery, showNumber, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
