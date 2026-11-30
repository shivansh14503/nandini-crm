import { useCallback, useMemo } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { FilterCriteria } from '@/components/common/TableFilter/types';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { keepPreviousWithinScope } from './keepPreviousWithinScope';
import { contactService, type ContactListRow } from '@/services/contact.service';
import type { ResolveQuery } from '@/services/listQuery.service';
import { opportunityService } from '@/services/opportunity.service';
import { organizationService } from '@/services/organization.service';
import { productService } from '@/services/product.service';
import {
    recordLookupService,
    type ContactLookupItem,
    type LookupMatch,
    type OpportunityLookupItem,
    type OrganizationLookupItem,
    type PartnerContactLookupItem,
    type ProductLookupItem,
} from '@/services/recordLookup.service';
import { referralService } from '@/services/referral.service';
import type { Opportunity } from '@/types/opportunity.types';
import type { ExtendedOrganization } from '@/types/organization.types';
import type { Product } from '@/types/product.types';
import type { PartnerCompany } from '@/types/partner.types';
import type { Referral } from '@/types/referral.types';
import { queryKeys } from './queryKeys';

/**
 * Server-side record lookups for form pickers (CRM-153): type-ahead suggestions (`GET /api/lookups/*`) and "which
 * record does this typed text name" (`POST /api/<module>/resolve`), so no field downloads a whole table. Every query
 * sits under its module's `lists()` key, so the module's writes refresh it.
 */

// ── Suggestions ──────────────────────────────────────────────────────────────

/**
 * Records a field can suggest. Referrals come from the list engine (Active referrals by name); partner companies and
 * partner contacts from the (active) partner masters.
 */
export type LookupSuggestionKind = 'organization' | 'contact' | 'opportunity' | 'product' | 'referral' | 'partnerCompany' | 'partnerContact';

export interface LookupSuggestionItemMap {
    organization: OrganizationLookupItem;
    contact: ContactLookupItem;
    opportunity: OpportunityLookupItem;
    product: ProductLookupItem;
    referral: Referral;
    partnerCompany: PartnerCompany;
    partnerContact: PartnerContactLookupItem;
}

export interface LookupSuggestionOptions {
    enabled?: boolean;
    /** Most suggestions (default 50, at most 200). */
    limit?: number;
    /** How long typing must pause before asking (default 250 ms). */
    delayMs?: number;
    /** `name` (default): the text matches the record's label only, as the suggestions show it; `any`: any column. */
    match?: LookupMatch;
    /** organization: only these Customer Types (e.g. `'Partner'`). */
    customerType?: string | readonly string[];
    /** organization: same / similar legal names after the names containing the text (`LookupField matchMode="organization"`). */
    similar?: boolean;
    /** contact / opportunity: of this organization (by id). */
    organizationId?: string;
    /**
     * contact: of the organization named exactly so (with `organizationId`: also the contacts tied to it by this name
     * only, with no organization id); opportunity: organization name contains.
     */
    organizationName?: string;
    /** contact: leave out contacts who left their job (default true, as every contact picker does). */
    pickable?: boolean;
    /** product: active products of this category. */
    productCategory?: string;
    /** product: active products of any of these categories (a line item on a record with a Product Category, CRM-173). */
    productCategories?: readonly string[];
    /** partnerContact: of the partner company named exactly so (trimmed, case-insensitive). */
    partnerCompany?: string;
}

/** The label a suggestion shows (and the value a field takes when it is picked). */
export const LOOKUP_SUGGESTION_LABEL: { [K in LookupSuggestionKind]: (item: LookupSuggestionItemMap[K]) => string } = {
    organization: (o) => o.organizationName,
    contact: (c) => c.name,
    opportunity: (o) => o.label,
    product: (p) => p.productName,
    referral: (r) => r.name,
    partnerCompany: (p) => p.partnerName,
    partnerContact: (c) => c.name,
};

const SUGGESTION_KEYS: Record<LookupSuggestionKind, readonly string[]> = {
    organization: queryKeys.organizations.lists(),
    contact: queryKeys.contacts.lists(),
    opportunity: queryKeys.opportunities.lists(),
    product: queryKeys.products.lists(),
    referral: queryKeys.referrals.lists(),
    // Partner contacts are edited on their partner company, so partner company writes refresh both.
    partnerCompany: queryKeys.partnerCompanies.lists(),
    partnerContact: queryKeys.partnerCompanies.lists(),
};

