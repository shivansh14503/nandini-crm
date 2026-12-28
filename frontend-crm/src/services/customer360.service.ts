import type { ApiResponse } from '@/types/api.types';
import type { Customer360Dto, CustomerHealthDto, HealthReasonKind, HealthView, Record360, Timeline360Dto, TimelineKind } from '@/types/customer360.types';
import { apiClient } from './apiClient';
import { fetchBinary, parseContentDispositionFileName } from './binaryFetch';

const BASE = '/api/customer-360';
const base = (organizationId: string) => `${BASE}/${encodeURIComponent(organizationId)}`;
const EXPORT_TIMEOUT_MS = 2 * 60_000;

/** What the Customer health list is narrowed to; null = any. */
export interface HealthFilter {
    level: HealthView;
    why: HealthReasonKind | null;
    /** Username. */
    owner: string | null;
}
const healthParams = ({ level, why, owner }: HealthFilter) => ({ level, ...(why ? { why } : {}), ...(owner ? { owner } : {}) });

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
    /** The customers of the user's organization list and how they are doing, who needs us most first. */
    async health(filter: HealthFilter, { offset, limit }: { offset: number; limit: number }): Promise<CustomerHealthDto> {
        const params = new URLSearchParams({ ...healthParams(filter), offset: String(offset), limit: String(limit) });
        return (await apiClient.get<ApiResponse<CustomerHealthDto>>(`${BASE}/health?${params}`)).data;
    },
    /** The same customers as an Excel file. */
    async healthFile(filter: HealthFilter): Promise<{ blob: Blob; fileName: string }> {
        const res = await fetchBinary(`${BASE}/health/export?${new URLSearchParams(healthParams(filter))}`, { accept: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }, { timeoutMs: EXPORT_TIMEOUT_MS, timeoutMessage: 'The export took too long. Try again.' });
        return { blob: await res.blob(), fileName: parseContentDispositionFileName(res.headers.get('Content-Disposition'), 'Customer health.xlsx') };
    },
    /** Notifies whoever has to do one of the things we owe the customer. */
    async remind(organizationId: string, { module, id }: Record360): Promise<{ remindedAt: string }> {
        return (await apiClient.post<ApiResponse<{ remindedAt: string }>>(`${base(organizationId)}/remind`, { module, id })).data;
    },
};
