import type { ApiResponse } from '../types/api.types';
import type { Company, CompanySettingsDto, SaveCompanyPayload, SaveCompanySettingsPayload } from '../types/companySettings.types';
import { apiClient } from './apiClient';

const BASE = '/api/company-settings';

/** Sync event name: other tabs refetch the company details when an admin saves them. */
export const COMPANY_SETTINGS_SYNC_ENTITY = 'company-settings';

/** Company details (/api/company-settings: any signed-in user reads, admins save). */
export const companySettingsService = {
    async get(): Promise<CompanySettingsDto> {
        const res = await apiClient.get<ApiResponse<CompanySettingsDto>>(BASE);
        return res.data;
    },
    async save(payload: SaveCompanySettingsPayload): Promise<CompanySettingsDto> {
        const res = await apiClient.put<ApiResponse<CompanySettingsDto>>(BASE, payload);
        return res.data;
    },

    /** Principal company first, then branches (inactive included). */
    async listCompanies(): Promise<Company[]> {
        const res = await apiClient.get<ApiResponse<Company[]>>(`${BASE}/companies`);
        return res.data;
    },
    async createCompany(payload: SaveCompanyPayload): Promise<Company> {
        const res = await apiClient.post<ApiResponse<Company>>(`${BASE}/companies`, payload);
        return res.data;
    },
    async updateCompany(id: string, payload: SaveCompanyPayload): Promise<Company> {
        const res = await apiClient.put<ApiResponse<Company>>(`${BASE}/companies/${encodeURIComponent(id)}`, payload);
        return res.data;
    },
    async setCompanyActive(id: string, isActive: boolean): Promise<Company> {
        const res = await apiClient.patch<ApiResponse<Company>>(`${BASE}/companies/${encodeURIComponent(id)}/status`, { isActive });
        return res.data;
    },
    async makePrincipal(id: string): Promise<Company> {
        const res = await apiClient.post<ApiResponse<Company>>(`${BASE}/companies/${encodeURIComponent(id)}/make-principal`, {});
        return res.data;
    },
};
