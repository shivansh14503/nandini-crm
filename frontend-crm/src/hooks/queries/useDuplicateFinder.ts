import { useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { duplicateService } from '@/services/duplicate.service';
import type { DismissDuplicatesBody, DuplicateDismissalsPage, DuplicateGroupsPage, FinderModule } from '@/types/duplicates.types';

/**
 * Duplicate finder (DAT-02 PR 1, Jira CRM-260): React Query hooks over /api/duplicates/finder-rules, /groups and
 * /dismissals, used only by Admin › Data › Duplicates. The answers depend on dismissals, so they are kept briefly and
 * every dismissal refreshes them all.
 */

export const DUPLICATE_FINDER_KEY = ['duplicate-finder'] as const;
const rulesKey = (module: FinderModule) => [...DUPLICATE_FINDER_KEY, 'rules', module] as const;
export const duplicateGroupsKey = (module: FinderModule, ruleId: string | null) => [...DUPLICATE_FINDER_KEY, 'groups', module, ruleId] as const;
const dismissalsKey = (module: FinderModule) => [...DUPLICATE_FINDER_KEY, 'dismissals', module] as const;

/** Groups per page (the API allows 1–50). */
export const DUPLICATE_GROUPS_PAGE_SIZE = 25;

/** The module's rules, which of them can group records, and the phone backfill hint. */
export function useFinderRules(module: FinderModule) {
    return useQuery({
        queryKey: rulesKey(module),
        queryFn: ({ signal }) => duplicateService.finderRules(module, signal),
        staleTime: 60 * 1000,
    });
}

/** Pages of duplicate groups under one rule; "Load more" fetches the next page while `nextCursor` is set. */
export function useDuplicateGroups(module: FinderModule, ruleId: string | null) {
    return useInfiniteQuery({
        queryKey: duplicateGroupsKey(module, ruleId),
        queryFn: ({ pageParam, signal }) =>
            duplicateService.groups({ module, ruleId: ruleId!, limit: DUPLICATE_GROUPS_PAGE_SIZE, ...(pageParam ? { cursor: pageParam } : {}) }, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: DuplicateGroupsPage) => last.nextCursor,
        enabled: Boolean(ruleId),
        staleTime: 30 * 1000,
    });
}

/** What was marked "Not duplicates" or ignored in a module (Data admins), newest first. */
export function useDuplicateDismissals(module: FinderModule, enabled = true) {
    return useInfiniteQuery({
        queryKey: dismissalsKey(module),
        queryFn: ({ pageParam, signal }) => duplicateService.dismissals(module, pageParam, signal),
        initialPageParam: null as string | null,
        getNextPageParam: (last: DuplicateDismissalsPage) => last.nextCursor,
        enabled,
    });
}

/**
 * "Not duplicates" / "Ignore this value". Pass `groupKey` (with `ruleId`) only when the server is sure to hide that
 * group (an ignored value, or a Not duplicates mark covering every member): it is dropped from the loaded finder pages
 * at once, so "Load more" keeps its place. Without it the rule's pages refetch, so a group that keeps members the admin
 * can't open stays with its true state. Everything else of the finder refreshes.
 */
export function useDismissDuplicates() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (vars: { body: DismissDuplicatesBody; ruleId?: string; groupKey?: string }) => duplicateService.dismiss(vars.body),
        onSuccess: (_created, { body, ruleId, groupKey }) => {
            const dropped = Boolean(ruleId) && groupKey !== undefined;
            if (ruleId && groupKey !== undefined) {
                queryClient.setQueryData<InfiniteData<DuplicateGroupsPage, string | null>>(duplicateGroupsKey(body.module, ruleId), (data) =>
                    data
                        ? {
                              ...data,
                              pages: data.pages.map((page) => {
                                  const groups = page.groups.filter((g) => g.key !== groupKey);
                                  return groups.length === page.groups.length ? page : { ...page, groups, hiddenByDismissal: page.hiddenByDismissal + 1 };
                              }),
                          }
                        : data,
                );
            }
            // Other rules' groups and the Dismissed tab (and this rule's pages when nothing was dropped): refetched.
            void queryClient.invalidateQueries({
                queryKey: DUPLICATE_FINDER_KEY,
                predicate: (q) => !(dropped && q.queryKey[1] === 'groups' && q.queryKey[2] === body.module && q.queryKey[3] === ruleId),
            });
        },
    });
}

/** "Undo dismissal": the pair or value shows up as possible duplicates again. */
export function useUndismissDuplicates() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => duplicateService.undismiss(id),
        onSettled: () => queryClient.invalidateQueries({ queryKey: DUPLICATE_FINDER_KEY }),
    });
}
