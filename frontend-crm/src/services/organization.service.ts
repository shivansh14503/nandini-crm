import type { OrganizationFormData, ExtendedOrganization } from '../types/organization.types';
import type { ApiResponse } from '../types/api.types';
import type { DuplicateMatch } from '../types/duplicates.types';
import { createCrudService } from './base.service';
import { apiClient } from './apiClient';
import { notifyCrmUpdate } from './crmSync';
import { createListQueryApi, createResolveApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';
import type { OrgNameMatchField, OrgNameMatchKind } from '../utils/organizationName';

/** Quick view pill of the Organizations list (`'all'` = none). */
export type OrganizationListPill = 'recent' | 'my' | 'distributor' | 'enduser';
/** The Organizations list has no built-in cards (only an admin's scorecard). */
export type OrganizationListBucket = never;
export type OrganizationListQuery = ListQuery<OrganizationListPill, OrganizationListBucket>;
export type OrganizationListSummaryQuery = ListSummaryQuery<OrganizationListPill>;
export type OrganizationListSummary = ListSummary<OrganizationListPill>;

const baseOrganizationService = createCrudService<
    ExtendedOrganization,
    OrganizationFormData | Partial<ExtendedOrganization>,
    Partial<ExtendedOrganization>
>('/api/organizations');

/** An existing organization whose name matches or resembles the one checked (server-ranked, best first). */
export interface SimilarOrganizationMatch {
    id: string;
    accountCode: string;
    organizationName: string;
    tradeName: string | null;
    billingCity: string | null;
    billingState: string | null;
    accountStatus: string;
    gstNumber: string | null;
    matchKind: OrgNameMatchKind;
    /** Whether the legal name or the trade name matched (older servers omit it: legal name). */
    matchedField?: OrgNameMatchField;
}

export interface OrganizationUniqueCheck {
    exists: boolean;
    /** How the duplicate was found: same name (exact), same legal name written differently (canonical), or GST Number. */
    matchKind?: 'exact' | 'canonical' | 'gstNumber';
    field?: 'organizationName' | 'gstNumber';
    id?: string;
    accountCode?: string;
    organizationName?: string;
    /** For a name duplicate: the existing organization's legal name or its trade name matched. */
    matchedField?: OrgNameMatchField;
    tradeName?: string | null;
    message?: string;
    /**
     * Duplicate rules (DAT-01): the verdict's action (`exists` is true only for a block) and whether the caller may
     * open the organization. A hidden verdict leaves out `id`, `accountCode`, `organizationName` and `tradeName`.
     */
    action?: 'block' | 'warn';
    visible?: boolean;
    /** A warn match (`exists: false`): shown as a note under the field, never blocks the form. */
    warning?: { field: 'organizationName' | 'gstNumber'; message: string; matchKind?: string };
    /** The records behind the verdict (block or warn), shown with a link to each like every duplicate note. */
    matches?: DuplicateMatch[];
    /** Existing organizations with matching / similar names, for the autocomplete dropdown. */
    suggestions?: SimilarOrganizationMatch[];
}

export const organizationService = {
    ...baseOrganizationService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<ExtendedOrganization, OrganizationListPill, OrganizationListBucket>('/api/organizations'),
    /** The organization named exactly so, else the same legal name written differently (POST /resolve). */
    ...createResolveApi<ExtendedOrganization>('/api/organizations'),
    /** Read-only duplicate check against live organizations; `excludeId` skips the record being edited. */
    checkUnique: async (
        params: { organizationName?: string; gstNumber?: string; excludeId?: string },
        signal?: AbortSignal
    ): Promise<OrganizationUniqueCheck> => {
        const res = await apiClient.get<ApiResponse<OrganizationUniqueCheck>>(`${baseOrganizationService.endpoint}/check-unique`, {
            params,
            signal,
        });
        return res.data;
    },
    /** Sets the account status of several organizations in one audited transaction (PATCH /bulk-status). */
    updateStatusBulk: async (
        ids: Iterable<string>,
        status: ExtendedOrganization['accountStatus'],
        inactivityReason?: string
    ): Promise<ExtendedOrganization[]> => {
        const res = await apiClient.patch<ApiResponse<ExtendedOrganization[]>>(`${baseOrganizationService.endpoint}/bulk-status`, {
            ids: [...new Set(ids)],
            status,
            inactivityReason,
        });
        notifyCrmUpdate(baseOrganizationService.endpoint);
        return res.data;
    },
};
