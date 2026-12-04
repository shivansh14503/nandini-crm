import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@/services/apiClient';
import { notifyCrmUpdate } from '@/services/crmSync';
import { recordMergeService } from '@/services/recordMerge.service';
import { isMergeActive, type MergeModule, type MergeRelatedCount, type RecordMergeHistoryPage, type RecordMergeMovesPage } from '@/types/recordMerge.types';
import { DUPLICATE_FINDER_KEY } from './useDuplicateFinder';

/**
 * Record merge (DAT-02 PR 3, Jira CRM-260): React Query hooks over /api/record-merge, used only by Admin › Data ›
 * Duplicates (the compare-and-merge dialog, the merge History tab) and the Audit Log (Undo merge). Previews and undo
 * plans are never cached: they carry the records' versions.
 */

export const RECORD_MERGE_KEY = ['record-merge'] as const;
const historyKey = (module: MergeModule) => [...RECORD_MERGE_KEY, 'history', module] as const;
export const recordMergeRunKey = (mergeId: string | null) => [...RECORD_MERGE_KEY, 'run', mergeId] as const;

/** Polling of a merge (or undo) running in the background. */
const RUN_POLL_MS = 1500;
const HISTORY_POLL_MS = 4000;

/** Polling stops on an error that won't go away (no access, merge gone), not on a failed refresh. */
const lost = (error: unknown) => error instanceof ApiClientError && (error.status === 403 || error.status === 404);

/** The two records side by side; `survivorId` / `loserId` null while the dialog is closed. */
export function useMergePreview(module: MergeModule, survivorId: string | null, loserId: string | null) {
    return useQuery({
        queryKey: [...RECORD_MERGE_KEY, 'preview', module, survivorId, loserId] as const,
        queryFn: ({ signal }) => recordMergeService.preview({ module, survivorId: survivorId!, loserId: loserId! }, signal),
        enabled: Boolean(survivorId && loserId),
        staleTime: 0,
        gcTime: 0,
        retry: false,
    });
}

/** One merge, polled while it runs (merging or undoing) in the background. */
export function useRecordMergeRun(mergeId: string | null) {
    return useQuery({
        queryKey: recordMergeRunKey(mergeId),
        queryFn: ({ signal }) => recordMergeService.get(mergeId!, signal),
        enabled: Boolean(mergeId),
        refetchInterval: (q) => (lost(q.state.error) || (q.state.data && !isMergeActive(q.state.data.status)) ? false : RUN_POLL_MS),
    });
}

/** Merges of a module, newest first; refreshes while one of the loaded merges is still running. */
export function useRecordMergeHistory(module: MergeModule) {
    return useInfiniteQuery({
        queryKey: historyKey(module),
        queryFn: ({ pageParam, signal }) => recordMergeService.history({ module, cursor: pageParam }, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: RecordMergeHistoryPage) => last.nextCursor,
        refetchInterval: (q) =>
            !lost(q.state.error) && q.state.data?.pages.some((p) => p.items.some((m) => isMergeActive(m.status))) ? HISTORY_POLL_MS : false,
    });
}

/** The rows a merge changed (its manifest), loaded page by page once `enabled`. */
export function useRecordMergeMoves(mergeId: string, enabled: boolean) {
    return useInfiniteQuery({
        queryKey: [...RECORD_MERGE_KEY, 'moves', mergeId] as const,
        queryFn: ({ pageParam, signal }) => recordMergeService.moves(mergeId, pageParam, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: RecordMergeMovesPage) => last.nextCursor,
        enabled,
    });
}

/** What an undo would put back; refused (409) when the merge can't be undone. */
export function useMergeUndoPlan(mergeId: string | null) {
    return useQuery({
        queryKey: [...RECORD_MERGE_KEY, 'undo-plan', mergeId] as const,
        queryFn: ({ signal }) => recordMergeService.undoPlan(mergeId!, signal),
        enabled: Boolean(mergeId),
        staleTime: 0,
        gcTime: 0,
        retry: false,
    });
}

/** The CRM endpoint of each table a merge moves rows of (`Opportunity.organizationId` → /api/opportunities). */
const TABLE_ENDPOINTS: Record<string, string> = {
    Lead: '/api/leads',
    Contact: '/api/contacts',
    Organization: '/api/organizations',
    Opportunity: '/api/opportunities',
    Quotation: '/api/quotations',
    Ticket: '/api/tickets',
    Contract: '/api/contracts',
    Activity: '/api/activities',
    ActivityAttendee: '/api/activities',
    ActivitySeries: '/api/activities',
    BookingLink: '/api/booking-links',
    BookingLinkBooking: '/api/booking-links',
};

/**
 * Tells every screen of the touched modules that records changed: the merged module (both records) and every module
 * whose rows moved. Also refreshes the duplicate finder and the merge history.
 */
export function useAfterMergeChange() {
    const queryClient = useQueryClient();
    return (module: MergeModule, ids: string[], moved: MergeRelatedCount[] | Record<string, number> | null | undefined) => {
        for (const id of ids) notifyCrmUpdate(`/api/${module}`, id);
        const tables = Array.isArray(moved)
            ? moved.filter((r) => r.count > 0).map((r) => r.relation)
            : Object.entries(moved ?? {})
                  .filter(([, n]) => n > 0)
                  .map(([relation]) => relation);
        const endpoints = new Set(tables.map((relation) => TABLE_ENDPOINTS[relation.split('.')[0]]).filter((e): e is string => Boolean(e) && e !== `/api/${module}`));
        for (const endpoint of endpoints) notifyCrmUpdate(endpoint);
        void queryClient.invalidateQueries({ queryKey: DUPLICATE_FINDER_KEY });
        void queryClient.invalidateQueries({ queryKey: RECORD_MERGE_KEY });
    };
}

/** Resumes a background merge (`failed`) or undo (`undo_failed`) that stopped. */
export function useRetryMerge() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (mergeId: string) => recordMergeService.retry(mergeId),
        onSettled: (_run, _err, mergeId) => {
            void queryClient.invalidateQueries({ queryKey: recordMergeRunKey(mergeId) });
            void queryClient.invalidateQueries({ queryKey: [...RECORD_MERGE_KEY, 'history'] });
        },
    });
}
