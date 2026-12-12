import type { ApiResponse } from '../types/api.types';
import type { SlaPolicy, SlaPolicyInput, SlaPolicyOptions, SlaReport, SlaReportDays } from '../types/sla.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/sla-policies';
const id = encodeURIComponent;

/** SLA policies (AUT-04): backend modules/sla/sla.routes.ts. */
export const slaPolicyService = {
    async list(): Promise<SlaPolicy[]> {
        return (await apiClient.get<ApiResponse<SlaPolicy[]>>(ADMIN)).data;
    },
    async options(): Promise<SlaPolicyOptions> {
        return (await apiClient.get<ApiResponse<SlaPolicyOptions>>(`${ADMIN}/options`)).data;
    },
    async create(input: SlaPolicyInput): Promise<SlaPolicy> {
        return (await apiClient.post<ApiResponse<SlaPolicy>>(ADMIN, input)).data;
    },
    async update(policyId: string, input: SlaPolicyInput, updatedAt: string): Promise<SlaPolicy> {
        return (await apiClient.put<ApiResponse<SlaPolicy>>(`${ADMIN}/${id(policyId)}`, { ...input, updatedAt })).data;
    },
    async setActive(policyId: string, isActive: boolean, updatedAt: string): Promise<SlaPolicy> {
        return (await apiClient.patch<ApiResponse<SlaPolicy>>(`${ADMIN}/${id(policyId)}/active`, { isActive, updatedAt })).data;
    },
    async remove(policyId: string): Promise<void> {
        await apiClient.delete(`${ADMIN}/${id(policyId)}`);
    },
    async report(days: SlaReportDays): Promise<SlaReport> {
        return (await apiClient.get<ApiResponse<SlaReport>>(`${ADMIN}/report?days=${days}`)).data;
    },
    async reorder(ids: string[]): Promise<SlaPolicy[]> {
        return (await apiClient.put<ApiResponse<SlaPolicy[]>>(`${ADMIN}/order`, { ids })).data;
    },
};
