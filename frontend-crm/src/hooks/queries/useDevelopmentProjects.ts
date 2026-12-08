import { useQuery } from '@tanstack/react-query';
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
    return useServerListPage(queryKeys['development-projects'].lists(), developmentProjectService, body, options);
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
