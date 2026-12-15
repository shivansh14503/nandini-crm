import type { Quotation, QuotationFormData, QuotationVersion } from '../types/quotation.types';
import { createCrudService } from './base.service';
import { apiClient } from './apiClient';
import type { ApiResponse } from '../types/api.types';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery, type ListView } from './listQuery.service';
import { notifyCrmUpdate } from './crmSync';

/** Quick view pill of the Quotations list (`'all'` = none); the quote stage lives on the stage cards. */
export type QuotationListPill = 'high_value' | 'my_quotes';
/** The Quotations list has no built-in buckets: its cards are the quote stage scorecard (sent as `card`). */
export type QuotationListBucket = never;
export type QuotationListQuery = ListQuery<QuotationListPill, QuotationListBucket>;
export type QuotationListView = ListView<QuotationListPill, QuotationListBucket>;
export type QuotationListSummaryQuery = ListSummaryQuery<QuotationListPill>;
export type QuotationListSummary = ListSummary<QuotationListPill>;

const baseQuotationService = createCrudService<Quotation, QuotationFormData, Partial<QuotationFormData>>('/api/quotations');

/**
 * Creates a quotation for an opportunity. The API advances the opportunity to "Proposal/Price Quote" in the same
 * transaction (unless it is already closed), so the opportunity's cache is refreshed too.
 */
export async function createQuotationFromOpportunity(opportunityId: string, values: QuotationFormData): Promise<Quotation> {
    const quotation = await baseQuotationService.create({ ...values, opportunityId });
    notifyCrmUpdate('/api/opportunities', opportunityId);
    return quotation;
}

/**
 * "Revise Quotation" (Jira CRM-235): saves `values` as the next version of quotation `id` (`<original>-R<n>`). The
 * API moves `id` to Revised and may advance the opportunity, so both caches refresh.
 */
export async function reviseQuotation(id: string, values: QuotationFormData): Promise<Quotation> {
    const res = await apiClient.post<ApiResponse<Quotation>>(`/api/quotations/${encodeURIComponent(id)}/revise`, values);
    notifyCrmUpdate('/api/quotations', undefined, res.data);
    notifyCrmUpdate('/api/quotations', id);
    if (res.data.opportunityId) notifyCrmUpdate('/api/opportunities', res.data.opportunityId);
    return res.data;
}

/** Every version of quotation `id`'s revision chain the user may view, oldest first. */
export async function getQuotationVersions(id: string): Promise<QuotationVersion[]> {
    const res = await apiClient.get<ApiResponse<QuotationVersion[]>>(`/api/quotations/${encodeURIComponent(id)}/versions`);
    return res.data;
}

export const quotationService = {
    ...baseQuotationService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Quotation, QuotationListPill, QuotationListBucket>('/api/quotations'),
    createQuotationFromOpportunity,
    revise: reviseQuotation,
    versions: getQuotationVersions,
};
