import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
    developmentProjectService,
    type DevelopmentProjectListQuery,
    type DevelopmentProjectListSummaryQuery,
} from '@/services/developmentProject.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const projectHooks = createEntityHooks(queryKeys['development-projects'], developmentProjectService);

export const useDevelopmentProject = projectHooks.useDetail;
export const useDeleteDevelopmentProject = projectHooks.useDelete;
export const useBulkDeleteDevelopmentProjects = projectHooks.useBulkDelete;

/**
 * One page of the Development Projects list from the server (filters, pill, card, search and sort run in SQL). Keeps
 * the previous page on screen while the next one loads. Under `development-projects › list`, so every write refreshes it.
 */
export function useDevelopmentProjectListPage(body: DevelopmentProjectListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys['development-projects'].lists(), developmentProjectService, body, { ...options, byDay: true });
}

/** Pill and card counts of the Development Projects list. */
export function useDevelopmentProjectListSummary(body: DevelopmentProjectListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys['development-projects'].lists(), developmentProjectService, body, options);
}

/** The Developer picker's people (active users whose role has Send versions). */
export function useDevelopers(enabled = true) {
    return useQuery({
        queryKey: [...queryKeys['development-projects'].all, 'developers'],
        queryFn: developmentProjectService.developers,
        enabled,
        staleTime: 60_000,
    });
}

// ── The version loop ─────────────────────────────────────────────────────────

const versionsKey = (id: string) => [...queryKeys['development-projects'].detail(id), 'versions'] as const;
const commentsKey = (id: string) => [...queryKeys['development-projects'].detail(id), 'comments'] as const;
const timelineKey = (id: string) => [...queryKeys['development-projects'].detail(id), 'timeline'] as const;

/** A project's versions, newest first (the Versions tab). */
export function useDevProjectVersions(id: string | undefined) {
    return useQuery({ queryKey: versionsKey(id ?? ''), queryFn: () => developmentProjectService.versions(id!), enabled: Boolean(id) });
}

/** A project's Discussion tab, oldest first. */
export function useDevProjectComments(id: string | undefined) {
    return useQuery({ queryKey: commentsKey(id ?? ''), queryFn: () => developmentProjectService.comments(id!), enabled: Boolean(id) });
}

/**
 * A project's Timeline tab, newest first. Keyed on the project's `updatedAt` too, so a save or action anywhere (the
 * form, another tab) shows on it.
 */
export function useDevProjectTimeline(id: string | undefined, updatedAt: string) {
    return useQuery({ queryKey: [...timelineKey(id ?? ''), updatedAt], queryFn: () => developmentProjectService.timeline(id!), enabled: Boolean(id) });
}

/**
 * Runs a version loop action (send / test a version, start, deploy, hold, resume, cancel, a message). The service puts
 * the updated project in the caches; this refreshes the project's versions, messages and timeline too.
 */
export function useDevProjectAction<A>(id: string, run: (args: A) => Promise<unknown>) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: run,
        onSettled: () =>
            Promise.all([
                queryClient.invalidateQueries({ queryKey: versionsKey(id) }),
                queryClient.invalidateQueries({ queryKey: commentsKey(id) }),
                queryClient.invalidateQueries({ queryKey: timelineKey(id) }),
            ]),
    });
}
