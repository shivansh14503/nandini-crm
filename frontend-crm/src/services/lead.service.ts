import type { Lead, LeadFormData } from '../types/lead.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/**
 * The legacy "already in CRM" match shape (GET /api/leads/check-duplicates, deprecated by the duplicate rules, DAT-01).
 * `ExistingRecordMatches` still accepts it; new code uses `DuplicateMatch` (types/duplicates.types.ts).
 */
export interface ExistingRecordMatch {
    entityType: 'Lead' | 'Contact' | 'Organization';
    id: string;
    /** Lead / contact / account code. */
    code: string;
    name: string;
    organizationName?: string;
}

/** Quick view pill of the Leads list (`'all'` = none). */
export type LeadListPill = 'hot' | 'followup_today' | 'overdue' | 'my_leads';
/** Built-in status card (until an admin saves a scorecard). */
export type LeadListStatusBucket = 'new' | 'in_process' | 'converted' | 'lost';
export type LeadListQuery = ListQuery<LeadListPill, LeadListStatusBucket>;
export type LeadListSummaryQuery = ListSummaryQuery<LeadListPill>;
export type LeadListSummary = ListSummary<LeadListPill>;

const baseLeadService = createCrudService<Lead, LeadFormData, Partial<LeadFormData>>('/api/leads');

export const leadService = {
    ...baseLeadService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Lead, LeadListPill, LeadListStatusBucket>('/api/leads'),
};