async function fetchSuggestions<K extends LookupSuggestionKind>(
    kind: K,
    search: string,
    o: LookupSuggestionOptions,
    signal?: AbortSignal
): Promise<LookupSuggestionItemMap[K][]> {
    const limit = o.limit ?? 50;
    const match = o.match ?? 'name';
    const text = search || undefined;
    switch (kind) {
        case 'organization':
            return (await recordLookupService.organizations({ search: text, limit, match, customerType: o.customerType, similar: o.similar }, signal)) as LookupSuggestionItemMap[K][];
        case 'contact':
            return (await recordLookupService.contacts(
                { search: text, limit, match, organizationId: o.organizationId, organizationName: o.organizationName, pickable: o.pickable ?? true },
                signal
            )) as LookupSuggestionItemMap[K][];
        case 'opportunity':
            return (await recordLookupService.opportunities({ search: text, limit, match, organizationId: o.organizationId, organizationName: o.organizationName }, signal)) as LookupSuggestionItemMap[K][];
        case 'product':
            return (await recordLookupService.products({ search: text, limit, match, productCategory: o.productCategory, productCategories: o.productCategories }, signal)) as LookupSuggestionItemMap[K][];
        case 'referral': {
            const page = await referralService.query({
                page: 1,
                limit,
                pill: 'active',
                sortBy: 'name',
                sortOrder: 'asc',
                criteria: text ? { conditions: { name: { op: 'contains', value: text } } } : null,
            });
            return page.data as LookupSuggestionItemMap[K][];
        }
        case 'partnerCompany':
            return (await recordLookupService.partnerCompanies({ search: text, limit }, signal)) as LookupSuggestionItemMap[K][];
        case 'partnerContact':
            return (await recordLookupService.partnerContacts({ search: text, limit, partnerCompany: o.partnerCompany?.trim() || undefined }, signal)) as LookupSuggestionItemMap[K][];
    }
    return [];
}

export interface LookupSuggestions<K extends LookupSuggestionKind> {
    /** The suggested records, best first. */
    items: LookupSuggestionItemMap[K][];
    /** Their labels, without blanks and repeats (case-insensitive): the `options` of a LookupField. */
    names: string[];
    /** The first suggestion labelled exactly so (trimmed, case-insensitive), if any. */
    findByName: (name: string) => LookupSuggestionItemMap[K] | undefined;
    /** No answer yet for the current text (the first one, or after the text changed). */
    isLoading: boolean;
    isFetching: boolean;
}

const NO_ITEMS: never[] = [];
const sameText = (a: string | undefined, b: string) => (a ?? '').trim().toLowerCase() === b.trim().toLowerCase();

/**
 * Suggestions for a picker field as the user types: asks the server once typing pauses (~250 ms), keeps the
 * previous suggestions on screen while the next arrive. Pass `names` to LookupField's `options` with
 * `matchMode="none"` (the server already matched them) and `isFetching` to its `optionsLoading`.
 *
 * ```tsx
 * const { names, isFetching } = useLookupSuggestions('organization', value, { similar: true });
 * <LookupField value={value} onChange={setValue} options={names} matchMode="none" optionsLoading={isFetching} />
 * ```
 */
