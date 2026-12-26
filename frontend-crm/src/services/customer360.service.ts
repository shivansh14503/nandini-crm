import type { ApiResponse } from '@/types/api.types';
import type { Customer360Dto, Record360, Timeline360Dto, TimelineKind } from '@/types/customer360.types';
import { apiClient } from './apiClient';

const base = (organizationId: string) => `/api/customer-360/${encodeURIComponent(organizationId)}`;

/** Customer 360 (epic CRM-716): backend modules/customer-360/customer360.routes.ts. */
export const customer360Service = {
    async overview(organizationId: string): Promise<Customer360Dto> {
        return (await apiClient.get<ApiResponse<Customer360Dto>>(base(organizationId))).data;
    },
    /** What happened, the latest first. `kind` null = everything. */
    async timeline(organizationId: string, { kind, offset, limit }: { kind: TimelineKind | null; offset: number; limit: number }): Promise<Timeline360Dto> {
        const params = new URLSearchParams({ offset: String(offset), limit: String(limit), ...(kind ? { kind } : {}) });
        return (await apiClient.get<ApiResponse<Timeline360Dto>>(`${base(organizationId)}/timeline?${params}`)).data;
    },
    /** Notifies whoever has to do one of the things we owe the customer. */
    async remind(organizationId: string, { module, id }: Record360): Promise<{ remindedAt: string }> {
        return (await apiClient.post<ApiResponse<{ remindedAt: string }>>(`${base(organizationId)}/remind`, { module, id })).data;
    },
};
