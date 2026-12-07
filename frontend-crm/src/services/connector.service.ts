import type { ApiResponse } from '../types/api.types';
import type { Connector, QevKeyTest } from '../types/connector.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/connectors';

/** Admin › Integrations hub (INT-07): backend modules/connectors/connector.routes.ts. */
export const connectorService = {
    async list(): Promise<Connector[]> {
        return (await apiClient.get<ApiResponse<Connector[]>>(ADMIN)).data;
    },
    async saveQev(body: { enabled?: boolean; apiKey?: string }): Promise<Connector> {
        return (await apiClient.put<ApiResponse<Connector>>(`${ADMIN}/quickemailverification`, body)).data;
    },
    async removeQevKey(): Promise<Connector> {
        return (await apiClient.delete<ApiResponse<Connector>>(`${ADMIN}/quickemailverification/key`)).data;
    },
    async testQev(apiKey?: string): Promise<QevKeyTest> {
        return (await apiClient.post<ApiResponse<QevKeyTest>>(`${ADMIN}/quickemailverification/test`, apiKey ? { apiKey } : {})).data;
    },
};