export function useLookupSuggestions<K extends LookupSuggestionKind>(kind: K, text: string, options: LookupSuggestionOptions = {}): LookupSuggestions<K> {
    const { enabled = true, delayMs = 250, ...rest } = options;
    const search = useDebouncedValue((text ?? '').trim().slice(0, 100), delayMs);
    const params = {
        limit: rest.limit ?? 50,
        match: rest.match ?? 'name',
        customerType: rest.customerType ? [rest.customerType].flat().join(',') : undefined,
        similar: rest.similar || undefined,
        organizationId: rest.organizationId || undefined,
        organizationName: rest.organizationName?.trim() || undefined,
        pickable: kind === 'contact' ? (rest.pickable ?? true) : undefined,
        productCategory: rest.productCategory || undefined,
        productCategories: kind === 'product' && rest.productCategories ? [...rest.productCategories].sort() : undefined,
        partnerCompany: kind === 'partnerContact' ? rest.partnerCompany?.trim() || undefined : undefined,
    };
    const query = useQuery({
        queryKey: [...SUGGESTION_KEYS[kind], 'suggestions', kind, search, params] as const,
        queryFn: ({ signal }) => fetchSuggestions(kind, search, { ...rest, customerType: params.customerType }, signal),
        enabled,
        // Keep the previous suggestions while the text changes, never across a change of the other options (e.g. a
        // product line's Product Category): another category's products must not show or be matched (CRM-180).
        placeholderData: keepPreviousWithinScope(params),
        staleTime: 30 * 1000,
    });
    const items = query.data ?? (NO_ITEMS as LookupSuggestionItemMap[K][]);
    const label = LOOKUP_SUGGESTION_LABEL[kind] as (item: LookupSuggestionItemMap[K]) => string;
    const names = useMemo(() => {
        const seen = new Set<string>();
        const out: string[] = [];
        for (const item of items) {
            const name = label(item);
            const key = name?.trim().toLowerCase();
            if (!key || seen.has(key)) continue;
            seen.add(key);
            out.push(name);
        }
        return out;
    }, [items, label]);
    const findByName = useCallback((name: string) => (name.trim() ? items.find((i) => sameText(label(i), name)) : undefined), [items, label]);
    return { items, names, findByName, isLoading: enabled && (query.isPending || query.isPlaceholderData), isFetching: query.isFetching };
}

// ── Resolve: typed text → record ─────────────────────────────────────────────

/** Records a typed field value can be resolved to on the server (`POST /api/<module>/resolve`). */
export type ResolveLookupKind = 'organization' | 'contact' | 'opportunity' | 'referral' | 'product';

export interface ResolveLookupRecordMap {
    organization: ExtendedOrganization;
    contact: ContactListRow;
    opportunity: Opportunity;
    referral: Referral;
    product: Product;
}

const RESOLVERS: { [K in ResolveLookupKind]: { key: readonly string[]; resolve: (body: ResolveQuery, signal?: AbortSignal) => Promise<ResolveLookupRecordMap[K][]> } } = {
    organization: { key: queryKeys.organizations.lists(), resolve: organizationService.resolve },
    contact: { key: queryKeys.contacts.lists(), resolve: contactService.resolve },
    opportunity: { key: queryKeys.opportunities.lists(), resolve: opportunityService.resolve },
    referral: { key: queryKeys.referrals.lists(), resolve: referralService.resolve },
    product: { key: queryKeys.products.lists(), resolve: productService.resolve },
};

export interface ResolveLookupOptions {
    /** Only records these criteria keep (e.g. a picker's locked filters: `lookupCriteria(preset.serverSpec, locked)`). */
    criteria?: Pick<FilterCriteria, 'conditions'> | null;
    /** Records these criteria keep come first (e.g. `{ conditions: { organizationName: { op: 'contains', value: org } } }`). */
    prefer?: Pick<FilterCriteria, 'conditions'> | null;
    /** Records to return (1–5, default 1); `resolveLookupRecords` only. */
    limit?: number;
}

function resolveQueryOptions<K extends ResolveLookupKind>(kind: K, value: string, opts: ResolveLookupOptions = {}) {
    const body: ResolveQuery = {
        value: value.trim().slice(0, 200),
        criteria: opts.criteria ?? undefined,
        prefer: opts.prefer ?? undefined,
        limit: opts.limit ?? 1,
    };
    const resolver = RESOLVERS[kind];
    return {
        queryKey: [...resolver.key, 'resolve', kind, body] as const,
        queryFn: ({ signal }: { signal?: AbortSignal }) => (body.value ? resolver.resolve(body, signal) : Promise.resolve([] as ResolveLookupRecordMap[K][])),
        staleTime: 30 * 1000,
    };
}

/** Every record (at most `limit`, 1–5) whose picker label is `value`, best first; cached like a query. */
export function resolveLookupRecords<K extends ResolveLookupKind>(
    queryClient: QueryClient,
    kind: K,
    value: string,
    opts?: ResolveLookupOptions
): Promise<ResolveLookupRecordMap[K][]> {
    return queryClient.fetchQuery(resolveQueryOptions(kind, value, opts));
}

/**
 * The record whose picker label is `value` (trimmed, case-insensitive), or null: organizations by name (else the
 * same legal name written differently), contacts by name (still in their job first), opportunities by
 * `opportunityLabel`, Active referrals and products by name. Within the user's View scope. The server twin of
 * `findLookupRecord`'s organization / contact / opportunity / referral pools.
 */
