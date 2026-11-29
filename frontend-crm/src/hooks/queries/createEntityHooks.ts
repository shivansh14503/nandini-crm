import { experimental_streamedQuery as streamedQuery, keepPreviousData, useMutation, useQuery, useQueryClient, type QueryClient, type UseQueryOptions } from '@tanstack/react-query';
import type { CrudService } from '@/services/base.service';
import type { PaginatedResponse, PaginationParams } from '@/types/api.types';
import type { EntityQueryKeys } from './queryKeys';
import { findCachedListRow } from './recordCache';

export interface DetailQueryOptions {
    /**
     * Shows the record's row from a cached list of the module (`isPlaceholderData`) until the record loads, so a record
     * opened from a list draws at once. The row may be lean (no line items on opportunity / quotation lists): forms
     * wait for the record itself (`!isPlaceholderData`) before showing line items or saving (useRecordFormSync).
     */
    placeholderFromList?: boolean;
}

/**
 * Builds list/detail queries and create/update/delete mutations for a CRUD service. The service's writes broadcast
 * `notifyCrmUpdate`, which refreshes the entity's cache here and in other tabs (QueryProvider › applyCrmUpdate), so
 * the mutations don't invalidate anything themselves.
 */
export function createEntityHooks<T, CreateDto, UpdateDto>(
    keys: EntityQueryKeys,
    service: CrudService<T, CreateDto, UpdateDto>
) {
    /**
     * Every record matching `params` (filters such as `organizationId`), e.g. for lookups and related lists.
     *
     * Streams: the first load shows page 1's rows as soon as they arrive (`isPending` turns false) while the rest
     * load in the background (`isFetching` stays true until the last page). A refetch keeps the current rows on
     * screen and swaps in the fresh list once it is complete, so the table never shrinks mid-refresh.
     */
    function useList(params?: PaginationParams, options: { enabled?: boolean } = {}) {
        return useQuery<T[]>({
            queryKey: keys.list(params),
            queryFn: streamedQuery<T[], T[]>({
                streamFn: () => service.streamAll(params),
                refetchMode: 'replace',
                reducer: (rows, page) => rows.concat(page),
                initialValue: [],
            }),
            enabled: options.enabled ?? true,
        });
    }

    /** Server-paginated page (`{ data, total, page, limit }`) with smooth page-to-page transitions. */
    function usePaginatedList(params?: PaginationParams, options: { enabled?: boolean } = {}) {
        return useQuery<PaginatedResponse<T>>({
            queryKey: [...keys.list(params), 'paginated'] as const,
            queryFn: () => service.list(params),
            placeholderData: keepPreviousData,
            enabled: options.enabled ?? true,
        });
    }

    /** The record's query (`queryKeys.<module>.detail(id)`), for `queryClient.fetchQuery` outside a component. */
    function detailQuery(id: string) {
        return {
            queryKey: keys.detail(id),
            queryFn: async (): Promise<T | null> => (await service.getById(id)) ?? null,
        };
    }

    /**
     * The record by id (`GET /:id`), shared by the record page, its drawer and its form. Resolves to `null` when the
     * record doesn't exist (TanStack Query doesn't allow `undefined` data).
     */
    function useDetail(id?: string, options: DetailQueryOptions = {}) {
        const queryClient = useQueryClient();
        const { placeholderFromList = false } = options;
        return useQuery<T | null, Error, T | null, ReturnType<EntityQueryKeys['detail']>>({
            queryKey: keys.detail(id ?? ''),
            queryFn: async () => (await service.getById(id!)) ?? null,
            enabled: Boolean(id),
            placeholderData: placeholderFromList && id ? listRowPlaceholder<T>(queryClient, keys, id) : undefined,
        });
    }

    // Writes go through the service, whose `notifyCrmUpdate` updates the cache (no invalidation here).
    function useCreate() {
        return useMutation({ mutationFn: (data: CreateDto) => service.create(data) });
    }

    function useUpdate() {
        return useMutation({ mutationFn: ({ id, data }: { id: string; data: UpdateDto }) => service.update(id, data) });
    }

    function useDelete() {
        return useMutation({ mutationFn: (id: string) => service.delete(id) });
    }

    function useBulkDelete() {
        return useMutation({ mutationFn: (ids: string[]) => service.deleteBulk(ids) });
    }

    return { useList, usePaginatedList, useDetail, detailQuery, useCreate, useUpdate, useDelete, useBulkDelete };
}

type DetailPlaceholder<T> = UseQueryOptions<T | null, Error, T | null, ReturnType<EntityQueryKeys['detail']>>['placeholderData'];

/**
 * `placeholderData` of a detail query: the record's cached list row, looked up when the query has no data yet. Typed
 * through a cast: TanStack guards data against function types (`NonFunctionGuard<T>`), which a generic `T` can't
 * satisfy; records are plain objects.
 */
function listRowPlaceholder<T>(queryClient: QueryClient, keys: EntityQueryKeys, id: string): DetailPlaceholder<T> {
    return (() => findCachedListRow<T>(queryClient, keys, id)) as unknown as DetailPlaceholder<T>;
}
