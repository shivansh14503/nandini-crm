import { useInfiniteQuery } from '@tanstack/react-query';
import { exportHistoryService, type ExportHistoryFilters } from '@/services/exportHistory.service';

/** Admin › Data › Export history (DAT-05): newest first, a page at a time ("Load more"), read again on every visit. */
export const EXPORT_HISTORY_KEY = ['export-history'] as const;

export function useExportHistory(filters: ExportHistoryFilters) {
    return useInfiniteQuery({
        queryKey: [...EXPORT_HISTORY_KEY, filters.module ?? null, filters.user ?? null, filters.from ?? null, filters.to ?? null, Boolean(filters.truncated)],
        queryFn: ({ pageParam }) => exportHistoryService.list(filters, pageParam),
        initialPageParam: null as string | null,
        getNextPageParam: (last) => last.nextCursor,
        refetchOnMount: 'always',
        retry: 1,
    });
}
