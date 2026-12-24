import type { ApiResponse, PaginatedResponse, PaginationParams } from '../types/api.types';
import type {
    ClosedWonResult,
    OpportunityBilling,
    SubOpportunity,
    SubOpportunityInput,
    SubOpportunityLineInput,
    SubOpportunityListRow,
    SubOpportunityPreview,
} from '../types/subOpportunity.types';
import { apiClient } from './apiClient';
import { bulkDelete, createCrudService } from './base.service';
import { notifyCrmUpdate } from './crmSync';

/** `/api/sub-opportunities` (CRM-472): list, record, In Process edit, Mark as Closed Won, delete (CRM-693; no Cancel, CRM-624). */
export const SUB_OPPORTUNITY_ENDPOINT = '/api/sub-opportunities';
const OPPORTUNITY_ENDPOINT = '/api/opportunities';

const base = createCrudService<SubOpportunity, SubOpportunityInput, SubOpportunityInput>(SUB_OPPORTUNITY_ENDPOINT);
const opportunityPath = (opportunityId: string, path: string) => `${OPPORTUNITY_ENDPOINT}/${encodeURIComponent(opportunityId)}/${path}`;

/**
 * Mark as Closed Won: the saved record goes into this tab's caches, as a save does. When it billed the last of the
 * opportunity, `parentClosedWon` says whether the opportunity moved to Closed Won (CRM-661); its views then reload. An
 * opportunity that needs approval first refuses it (409 APPROVAL_REQUIRED, with the reasons); `sendForApproval` then
 * sends the opportunity, and the sub-opportunity waits In Process (`parentSentForApproval`, CRM-700).
 */
async function markClosedWon(id: string, body: { invoiceNo?: string; invoiceDate?: string; sendForApproval?: boolean }): Promise<ClosedWonResult> {
    const { parentClosedWon, parentSentForApproval, ...saved } = (await apiClient.post<ApiResponse<ClosedWonResult>>(`${SUB_OPPORTUNITY_ENDPOINT}/${encodeURIComponent(id)}/close-won`, body)).data;
    notifyCrmUpdate(SUB_OPPORTUNITY_ENDPOINT, id, saved);
    if (parentClosedWon?.closed || parentSentForApproval) notifyCrmUpdate(OPPORTUNITY_ENDPOINT, saved.opportunityId);
    return { ...saved, ...(parentClosedWon && { parentClosedWon }), ...(parentSentForApproval && { parentSentForApproval }) };
}

export const subOpportunityService = {
    endpoint: SUB_OPPORTUNITY_ENDPOINT,
    /** `GET /api/sub-opportunities?page&limit&search&sortBy&sortOrder&status=In Process,Closed Won&opportunityId`. */
    list: (params?: PaginationParams) => apiClient.get<PaginatedResponse<SubOpportunityListRow>>(SUB_OPPORTUNITY_ENDPOINT, { params }),
    getById: base.getById,
    /** In Process only: its lines, Invoice No and Invoice Date. */
    update: (id: string, data: SubOpportunityInput) => base.update(id, data),
    /** To the recycle bin, In Process or Closed Won: what it billed can be billed again on its opportunity. */
    delete: base.delete,
    deleteSelected: (ids: string[]) => bulkDelete(SUB_OPPORTUNITY_ENDPOINT, ids),
    /** In Process → Closed Won (Invoice No and Date needed by then); the parent's details are frozen. */
    markClosedWon,

    /** A new In Process one billing part of opportunity `opportunityId` (POST /api/opportunities/:id/sub-opportunities). */
    create: async (opportunityId: string, data: SubOpportunityInput): Promise<SubOpportunity> => {
        const saved = (await apiClient.post<ApiResponse<SubOpportunity>>(opportunityPath(opportunityId, 'sub-opportunities'), data)).data;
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
