import type { ApiResponse, PaginatedResponse, PaginationParams } from '../types/api.types';
import type { RecordsDto } from '../types/dashboardScreens.types';
import { apiClient } from './apiClient';

/**
 * A record drawer's Related tab on the server (`GET /api/related`, CRM-153): counts and rows of the records related
 * to one record, each module within the records the user may open, so the tab never downloads whole tables.
 */

/** Records that have a Related tab. */
export type RelatedEntityType = 'organization' | 'contact' | 'lead' | 'opportunity' | 'sub-opportunity' | 'product' | 'quotation' | 'ticket' | 'contract' | 'referral';
/** Modules a Related tab lists. */
export type RelatedModuleKey = 'contacts' | 'opportunities' | 'sub_opportunities' | 'quotations' | 'leads' | 'organizations' | 'member_organizations' | 'customers' | 'products' | 'tickets' | 'contracts';

/** Which modules each record's Related tab lists (backend RELATED_MODULES_OF, as relatedModules.config.tsx). */
export const RELATED_MODULES_OF: Record<RelatedEntityType, readonly RelatedModuleKey[]> = {
    // Customers: the organizations naming it Partner Company, or whose converted leads did (CRM-659, CRM-663).
    organization: ['tickets', 'contacts', 'contracts', 'leads', 'opportunities', 'member_organizations', 'customers', 'products', 'quotations'],
    contact: ['tickets', 'contracts', 'organizations', 'opportunities', 'quotations', 'leads'],
    lead: ['organizations', 'contacts', 'opportunities'],
    // Sub-opportunities: the parts it is billed in (CRM-621).
    opportunity: ['quotations', 'sub_opportunities', 'contracts', 'contacts', 'organizations', 'products', 'leads'],
    // A sub-opportunity (CRM-660): its own organization, contact and line products; its parent opportunity's
    // quotations, contracts and leads.
    'sub-opportunity': ['quotations', 'contracts', 'contacts', 'organizations', 'products', 'leads'],
    quotation: ['products', 'opportunities', 'organizations', 'contacts'],
    ticket: ['organizations', 'contacts'],
    contract: ['organizations', 'contacts', 'opportunities'],
    product: ['quotations', 'opportunities', 'organizations'],
    // Customers: the organizations naming it Referred By, or whose converted leads did (CRM-659, CRM-663).
    referral: ['customers'],
};

export interface RelatedModuleSummary<Row = Record<string, unknown>> {
    /** False when the role can't view the module (count 0, no rows). */
    allowed: boolean;
    count: number;
    /** The first rows (the module's list rows; products: the record's line items over their product), newest first. */
    rows: Row[];
}

export interface RelatedSummary {
    entityType: RelatedEntityType;
    id: string;
    modules: Partial<Record<RelatedModuleKey, RelatedModuleSummary>>;
}

export interface RelatedPageParams {
    page?: number;
    /** 1–100 (default 25). */
    limit?: number;
    /** The module's own search box rules (products: any value contains). */
    search?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
}

/** A product of an organization's Products tab: a typed one without a catalogue product has only its name. */
export interface ProductRef {
    productId: string;
    productName: string;
}

const path = (entityType: RelatedEntityType, id: string) => `/api/related/${entityType}/${encodeURIComponent(id)}`;

export const relatedService = {
    /** Counts (and the first `rows`, 0–100, default 20) of every related module, or only `modules`. 404 when the record isn't visible. */
    summary: async (
        entityType: RelatedEntityType,
        id: string,
        params: { modules?: readonly RelatedModuleKey[]; rows?: number } = {},
        signal?: AbortSignal
    ): Promise<RelatedSummary> => {
        const query: PaginationParams = { rows: params.rows, modules: params.modules?.length ? params.modules.join(',') : undefined };
        return (await apiClient.get<ApiResponse<RelatedSummary>>(path(entityType, id), { params: query, signal })).data;
    },
    /** One page of one related module. */
    page: <Row = Record<string, unknown>>(entityType: RelatedEntityType, id: string, module: RelatedModuleKey, params: RelatedPageParams = {}, signal?: AbortSignal) =>
        apiClient.get<PaginatedResponse<Row>>(`${path(entityType, id)}/${module}`, { params: { ...params, search: params.search?.trim() || undefined }, signal }),
    /** The organization's opportunities, at any stage, with a line of the product, as the dashboard's records panel lists them (CRM-764). */
    productOpportunities: async (organizationId: string, { productId, productName }: ProductRef, page: number, signal?: AbortSignal): Promise<RecordsDto> =>
        (await apiClient.get<ApiResponse<RecordsDto>>(`${path('organization', organizationId)}/product-opportunities`, { params: { productId: productId || undefined, productName: productName || undefined, page }, signal })).data,
};
