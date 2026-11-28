import type { ApiResponse, PaginatedResponse } from '../types/api.types';
import type { FilterCriteria } from '../components/common/TableFilter/types';
import type { Lead, LeadFormData } from '../types/lead.types';
import { apiClient } from './apiClient';
import { createCrudService } from './base.service';

/** A live lead / contact / organization that already has the mobile number or email address. */
export interface ExistingRecordMatch {
    entityType: 'Lead' | 'Contact' | 'Organization';
    id: string;
    /** Lead / contact / account code. */
    code: string;
    name: string;
    organizationName?: string;
}

export interface LeadDuplicateCheck {
    mobileMatches: ExistingRecordMatch[];
    /** Keyed by lowercased email. */
    emailMatches: Record<string, ExistingRecordMatch[]>;
}

/** Which kind of record the form is editing (its own mobile / emails aren't reported). */
export type DuplicateCheckOwner = 'lead' | 'contact' | 'organization';

/** Quick view pill of the Leads list (`'all'` = none). */
export type LeadListPill = 'all' | 'hot' | 'followup_today' | 'overdue' | 'my_leads';
/** Built-in status card (until an admin saves a scorecard). */
export type LeadListStatusBucket = 'all' | 'new' | 'in_process' | 'converted' | 'lost';

/** What the Leads list shows, sent to POST /api/leads/query (filters, pill, card, search, sort and page run in SQL). */
export interface LeadListQuery {
    page: number;
    limit: number;
    search?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    /** The Filter dialog's applied criteria. */
    criteria?: Pick<FilterCriteria, 'conditions'> | null;
    pill?: LeadListPill;
    statusBucket?: LeadListStatusBucket;
    /** A scorecard card: records whose field holds this value. */
    card?: { fieldKey: string; value: string } | null;
}

export interface LeadListSummaryQuery {
    criteria?: Pick<FilterCriteria, 'conditions'> | null;
    pill?: LeadListPill;
    /** Field the cards count by: `status` for the built-in cards, else the scorecard's dropdown field. */
    groupBy: string;
    /** Amount / number field the cards total. */
    sumBy?: string | null;
}

/** Counts for the Leads list's pills (over the filtered records) and cards (over the active pill). */
export interface LeadListSummary {
    /** The field `groups` are by (the request's, or `status` when that field is unknown). */
    groupBy: string;
    total: number;
    pills: Record<Exclude<LeadListPill, 'all'>, number>;
    groups: { value: string; count: number; amount: number }[];
    groupTotal: number;
    groupTotalAmount: number;
}

const baseLeadService = createCrudService<Lead, LeadFormData, Partial<LeadFormData>>('/api/leads');

export const leadService = {
    ...baseLeadService,
    /** One page of the Leads list (POST /query). */
    query: (body: LeadListQuery) => apiClient.post<PaginatedResponse<Lead>>(`${baseLeadService.endpoint}/query`, body),
    /** Pill and card counts of the Leads list (POST /summary). */
    summary: async (body: LeadListSummaryQuery): Promise<LeadListSummary> =>
        (await apiClient.post<ApiResponse<LeadListSummary>>(`${baseLeadService.endpoint}/summary`, body)).data,
    /** Every lead matching the list's view (≤ 10,000), or just `ids`, in the list's order, for the CSV (POST /export). */
    exportRows: async (body: Omit<LeadListQuery, 'page' | 'limit'> & { ids?: string[] }) =>
        (await apiClient.post<ApiResponse<{ data: Lead[]; total: number; truncated: boolean }>>(`${baseLeadService.endpoint}/export`, { ...body, page: 1, limit: 1 })).data,
    /** Ids of every lead matching the list's view (≤ 10,000), for "Select all matching" (POST /ids). */
    ids: async (body: Omit<LeadListQuery, 'page' | 'limit'>) =>
        (await apiClient.post<ApiResponse<{ ids: string[]; total: number; truncated: boolean }>>(`${baseLeadService.endpoint}/ids`, { ...body, page: 1, limit: 1 })).data,
    /** Informational "already in the CRM" lookup (GET /check-duplicates); never blocks a save. */
    checkDuplicates: async (
        params: { mobile?: string; emails?: string[]; excludeId?: string; excludeType?: DuplicateCheckOwner },
        signal?: AbortSignal
    ): Promise<LeadDuplicateCheck> => {
        const res = await apiClient.get<ApiResponse<LeadDuplicateCheck>>(`${baseLeadService.endpoint}/check-duplicates`, {
            params: {
                mobile: params.mobile || undefined,
                emails: params.emails?.length ? params.emails.join(',') : undefined,
                excludeId: params.excludeId || undefined,
                excludeType: params.excludeId ? params.excludeType : undefined,
            },
            signal,
        });
        return res.data;
    },
};
