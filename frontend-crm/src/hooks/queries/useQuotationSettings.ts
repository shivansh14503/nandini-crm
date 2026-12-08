import { useQuery } from '@tanstack/react-query';
import { quotationSettingsService } from '@/services/quotationSettings.service';
import { companyQuotationDefaults, QUOTATION_SETTINGS_KEY, type QuotationSettings } from '@/types/quotationSettings.types';
import { useAdminSetting } from './useAdminSetting';

export const quotationSettingsKeys = { all: ['quotation-settings'] as const };

/** What new opportunities and quotations start with (SAL-01). Rarely changes: 5 minutes fresh. */
export function useQuotationSettings({ enabled = true }: { enabled?: boolean } = {}) {
    return useQuery({ queryKey: quotationSettingsKeys.all, queryFn: () => quotationSettingsService.get(), enabled, staleTime: 5 * 60 * 1000 });
}

/** The stored `sales.quotationSettings` setting (Admin › Quotation Settings). */
export const useQuotationSettingsSetting = () => useAdminSetting<QuotationSettings>(QUOTATION_SETTINGS_KEY);

/** The PDF template a quotation issued from `company` prints with unless the user picks another; null = the default. */
export function useQuotationPdfTemplate(company: string | null | undefined): string | null {
    const { data } = useQuotationSettings();
    return companyQuotationDefaults(data, company)?.pdfTemplateId ?? null;
}