export async function resolveLookupRecord<K extends ResolveLookupKind>(
    queryClient: QueryClient,
    kind: K,
    value: string,
    opts?: Omit<ResolveLookupOptions, 'limit'>
): Promise<ResolveLookupRecordMap[K] | null> {
    if (!value.trim()) return null;
    return (await resolveLookupRecords(queryClient, kind, value, { ...opts, limit: 1 }))[0] ?? null;
}

/**
 * `resolveLookupRecord` bound to the app's query client, for event handlers (a typed field value → its record, e.g.
 * RhfLookup's exact-match `onSelectRecord`).
 *
 * ```ts
 * const resolve = useResolveLookupRecord('contact');
 * const contact = await resolve(typed, { prefer: { conditions: { organizationName: { op: 'contains', value: org } } } });
 * ```
 */
export function useResolveLookupRecord<K extends ResolveLookupKind>(kind: K) {
    const queryClient = useQueryClient();
    return useCallback(
        (value: string, opts?: Omit<ResolveLookupOptions, 'limit'>) => resolveLookupRecord(queryClient, kind, value, opts),
        [queryClient, kind]
    );
}

/**
 * The record a field value names, as a query (refreshes with the module's writes): `data` is the record, null when
 * none matches, undefined while loading. E.g. the organization a quotation's Organization Name names, for its address.
 */
export function useResolvedLookupRecord<K extends ResolveLookupKind>(
    kind: K,
    value: string | null | undefined,
    opts: Omit<ResolveLookupOptions, 'limit'> & { enabled?: boolean } = {}
) {
    const { enabled = true, ...rest } = opts;
    const base = resolveQueryOptions(kind, value ?? '', { ...rest, limit: 1 });
    return useQuery({
        ...base,
        select: (rows: ResolveLookupRecordMap[K][]) => rows[0] ?? null,
        enabled: enabled && Boolean(value?.trim()),
    });
}

// ── Partner masters ──────────────────────────────────────────────────────────

/** Partner kinds: active partner companies by name, active partner contacts by name. */
export type PartnerLookupKind = 'partnerCompany' | 'partnerContact';

/**
 * The partner company / contact a typed value names (trimmed, case-insensitive), or null. Asks the server for the
 * names containing the text (`GET /api/lookups/partner-*?search`) and keeps the exact one; a contact of
 * `partnerCompany` wins a name tie. Cached like a query under the partner companies' key.
 */
export async function resolvePartnerRecord<K extends PartnerLookupKind>(
    queryClient: QueryClient,
    kind: K,
    value: string,
    opts: { partnerCompany?: string } = {}
): Promise<LookupSuggestionItemMap[K] | null> {
    const text = value.trim().slice(0, 100);
    if (!text) return null;
    const company = kind === 'partnerContact' ? opts.partnerCompany?.trim() || undefined : undefined;
    const items = await queryClient.fetchQuery({
        queryKey: [...queryKeys.partnerCompanies.lists(), 'resolve', kind, text] as const,
        queryFn: ({ signal }) => fetchSuggestions(kind, text, { limit: 200 }, signal),
        staleTime: 30 * 1000,
    });
    const label = LOOKUP_SUGGESTION_LABEL[kind] as (item: LookupSuggestionItemMap[K]) => string;
    const exact = items.filter((i) => sameText(label(i), text));
    const preferred = company ? exact.find((i) => sameText((i as PartnerContactLookupItem).partnerCompany, company)) : undefined;
    return preferred ?? exact[0] ?? null;
}

/**
 * Every active partner company / contact, loaded only while `enabled` (a partner lookup popup is open): the popups
 * filter and sort the small partner masters in the browser. Nothing loads them at app start.
 */
export function usePartnerMasterList<K extends PartnerLookupKind>(kind: K, enabled: boolean) {
    const query = useQuery({
        queryKey: [...queryKeys.partnerCompanies.lists(), 'lookup-all', kind] as const,
        queryFn: ({ signal }) =>
            (kind === 'partnerCompany' ? recordLookupService.partnerCompanies({}, signal) : recordLookupService.partnerContacts({}, signal)) as Promise<
                LookupSuggestionItemMap[K][]
            >,
        enabled,
        staleTime: 5 * 60 * 1000,
    });
    return { rows: query.data ?? (NO_ITEMS as LookupSuggestionItemMap[K][]), isLoading: enabled && query.isPending };
}
