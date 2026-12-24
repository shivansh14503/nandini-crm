import type { ApiResponse, PaginationParams } from '../types/api.types';
import { apiClient } from './apiClient';

/**
 * Type-ahead record lookups (`GET /api/lookups/*`, CRM-153): small, server-matched suggestion lists for the form
 * pickers, so a field never downloads a whole table to suggest names. Organizations, contacts and opportunities
 * return only the records the user may view in that module (an empty list without View); products are the
 * catalogue (any signed-in user).
 */

/** `match=name`: the search matches the record's label only (what a picker's suggestions show); default any column. */
export type LookupMatch = 'any' | 'name';

export interface OrganizationLookupItem {
    id: string;
    accountCode: string;
    organizationName: string;
    mailingName: string;
    tradeName: string;
    billingCity: string;
    billingState: string;
    customerType: string;
    accountStatus: string;
    gstNumber: string;
    assignedTo: string;
}

export interface ContactLookupItem {
    id: string;
    contactCode: string;
    name: string;
    organizationName: string;
    organizationId?: string;
    mobile: string;
    email: string;
    designation: string;
    assignedTo: string;
    /** 'Yes' when the contact left their job (pickers don't offer them). */
    leftJob: string;
}

export interface OpportunityLookupItem {
    id: string;
    opportunityCode: string;
    /** The picker label (`opportunityLabel`: product categories, else organization). */
    label: string;
    productCategory: string[];
    organizationName: string;
    organizationId: string;
    contact: string;
    contactId: string;
    tallySerialNo: string;
    salesStage: string;
    assignedTo: string;
}

export interface ProductLookupItem {
    id: string;
    productCode: string;
    productName: string;
    productCategory: string;
    type: string;
    hsnCode: string;
    mrp: string;
    taxRate: string;
    description: string;
    status: string;
    /** Yes / No: an opportunity line item with it shows a Tally Serial No (CRM-537). */
    showTallySerial?: string;
    /** Yes / No: a shown Tally Serial No is needed (CRM-391 / CRM-445; only with showTallySerial Yes). */
    tallySerialRequired?: string;
    /** Yes / No: that line may hold several Tally Serial Nos (CRM-443). */
    multipleTallySerials?: string;
    /** The title a contract for it takes (CRM-466): empty unless Contract Create = Yes. */
    contractTitle?: string;
    /** How the discount policy checks its lines (CRM-696): Follow the policy, Own limit or Exempted. */
    maxDiscount?: string;
    /** Its own permissible discount in %, with Own limit ('' otherwise). */
    maxDiscountPercent?: string;
}

/**
 * One of an organization's Tally serials (`GET /api/lookups/tally-serials`, CRM-392/393/448/569): from its Closed Won
 * deals, its deals' line items, its contracts and development projects.
 */
export interface TallySerialLookupItem {
    serialNo: string;
    productId: string;
    productName: string;
    /** The opportunity it comes from ('' when none). */
    opportunityId: string;
    opportunityCode: string;
    /** Where it was found: an opportunity, contract or project number ('' when none). */
    source?: string;
}

export interface OrganizationLookupParams {
    search?: string;
    /** 1–200 (default 50). */
    limit?: number;
    /** Only these Customer Types (case-insensitive). */
    customerType?: string | readonly string[];
    match?: LookupMatch;
    /** After the names containing the search, the same / similar legal names, closest first (implies `match=name`). */
    similar?: boolean;
}

export interface ContactLookupParams {
    search?: string;
    limit?: number;
    organizationId?: string;
    /**
     * The organization's exact name (trimmed, case-insensitive). With `organizationId`: the contacts linked by id plus
     * those tied to it by this name only (no organization id).
     */
    organizationName?: string;
    /** Leave out contacts who left their job. */
    pickable?: boolean;
    match?: LookupMatch;
}

export interface OpportunityLookupParams {
    search?: string;
    limit?: number;
    organizationId?: string;
    /** Organization name contains (case-insensitive), as the opportunity picker's organization filter. */
    organizationName?: string;
    /** Only these Sales Stages, comma separated (the contract form's Closed Won, CRM-461). */
    salesStage?: string;
    /** The contact person's exact name (case-insensitive): the contract form's opportunities of its contact (CRM-563). */
    contactName?: string;
    match?: LookupMatch;
}

