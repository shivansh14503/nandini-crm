'use client';

import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { queryKeys } from '@/hooks/queries/queryKeys';
import type { ResolveLookupKind, ResolveLookupOptions, ResolveLookupRecordMap } from '@/hooks/queries/useRecordLookups';
import type { ResolveQuery } from '@/services/listQuery.service';
import { contactService } from '@/services/contact.service';
import { opportunityService } from '@/services/opportunity.service';
import { organizationService } from '@/services/organization.service';
import { productService } from '@/services/product.service';
import { referralService } from '@/services/referral.service';

const RESOLVERS: { [K in ResolveLookupKind]: { key: readonly string[]; resolve: (body: ResolveQuery, signal?: AbortSignal) => Promise<ResolveLookupRecordMap[K][]> } } = {
    organization: { key: queryKeys.organizations.lists(), resolve: organizationService.resolve },
    contact: { key: queryKeys.contacts.lists(), resolve: contactService.resolve },
    opportunity: { key: queryKeys.opportunities.lists(), resolve: opportunityService.resolve },
    referral: { key: queryKeys.referrals.lists(), resolve: referralService.resolve },
    product: { key: queryKeys.products.lists(), resolve: productService.resolve },
};

export interface FieldRecordsOptions extends ResolveLookupOptions {
    enabled?: boolean;
    /** How long the text must stay unchanged before it is resolved (default 250 ms, as the suggestions). */
    delayMs?: number;
}

export interface FieldRecords<T> {
    /**
     * Records whose picker label is the field text (POST /<module>/resolve), best first. While newer text is still
     * being resolved, the previous answer stays (so a lock doesn't flicker); callers that match by name are unaffected.
     */
    records: T[];
    /**
     * The trimmed field text `records` answer, once they answer the text the field holds now; undefined while typing
     * pauses or the answer is loading. Autofill effects wait for this, so a late answer for older text is ignored.
     */
    settledFor: string | undefined;
}

const NO_RECORDS: never[] = [];

/**
 * The records a free-text form field names (CRM-153: instead of finding them in a downloaded table), e.g. the contacts
 * called what the Contact field says, for `usePickedContactLocks` and the number / email autofill. Shares the cache
 * key of `resolveLookupRecords`, under the module's `lists()` key so the module's writes refresh it.
 */
export function useFieldRecords<K extends ResolveLookupKind>(
    kind: K,
    value: string | null | undefined,
    options: FieldRecordsOptions = {}
): FieldRecords<ResolveLookupRecordMap[K]> {
    const { enabled = true, delayMs = 250, criteria, prefer, limit = 1 } = options;
    const current = (value ?? '').trim().slice(0, 200);
    const settled = useDebouncedValue(current, delayMs);
    const resolver = RESOLVERS[kind];
    const body: ResolveQuery = { value: settled, criteria: criteria ?? undefined, prefer: prefer ?? undefined, limit };
    const query = useQuery({
        queryKey: [...resolver.key, 'resolve', kind, body] as const,
        queryFn: ({ signal }) => resolver.resolve(body, signal) as Promise<ResolveLookupRecordMap[K][]>,
        enabled: enabled && Boolean(settled),
        placeholderData: keepPreviousData,
        staleTime: 30 * 1000,
    });
    if (!enabled || !current) return { records: NO_RECORDS, settledFor: undefined };
    const answered = settled === current && query.isSuccess && !query.isPlaceholderData;
    return { records: query.data ?? NO_RECORDS, settledFor: answered ? current : undefined };
}

/** Trimmed, case-insensitive equality (how every picker compares a typed name with a record's label). */
export const sameName = (a: string | null | undefined, b: string | null | undefined): boolean =>
    (a ?? '').trim().toLowerCase() === (b ?? '').trim().toLowerCase();
