import type { Opportunity, OpportunityFormData } from '../types/opportunity.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Opportunities list (`'all'` = none). */
export type OpportunityListPill = 'open' | 'followup_today' | 'high_value' | 'my_deals';
/** The list has no built-in buckets: its stage cards are the module's default scorecard (`card`). */
export type OpportunityListBucket = never;
export type OpportunityListQuery = ListQuery<OpportunityListPill, OpportunityListBucket>;
export type OpportunityListSummaryQuery = ListSummaryQuery<OpportunityListPill>;
export type OpportunityListSummary = ListSummary<OpportunityListPill>;

const baseOpportunityService = createCrudService<Opportunity, OpportunityFormData, Partial<OpportunityFormData>>('/api/opportunities');

export const opportunityService = {
    ...baseOpportunityService,
    /** Server-side list: page, counts, export rows and ids (POST /query, /summary, /export, /ids). */
    ...createListQueryApi<Opportunity, OpportunityListPill, OpportunityListBucket>('/api/opportunities'),
};
