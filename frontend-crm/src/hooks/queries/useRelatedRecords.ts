import { useEffect } from 'react';
import { keepPreviousData, useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { subscribeCrmUpdates } from '@/services/crmSync';
import { relatedService, type ProductRef, type RelatedEntityType, type RelatedModuleKey, type RelatedPageParams } from '@/services/related.service';
import { queryKeys } from './queryKeys';

/** Records whose related queries refetch at the next flush (one refetch per record, however many hooks watch it). */
const pendingRefresh = new Map<string, () => void>();

/** Refetches a record's related queries whenever any CRM record is written (here or in another tab). */
function useRefreshOnCrmWrites(entityType: RelatedEntityType, id: string | null | undefined) {
    const queryClient = useQueryClient();
    useEffect(() => {
        if (!id) return;
        const key = `${entityType}:${id}`;
        return subscribeCrmUpdates(() => {
            if (pendingRefresh.size === 0) {
                queueMicrotask(() => {
                    const refreshes = [...pendingRefresh.values()];
                    pendingRefresh.clear();
                    refreshes.forEach((refresh) => refresh());
                });
            }
            pendingRefresh.set(key, () => void queryClient.invalidateQueries({ queryKey: queryKeys.related.record(entityType, id) }));
        });
    }, [queryClient, entityType, id]);
}

/**
 * Counts and first rows of every module a record's Related tab lists (`GET /api/related/:entityType/:id`), each
 * within the user's View scope (`allowed: false` for a module the role can't view). Pass `rows: 0` for counts only,
 * `modules` to ask for some modules only. Refreshes on any CRM write.
 *
 * ```ts
 * const { data } = useRelatedRecords('organization', org.id, { rows: 10 });
 * data?.modules.contacts?.count;
 * ```
 */
export function useRelatedRecords(
    entityType: RelatedEntityType,
    id: string | null | undefined,
    options: { modules?: readonly RelatedModuleKey[]; rows?: number; enabled?: boolean } = {}
) {
    const { modules, rows, enabled = true } = options;
    useRefreshOnCrmWrites(entityType, id);
    const params = { modules: modules ? [...modules].sort() : undefined, rows };
    return useQuery({
        queryKey: queryKeys.related.summary(entityType, id ?? '', params),
        queryFn: ({ signal }) => relatedService.summary(entityType, id!, params, signal),
        enabled: enabled && Boolean(id),
        placeholderData: keepPreviousData,
    });
}

/**
 * One page of one related module (`GET /api/related/:entityType/:id/:module`), with that module's search box and
 * sort keys; keeps the previous page on screen while the next loads. Refreshes on any CRM write.
 */
export function useRelatedPage<Row = Record<string, unknown>>(
    entityType: RelatedEntityType,
    id: string | null | undefined,
    module: RelatedModuleKey,
    params: RelatedPageParams = {},
    options: { enabled?: boolean } = {}
) {
    useRefreshOnCrmWrites(entityType, id);
    return useQuery({
        queryKey: queryKeys.related.page(entityType, id ?? '', module, params),
        queryFn: ({ signal }) => relatedService.page<Row>(entityType, id!, module, params, signal),
        enabled: (options.enabled ?? true) && Boolean(id),
        placeholderData: keepPreviousData,
    });
}

/** An organization's opportunities for one product, page after page (CRM-764). Refreshes on any CRM write. */
export function useProductOpportunities(organizationId: string, { productId, productName }: ProductRef) {
    useRefreshOnCrmWrites('organization', organizationId);
    return useInfiniteQuery({
        queryKey: queryKeys.related.productOpportunities(organizationId, { productId, productName }),
        queryFn: ({ pageParam, signal }) => relatedService.productOpportunities(organizationId, { productId, productName }, pageParam, signal),
        initialPageParam: 1,
        getNextPageParam: (last) => (last.page * last.limit < last.count ? last.page + 1 : undefined),
        retry: 1,
        staleTime: 30_000,
    });
}
