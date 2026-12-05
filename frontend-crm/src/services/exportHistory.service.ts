import type { ApiResponse } from '../types/api.types';
import { apiClient } from './apiClient';

/** Admin › Data › Export history (DAT-05 PR A, `/api/admin/exports`). Mirrors backend exports/exportHistory.service.ts. */

export interface ExportHistoryItem {
    id: string;
    at: string;
    user: string;
    role: string | null;
    impersonatedBy: string | null;
    /** The Audit Log module key (`leads`, `partner-companies`, `documents` …). */
    module: string;
    moduleLabel: string;
    rows: number;
    total: number;
    truncated: boolean;
    limitedBy: 'role' | 'system' | null;
    selection: 'ids' | 'view' | null;
    ipAddress: string | null;
}

export interface ExportHistoryFilters {
    module?: string | null;
    user?: string | null;
    from?: string | null;
    to?: string | null;
    truncated?: boolean;
}

export interface ExportHistoryPage {
    items: ExportHistoryItem[];
    nextCursor: string | null;
}

export const exportHistoryService = {
    async list(filters: ExportHistoryFilters, cursor?: string | null): Promise<ExportHistoryPage> {
        const params = new URLSearchParams();
        if (filters.module) params.set('module', filters.module);
        if (filters.user) params.set('user', filters.user);
        if (filters.from) params.set('from', filters.from);
        if (filters.to) params.set('to', filters.to);
        if (filters.truncated) params.set('truncated', 'true');
        if (cursor) params.set('cursor', cursor);
        params.set('limit', '25');
        const res = await apiClient.get<ApiResponse<ExportHistoryPage>>(`/api/admin/exports?${params.toString()}`);
        return res.data;
    },
};
