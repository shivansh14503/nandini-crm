import type { Opportunity, OpportunityFormData, OpportunityQuoteReadiness } from '../types/opportunity.types';
import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';
import { createCrudService } from './base.service';
import { createListQueryApi, createResolveApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Opportunities list (`'all'` = none). */
export type OpportunityListPill = 'open' | 'followup_today' | 'high_value' | 'my_deals';
/** The list has no built-in buckets: its stage cards are the module's default scorecard (`card`). */
export type OpportunityListBucket = never;
export type OpportunityListQuery = ListQuery<OpportunityListPill, OpportunityListBucket>;
export type OpportunityListSummaryQuery = ListSummaryQuery<OpportunityListPill>;
export type OpportunityListSummary = ListSummary<OpportunityListPill>;

/** `sendForApproval`: a deal closed as won that needs approval is saved and sent for it, instead of refused (CRM-682). */
interface SendForApproval {
    sendForApproval?: boolean;
}

const baseOpportunityService = createCrudService<Opportunity, OpportunityFormData & SendForApproval, Partial<OpportunityFormData> & SendForApproval>('/api/opportunities');

export const opportunityService = {
    ...baseOpportunityService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Opportunity, OpportunityListPill, OpportunityListBucket>('/api/opportunities'),
    /** The opportunities whose label (`opportunityLabel`) is exactly the text (POST /resolve). */
    ...createResolveApi<Opportunity>('/api/opportunities'),
    /** What the opportunity still needs before Create Quote (GET /:id/quote-readiness, CRM-279). */
    quoteReadiness: async (id: string): Promise<OpportunityQuoteReadiness> =>
        (await apiClient.get<ApiResponse<OpportunityQuoteReadiness>>(`/api/opportunities/${encodeURIComponent(id)}/quote-readiness`)).data,
};
