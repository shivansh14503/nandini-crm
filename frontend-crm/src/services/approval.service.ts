import type { ApiResponse } from '../types/api.types';
import type {
    ApprovalModule,
    ApprovalOptions,
    ApprovalProcess,
    ApprovalProcessInput,
    ApprovalRequest,
    ApprovalRequestPage,
    ApprovalSummary,
    MyApprovalsTab,
    RecordApproval,
    RequestStatus,
} from '../types/approval.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/approvals';
const BASE = '/api/approvals';
const id = encodeURIComponent;

export interface ApprovalLogQuery {
    module?: ApprovalModule;
    status?: RequestStatus;
    processId?: string;
    cursor?: string;
    limit?: number;
}

/** Approvals (AUT-03): backend modules/approvals/approval.routes.ts. */
export const approvalService = {
    // ── Admin › Automation › Approvals ──
    async processes(module: ApprovalModule): Promise<ApprovalProcess[]> {
        return (await apiClient.get<ApiResponse<ApprovalProcess[]>>(`${ADMIN}/processes?module=${module}`)).data;
    },
    async create(module: ApprovalModule, input: ApprovalProcessInput): Promise<ApprovalProcess> {
        return (await apiClient.post<ApiResponse<ApprovalProcess>>(`${ADMIN}/processes`, { module, ...input })).data;
    },
    async update(processId: string, input: ApprovalProcessInput, updatedAt: string): Promise<ApprovalProcess> {
        return (await apiClient.put<ApiResponse<ApprovalProcess>>(`${ADMIN}/processes/${id(processId)}`, { ...input, updatedAt })).data;
    },
    async setActive(processId: string, isActive: boolean, updatedAt: string): Promise<ApprovalProcess> {
        return (await apiClient.patch<ApiResponse<ApprovalProcess>>(`${ADMIN}/processes/${id(processId)}/active`, { isActive, updatedAt })).data;
    },
    async remove(processId: string): Promise<void> {
        await apiClient.delete(`${ADMIN}/processes/${id(processId)}`);
    },
    async reorder(module: ApprovalModule, ids: string[]): Promise<ApprovalProcess[]> {
        return (await apiClient.put<ApiResponse<ApprovalProcess[]>>(`${ADMIN}/processes/order`, { module, ids })).data;
    },
    async options(module: ApprovalModule): Promise<ApprovalOptions> {
        return (await apiClient.get<ApiResponse<ApprovalOptions>>(`${ADMIN}/options?module=${module}`)).data;
    },
    async log(q: ApprovalLogQuery): Promise<ApprovalRequestPage> {
        const params = new URLSearchParams({ limit: String(q.limit ?? 25) });
        if (q.module) params.set('module', q.module);
        if (q.status) params.set('status', q.status);
        if (q.processId) params.set('processId', q.processId);
        if (q.cursor) params.set('cursor', q.cursor);
        return (await apiClient.get<ApiResponse<ApprovalRequestPage>>(`${ADMIN}/requests?${params.toString()}`)).data;
    },

    // ── A person's approvals ──
    async summary(): Promise<ApprovalSummary> {
        return (await apiClient.get<ApiResponse<ApprovalSummary>>(`${BASE}/summary`)).data;
    },
    async mine(tab: MyApprovalsTab, cursor?: string): Promise<ApprovalRequestPage> {
        const params = new URLSearchParams({ tab, limit: '25' });
        if (cursor) params.set('cursor', cursor);
        return (await apiClient.get<ApiResponse<ApprovalRequestPage>>(`${BASE}/mine?${params.toString()}`)).data;
    },
    async request(requestId: string): Promise<ApprovalRequest> {
        return (await apiClient.get<ApiResponse<ApprovalRequest>>(`${BASE}/requests/${id(requestId)}`)).data;
    },
    async approve(requestId: string, comment: string | null): Promise<ApprovalRequest> {
        return (await apiClient.post<ApiResponse<ApprovalRequest>>(`${BASE}/requests/${id(requestId)}/approve`, { comment })).data;
    },
    async reject(requestId: string, comment: string): Promise<ApprovalRequest> {
        return (await apiClient.post<ApiResponse<ApprovalRequest>>(`${BASE}/requests/${id(requestId)}/reject`, { comment })).data;
    },
    async recall(requestId: string, comment: string | null): Promise<ApprovalRequest> {
        return (await apiClient.post<ApiResponse<ApprovalRequest>>(`${BASE}/requests/${id(requestId)}/recall`, { comment })).data;
    },
    async record(module: ApprovalModule, entityId: string): Promise<RecordApproval> {
        return (await apiClient.get<ApiResponse<RecordApproval>>(`${BASE}/records/${module}/${id(entityId)}`)).data;
    },
    async submit(module: ApprovalModule, entityId: string): Promise<RecordApproval> {
        return (await apiClient.post<ApiResponse<RecordApproval>>(`${BASE}/records/${module}/${id(entityId)}/submit`, {})).data;
    },
};
