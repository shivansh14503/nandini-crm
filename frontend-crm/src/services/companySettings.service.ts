import type { ApiResponse } from '../types/api.types';
import type { Company, CompanyBranding, CompanyLogoUpload, CompanySettingsDto, SaveCompanyPayload, SaveCompanySettingsPayload } from '../types/companySettings.types';
import type { PdfAsset } from '../types/pdfTemplate.types';
import { ApiClientError, apiClient } from './apiClient';
import { pdfTemplateService } from './pdfTemplate.service';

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
    /** Uploads a PNG / JPEG / WebP file (at most 1 MB) as the company logo. */
    async saveLogo(file: File): Promise<CompanySettingsDto> {
        const data = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result));
            reader.onerror = () => reject(new ApiClientError('Could not read the file.', undefined, { message: 'Could not read the file.' }));
            reader.readAsDataURL(file);
        });
        const payload = { fileName: file.name, mimeType: file.type, data } as CompanyLogoUpload;
        const res = await apiClient.put<ApiResponse<CompanySettingsDto>>(`${BASE}/logo`, payload);
        return res.data;
    },
    async removeLogo(): Promise<CompanySettingsDto> {
        const res = await apiClient.delete<ApiResponse<CompanySettingsDto>>(`${BASE}/logo`);
        return res.data;
    },
    /** The logo's address without sign-in (the sign-in page and the app header). */
    async branding(): Promise<CompanyBranding> {
        const res = await apiClient.get<ApiResponse<CompanyBranding>>('/api/public/company/branding');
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
    /** POST /companies/images: a company's logo or seal, kept in the PDF image store; returns its key. */
    uploadCompanyImage: (file: File): Promise<PdfAsset> => pdfTemplateService.uploadAsset(file, `${BASE}/companies/images`),

    /** PUT /api/pdf-templates/:id/companies (CRM-358): exactly these companies print their quotations with the template. */
    async setQuotationTemplateCompanies(templateId: string, companyIds: string[]): Promise<Company[]> {
        const res = await apiClient.put<ApiResponse<Company[]>>(`/api/pdf-templates/${encodeURIComponent(templateId)}/companies`, { companyIds });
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
