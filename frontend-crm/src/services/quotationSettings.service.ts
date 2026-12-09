import type { ApiResponse } from '../types/api.types';
import type { QuotationSettingsDto } from '../types/quotationSettings.types';
import { apiClient } from './apiClient';

/** Quotation settings (SAL-01): backend modules/quotation-settings/quotationSettings.routes.ts. */
export const quotationSettingsService = {
    /** Default Round Off and each issuing company's quotation defaults, for the opportunity and quotation forms. */
    async get(): Promise<QuotationSettingsDto> {
        return (await apiClient.get<ApiResponse<QuotationSettingsDto>>('/api/quotation-settings')).data;
    },
};
