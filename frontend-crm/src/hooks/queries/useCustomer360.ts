import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customer360Service, type HealthFilter } from '@/services/customer360.service';
import type { Customer360Dto, Record360, TimelineKind } from '@/types/customer360.types';
import { saveBlob } from '@/utils/csvExport';

/** Every customer's 360. A write to any record it is made of refreshes it (crmSyncInvalidation). */
export const CUSTOMER_360_KEY = ['customer-360'] as const;
const overviewKey = (organizationId: string) => [...CUSTOMER_360_KEY, 'overview', organizationId] as const;

/** What others did for the customer meanwhile shows when the page is opened, or looked at, again. */
const FRESH = { staleTime: 30_000, refetchOnWindowFocus: true, retry: 1 } as const;

/** The numbers, what is pending on both sides, contracts, serials and people of one customer. */
export const useCustomer360 = (organizationId: string, enabled = true) => useQuery({ queryKey: overviewKey(organizationId), queryFn: () => customer360Service.overview(organizationId), enabled, ...FRESH });

/** As many events as the timeline begins with, and as each press of its button adds (the server's most). */
const FIRST_EVENTS = 12;
export const MORE_EVENTS = 100;

/** What happened with a customer, page after page. Another kind's events stay on screen until those asked for are read. */
export const useCustomerTimeline = (organizationId: string, kind: TimelineKind | null) =>
    useInfiniteQuery({
        queryKey: [...CUSTOMER_360_KEY, 'timeline', organizationId, kind],
        queryFn: ({ pageParam: offset }) => customer360Service.timeline(organizationId, { kind, offset, limit: offset ? MORE_EVENTS : FIRST_EVENTS }),
        initialPageParam: 0,
        getNextPageParam: (last, pages) => {
            const read = pages.reduce((sum, { items }) => sum + items.length, 0);
            return last.items.length > 0 && read < last.total ? read : undefined;
        },
        placeholderData: (before, query) => (query?.queryKey[2] === organizationId ? before : undefined),
        ...FRESH,
    });

/** As many customers as the health list begins with, and as each press of its button adds (the server's most). */
const FIRST_CUSTOMERS = 10;
export const MORE_CUSTOMERS = 100;

/** How the customers are doing, page after page. The list stays on screen until what it is narrowed to is read. */
export const useCustomerHealth = (filter: HealthFilter) =>
    useInfiniteQuery({
        queryKey: [...CUSTOMER_360_KEY, 'health', filter],
        queryFn: ({ pageParam: offset }) => customer360Service.health(filter, { offset, limit: offset ? MORE_CUSTOMERS : FIRST_CUSTOMERS }),
        initialPageParam: 0,
        getNextPageParam: (last, pages) => {
            const read = pages.reduce((sum, { rows }) => sum + rows.length, 0);
            return last.rows.length > 0 && read < last.found ? read : undefined;
        },
        placeholderData: keepPreviousData,
        ...FRESH,
    });

export const useExportCustomerHealth = () => useMutation({ mutationFn: (filter: HealthFilter) => customer360Service.healthFile(filter), onSuccess: ({ blob, fileName }) => saveBlob(blob, fileName) });

/** Reminds whoever has to do one of the things we owe the customer. */
export function useRemindForCustomer(organizationId: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (record: Record360) => customer360Service.remind(organizationId, record),
        onSuccess: ({ remindedAt }, { module, id }) =>
            queryClient.setQueryData<Customer360Dto>(
                overviewKey(organizationId),
                (data) => data && { ...data, pending: { ...data.pending, ours: data.pending.ours.map((row) => (row.id === id && row.module === module && row.action === 'remind' ? { ...row, remindedAt } : row)) } },
            ),
    });
}
