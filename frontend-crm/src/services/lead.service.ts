import type { Lead, LeadFormData } from '../types/lead.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummaryQuery } from './listQuery.service';

/** Quick view pill of the Leads list (`'all'` = none). */
export type LeadListPill = 'hot' | 'followup_today' | 'overdue' | 'my_leads';
/** Built-in status card (until an admin saves a scorecard). */
export type LeadListStatusBucket = 'new' | 'in_process' | 'converted' | 'lost';
export type LeadListQuery = ListQuery<LeadListPill, LeadListStatusBucket>;
export type LeadListSummaryQuery = ListSummaryQuery<LeadListPill>;

const baseLeadService = createCrudService<Lead, LeadFormData, Partial<LeadFormData>>('/api/leads');

export const leadService = {
    ...baseLeadService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Lead, LeadListPill, LeadListStatusBucket>('/api/leads'),
};
