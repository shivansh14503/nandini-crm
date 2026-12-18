import type { ApiResponse, PaginatedResponse, PaginationParams } from '../types/api.types';
import type {
    OpportunityBilling,
    SubOpportunity,
    SubOpportunityInput,
    SubOpportunityLineInput,
    SubOpportunityListRow,
    SubOpportunityPreview,
} from '../types/subOpportunity.types';
import { apiClient } from './apiClient';
import { createCrudService, type WriteOptions } from './base.service';
import { notifyCrmUpdate } from './crmSync';

/** `/api/sub-opportunities` (CRM-472): list, record, In Process edit, Mark as Closed Won, Cancel. */
export const SUB_OPPORTUNITY_ENDPOINT = '/api/sub-opportunities';
const OPPORTUNITY_ENDPOINT = '/api/opportunities';

const base = createCrudService<SubOpportunity, SubOpportunityInput, SubOpportunityInput>(SUB_OPPORTUNITY_ENDPOINT);
const opportunityPath = (opportunityId: string, path: string) => `${OPPORTUNITY_ENDPOINT}/${encodeURIComponent(opportunityId)}/${path}`;

/** A status change: the saved record goes into this tab's caches, as a save does. */
async function action(id: string, path: 'close-won' | 'cancel', body: object, options?: WriteOptions): Promise<SubOpportunity> {
    const saved = (await apiClient.post<ApiResponse<SubOpportunity>>(`${SUB_OPPORTUNITY_ENDPOINT}/${encodeURIComponent(id)}/${path}`, body, { duplicateAck: options?.duplicateAck }))
        .data;
    notifyCrmUpdate(SUB_OPPORTUNITY_ENDPOINT, id, saved);
    return saved;
}

export const subOpportunityService = {
    endpoint: SUB_OPPORTUNITY_ENDPOINT,
    /** `GET /api/sub-opportunities?page&limit&search&sortBy&sortOrder&status=In Process,Closed Won&opportunityId`. */
    list: (params?: PaginationParams) => apiClient.get<PaginatedResponse<SubOpportunityListRow>>(SUB_OPPORTUNITY_ENDPOINT, { params }),
    getById: base.getById,
    /** In Process only: its lines, Invoice No and Invoice Date. */
    update: (id: string, data: SubOpportunityInput, options?: WriteOptions) => base.update(id, data, options),
    /** In Process → Closed Won (Invoice No and Date needed by then); the parent's details are frozen. */
    markClosedWon: (id: string, body: { invoiceNo?: string; invoiceDate?: string }, options?: WriteOptions) => action(id, 'close-won', body, options),
    /** In Process or Closed Won → Cancelled, with a reason: its lines can be billed again (there is no Delete, CRM-618). */
    cancel: (id: string, cancellationReason: string) => action(id, 'cancel', { cancellationReason }),

    /** A new In Process one billing part of opportunity `opportunityId` (POST /api/opportunities/:id/sub-opportunities). */
    create: async (opportunityId: string, data: SubOpportunityInput, options?: WriteOptions): Promise<SubOpportunity> => {
        const saved = (await apiClient.post<ApiResponse<SubOpportunity>>(opportunityPath(opportunityId, 'sub-opportunities'), data, { duplicateAck: options?.duplicateAck })).data;
        notifyCrmUpdate(SUB_OPPORTUNITY_ENDPOINT, undefined, saved);
        return saved;
    },
    /** The parent's Billing summary, its sub-opportunities and whether one can be made now. */
    billing: async (opportunityId: string): Promise<OpportunityBilling> =>
        (await apiClient.get<ApiResponse<OpportunityBilling>>(opportunityPath(opportunityId, 'billing'))).data,
    /** The editor's live lines and totals: nothing is saved. `subOpportunityId` = the one being edited. */
    preview: async (opportunityId: string, body: { lineItems: SubOpportunityLineInput[]; subOpportunityId?: string }): Promise<SubOpportunityPreview> =>
        (await apiClient.post<ApiResponse<SubOpportunityPreview>>(opportunityPath(opportunityId, 'sub-opportunities/preview'), body)).data,
};
