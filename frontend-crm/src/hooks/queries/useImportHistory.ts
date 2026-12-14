import { useEffect } from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@/services/apiClient';
import { importHistoryService } from '@/services/importHistory.service';
import { onImportFinished } from '@/services/importTracker';
import { isImportRunActive, isImportUndoActive, type ImportHistoryFilters, type ImportHistoryPage, type ImportRunDto } from '@/types/importHistory.types';

/**
 * Admin › Data › Import history (DAT-04, Jira CRM-261): React Query hooks over /api/admin/imports. The list is read
 * again each time the page opens and when an import in this tab finishes, then every 5 s while one of its imports (or
 * undos) is still going, else every 30 s (imports other people start); one open run every 1.5 s.
 */

export const IMPORT_HISTORY_KEY = ['import-history'] as const;
const listKey = (filters: ImportHistoryFilters) =>
    [...IMPORT_HISTORY_KEY, 'list', filters.entity ?? null, filters.requestedBy ?? null, filters.status ?? null] as const;
/** `own`: read through the importer's own route (CRM-475); the two are cached apart (they answer different users). */
export const importRunKey = (id: string | null, own = false) => [...IMPORT_HISTORY_KEY, own ? 'own-run' : 'run', id] as const;

const HISTORY_POLL_MS = 5000;
const HISTORY_IDLE_POLL_MS = 30_000;
const RUN_POLL_MS = 1500;

/**
 * Polling stops on an error that won't go away (no access any more, run gone), not on a failed refresh: a deploy
 * restarting the API mid-import must not freeze the list (like useMassActions).
 */
const lost = (error: unknown) => error instanceof ApiClientError && (error.status === 403 || error.status === 404);

const stillGoing = (run: ImportRunDto) => isImportRunActive(run) || isImportUndoActive(run);

/**
 * Imports newest first, a page at a time ("Load more"). Never served from a cache older than the page: an import just
 * started ("Open in Import History" from the wizard) must be in it.
 */
export function useImportHistory(filters: ImportHistoryFilters) {
    const queryClient = useQueryClient();
    // An import of this tab that ends while the page is open shows its outcome at once.
    useEffect(() => onImportFinished(() => void queryClient.invalidateQueries({ queryKey: IMPORT_HISTORY_KEY })), [queryClient]);
    return useInfiniteQuery({
        queryKey: listKey(filters),
        queryFn: ({ pageParam, signal }) => importHistoryService.list(filters, pageParam, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: ImportHistoryPage) => last.nextCursor,
        staleTime: 0,
        refetchOnMount: 'always',
        refetchOnWindowFocus: true,
        refetchInterval: (q) => {
            if (lost(q.state.error)) return false;
            return q.state.data?.pages.some((p) => p.items.some(stillGoing)) ? HISTORY_POLL_MS : HISTORY_IDLE_POLL_MS;
        },
    });
}

/**
 * The signed-in user's own imports (CRM-475, the import window's "Your imports"), newest first, a page at a time; read
 * fresh each time it opens, then every 5 s while one of them (or its undo) is still going.
 */
export function useOwnImports(entity: ImportHistoryFilters['entity'] | null, enabled = true) {
    return useInfiniteQuery({
        queryKey: [...IMPORT_HISTORY_KEY, 'own', entity ?? null] as const,
        queryFn: ({ pageParam, signal }) => importHistoryService.listOwn(entity, pageParam, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: ImportHistoryPage) => last.nextCursor,
        enabled,
        staleTime: 0,
        refetchOnMount: 'always',
        refetchInterval: (q) => {
            if (lost(q.state.error)) return false;
            return q.state.data?.pages.some((p) => p.items.some(stillGoing)) ? HISTORY_POLL_MS : false;
        },
    });
}

/** One import with its details; polled until it (and any undo) has finished, or can't be loaded. `own`: the importer's route. */
export function useImportRun(id: string | null, own = false) {
    return useQuery({
        queryKey: importRunKey(id, own),
        queryFn: ({ signal }) => importHistoryService.get(id!, signal, own),
        enabled: Boolean(id),
        retry: (count, error) => !lost(error) && count < 2,
        refetchInterval: (q) => (lost(q.state.error) || (q.state.data && !stillGoing(q.state.data)) ? false : RUN_POLL_MS),
    });
}

export const importUndoPlanKey = (id: string | null, own = false) => [...IMPORT_HISTORY_KEY, own ? 'own-undo-plan' : 'undo-plan', id] as const;

/**
 * "Undo this import" plan (PR D): read fresh each time the dialog opens (records change), never retried on a refusal
 * (409) or missing rights (403).
 */
export function useImportUndoPlan(id: string | null, enabled = true, own = false) {
    return useQuery({
        queryKey: importUndoPlanKey(id, own),
        queryFn: ({ signal }) => importHistoryService.undoPlan(id!, signal, own),
        enabled: Boolean(id) && enabled,
        staleTime: 0,
        gcTime: 0,
        refetchOnWindowFocus: false,
        retry: (count, error) => !(error instanceof ApiClientError && error.status !== undefined && error.status < 500) && count < 2,
    });
}
