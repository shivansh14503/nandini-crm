import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ApiClientError } from '@/services/apiClient';
import { bulkUpdateService, massActionsService } from '@/services/massActions.service';
import {
    isMassActionActive,
    type MassActionDto,
    type MassActionModule,
    type MassCriteria,
    type StartBulkUpdateBody,
    type StartMassActionBody,
} from '@/types/massActions.types';

/** Admin › Mass Update (DAT-03): React Query hooks over /api/admin/mass-actions. */

export const MASS_ACTIONS_KEY = ['mass-actions'] as const;
const historyKey = (limit: number) => [...MASS_ACTIONS_KEY, 'list', limit] as const;
const runKey = (id: string | null) => [...MASS_ACTIONS_KEY, 'run', id] as const;

/** A run's progress is polled this often while it is queued or running (like the audit export). */
export const MASS_ACTION_POLL_MS = 1500;
/** The history refreshes this often while one of its runs is still going. */
const HISTORY_POLL_MS = 5000;

/** The owner label and the mass-settable fields of a module. */
export function useMassFields(module: MassActionModule | null) {
    return useQuery({
        queryKey: [...MASS_ACTIONS_KEY, 'fields', module],
        queryFn: () => massActionsService.fields(module!),
        enabled: Boolean(module),
        staleTime: 60 * 1000,
    });
}

/** The matching total and first 10 records for criteria (pass them debounced). Keeps the last answer while counting. */
export function useMassPreview(module: MassActionModule | null, criteria: MassCriteria, enabled = true) {
    return useQuery({
        queryKey: [...MASS_ACTIONS_KEY, 'preview', module, criteria.conditions],
        queryFn: ({ signal }) => massActionsService.preview(module!, criteria, signal),
        enabled: enabled && Boolean(module),
        placeholderData: (previous, query) => (query?.queryKey[2] === module ? previous : undefined),
        staleTime: 15 * 1000,
    });
}

/**
 * Polling stops on an error that won't go away (no access any more, run gone), not on a failed refresh: a deploy
 * restarting the API mid-run must not freeze the progress card.
 */
const failed = (q: { state: { error: unknown } }) =>
    q.state.error instanceof ApiClientError && (q.state.error.status === 403 || q.state.error.status === 404);

/** Recent runs (all admins), newest first; refreshes while one is still going. */
export function useMassActionHistory(limit = 20) {
    return useQuery({
        queryKey: historyKey(limit),
        queryFn: () => massActionsService.list(limit),
        placeholderData: keepPreviousData,
        refetchInterval: (q) => (!failed(q) && q.state.data?.some(isMassActionActive) ? HISTORY_POLL_MS : false),
    });
}

/** One run with its details; polled every 1.5 s until it has finished one way or the other, or can't be loaded. */
export function useMassAction(id: string | null) {
    return useQuery({
        queryKey: runKey(id),
        queryFn: () => massActionsService.get(id!),
        enabled: Boolean(id),
        refetchInterval: (q) => (failed(q) || (q.state.data && !isMassActionActive(q.state.data)) ? false : MASS_ACTION_POLL_MS),
    });
}

export function useStartMassAction() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (body: StartMassActionBody) => massActionsService.start(body),
        onSuccess: (run) => {
            queryClient.setQueryData(runKey(run.id), run);
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: [...MASS_ACTIONS_KEY, 'list'] }),
    });
}

export function useCancelMassAction() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => massActionsService.cancel(id),
        onSuccess: (run: MassActionDto) => {
            // Keep the details the poll already has; the cancel answer may carry none.
            queryClient.setQueryData<MassActionDto>(runKey(run.id), (old) => ({ ...run, details: run.details?.length ? run.details : (old?.details ?? []) }));
        },
        onSettled: () => queryClient.invalidateQueries({ queryKey: [...MASS_ACTIONS_KEY, 'list'] }),
    });
}

// ─── A list's Bulk update (CRM-467) ───────────────────────────────────────────

const bulkRunKey = (id: string | null) => [...MASS_ACTIONS_KEY, 'bulk-run', id] as const;

/** The Bulk update dialog's fields for a module (also read by Form Builder › Bulk Actions). */
export function useBulkFields(module: MassActionModule | null, enabled = true) {
    return useQuery({
        queryKey: [...MASS_ACTIONS_KEY, 'bulk-fields', module],
        queryFn: () => bulkUpdateService.fields(module!),
        enabled: enabled && Boolean(module),
        staleTime: 60 * 1000,
    });
}

export function useStartBulkUpdate() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (body: StartBulkUpdateBody) => bulkUpdateService.start(body),
        onSuccess: (run) => queryClient.setQueryData(bulkRunKey(run.id), run),
    });
}

/** The user's own bulk update, polled every 1.5 s until it has ended (or can't be loaded). */
export function useBulkRun(id: string | null) {
    return useQuery({
        queryKey: bulkRunKey(id),
        queryFn: () => bulkUpdateService.get(id!),
        enabled: Boolean(id),
        refetchInterval: (q) => (failed(q) || (q.state.data && !isMassActionActive(q.state.data)) ? false : MASS_ACTION_POLL_MS),
    });
}

export function useCancelBulkRun() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => bulkUpdateService.cancel(id),
        onSuccess: (run: MassActionDto) =>
            queryClient.setQueryData<MassActionDto>(bulkRunKey(run.id), (old) => ({ ...run, details: run.details?.length ? run.details : (old?.details ?? []) })),
    });
}

/**
 * "Undo this bulk update" (CRM-469): starts the undo run of a run (`admin`: any run, through Admin › Data's route;
 * else the user's own bulk update) and returns it, so the caller can follow it.
 */
export function useUndoMassRun(admin: boolean) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => (admin ? massActionsService.undo(id) : bulkUpdateService.undo(id)),
        onSuccess: (run) => queryClient.setQueryData(admin ? runKey(run.id) : bulkRunKey(run.id), run),
        onSettled: () => queryClient.invalidateQueries({ queryKey: MASS_ACTIONS_KEY }),
    });
}