export interface ProductLookupParams {
    search?: string;
    limit?: number;
    /** Active products of this category. */
    productCategory?: string;
    /** Active products of any of these categories (sent as csv). */
    productCategories?: readonly string[];
    match?: LookupMatch;
    /** These products (at most 100), any status: labels / rates of the products already on a record. */
    ids?: readonly string[];
    /** The product of this exact name (trimmed, case-insensitive), any status. */
    name?: string;
    /** Search every live product, Active or Inactive (a list filter's options), not only what can be picked. */
    anyStatus?: boolean;
    /** Only Active products with Contract Create = Yes (their Contract Titles are the contract form's list, CRM-458 / CRM-466). */
    contractCreate?: boolean;
}

/** Most ids one `GET /api/lookups/products?ids=` request takes (larger lists are asked in chunks). */
const MAX_PRODUCT_LOOKUP_IDS = 100;

/** Query params without empty values; lists as csv. */
function paramsOf(input: object): PaginationParams {
    const out: PaginationParams = {};
    for (const [key, value] of Object.entries(input)) {
        if (value === undefined || value === null || value === '' || value === false) continue;
        if (Array.isArray(value)) {
            const list = value.filter(Boolean);
            if (list.length) out[key] = list.join(',');
        } else if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
            out[key] = typeof value === 'string' ? value.trim() : value;
        }
    }
    return out;
}

const get = async <T>(path: string, params: object, signal?: AbortSignal): Promise<T> =>
    (await apiClient.get<ApiResponse<T>>(`/api/lookups/${path}`, { params: paramsOf(params), signal })).data;

/** A record a "Record link" field can point to (`GET /api/lookups/record-targets`, CRM-397). */
export interface RecordTargetItem {
    id: string;
    /** Record number; '' for modules without one (activities, referrals). */
    code: string;
    /** The name the field stores and shows. */
    label: string;
    /** What tells records of the same name apart (usually the organization). */
    detail: string;
}

export interface RecordTargetParams {
    module: string;
    search?: string;
    /** 1–50 (default 20). */
    limit?: number;
}

export const recordLookupService = {
    /** Live records of `module` the caller may view, by number prefix or name, most recently changed first. */
    recordTargets: (params: RecordTargetParams, signal?: AbortSignal) => get<RecordTargetItem[]>('record-targets', params, signal),
    organizations: (params: OrganizationLookupParams = {}, signal?: AbortSignal) => get<OrganizationLookupItem[]>('organizations', params, signal),
    contacts: (params: ContactLookupParams = {}, signal?: AbortSignal) => get<ContactLookupItem[]>('contacts', params, signal),
    /** Newest first; never cached on the server. */
    opportunities: (params: OpportunityLookupParams = {}, signal?: AbortSignal) => get<OpportunityLookupItem[]>('opportunities', params, signal),
    products: async (params: ProductLookupParams = {}, signal?: AbortSignal): Promise<ProductLookupItem[]> => {
        const ids = params.ids ? [...new Set(params.ids.filter(Boolean))] : undefined;
        if (!ids || ids.length <= MAX_PRODUCT_LOOKUP_IDS) return get<ProductLookupItem[]>('products', { ...params, ids }, signal);
        // The endpoint takes at most 100 ids a request: ask in chunks so every line's product comes back.
        const chunks: string[][] = [];
        for (let i = 0; i < ids.length; i += MAX_PRODUCT_LOOKUP_IDS) chunks.push(ids.slice(i, i + MAX_PRODUCT_LOOKUP_IDS));
        const pages = await Promise.all(
            chunks.map((chunk) => get<ProductLookupItem[]>('products', { ...params, ids: chunk, limit: chunk.length }, signal))
        );
        return pages.flat();
    },
    /** The organization's stored Tally serials, each once, oldest first (never cached on the server). */
    tallySerials: (organizationId: string, signal?: AbortSignal) => get<TallySerialLookupItem[]>('tally-serials', { organizationId }, signal),
};
