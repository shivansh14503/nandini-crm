import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COMPANY_SETTINGS_SYNC_ENTITY, companySettingsService } from '@/services/companySettings.service';
import { notifyCrmUpdate } from '@/services/crmSync';
import type { CompanySettingsDto, SaveCompanyPayload, SaveCompanySettingsPayload } from '@/types/companySettings.types';
import { FORM_CONFIGS_QUERY_KEY } from './useFormConfigs';

export const COMPANY_SETTINGS_QUERY_KEY = ['company-settings'] as const;
export const COMPANIES_QUERY_KEY = ['company-settings', 'companies'] as const;
/** Other users pick up an admin's change within this time (or on reload); tabs of the same browser at once (QueryProvider). */
const COMPANY_SETTINGS_STALE_MS = 30 * 60 * 1000;

/** The company details (Company State). */
export function useCompanySettings({ enabled = true }: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: COMPANY_SETTINGS_QUERY_KEY,
        queryFn: () => companySettingsService.get(),
        staleTime: COMPANY_SETTINGS_STALE_MS,
        enabled,
    });
}

/** Our company's state ('' while not set or loading): line items charge IGST outside it, CGST + SGST within it. */
export function useCompanyState(): string {
    return useCompanySettings().data?.companyState ?? '';
}

export function useSaveCompanySettings() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (payload: SaveCompanySettingsPayload) => companySettingsService.save(payload),
        onSuccess: (dto: CompanySettingsDto) => {
            queryClient.setQueryData(COMPANY_SETTINGS_QUERY_KEY, dto);
            // QueryProvider also refetches opportunities and quotations: records saved without a company state took the GST split.
            notifyCrmUpdate(COMPANY_SETTINGS_SYNC_ENTITY);
        },
    });
}

/** Our principal and branch companies (Admin › Company Details, Jira CRM-195). */
export function useCompanies({ enabled = true }: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: COMPANIES_QUERY_KEY,
        queryFn: () => companySettingsService.listCompanies(),
        staleTime: COMPANY_SETTINGS_STALE_MS,
        enabled,
    });
}

/**
 * A company write: the companies, the Company State (the principal's State) and the Issuing Company dropdown options
 * all change, here and (through the sync event) in other tabs.
 */
function useCompanyMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: fn,
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: COMPANY_SETTINGS_QUERY_KEY });
            void queryClient.invalidateQueries({ queryKey: FORM_CONFIGS_QUERY_KEY });
            notifyCrmUpdate(COMPANY_SETTINGS_SYNC_ENTITY);
        },
    });
}

export const useCreateCompany = () => useCompanyMutation((payload: SaveCompanyPayload) => companySettingsService.createCompany(payload));
export const useUpdateCompany = () =>
    useCompanyMutation(({ id, payload }: { id: string; payload: SaveCompanyPayload }) => companySettingsService.updateCompany(id, payload));
export const useSetCompanyActive = () =>
    useCompanyMutation(({ id, isActive }: { id: string; isActive: boolean }) => companySettingsService.setCompanyActive(id, isActive));
export const useMakePrincipalCompany = () => useCompanyMutation((id: string) => companySettingsService.makePrincipal(id));
