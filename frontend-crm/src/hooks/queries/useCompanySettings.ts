import { useMemo } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { COMPANY_SETTINGS_SYNC_ENTITY, companySettingsService } from '@/services/companySettings.service';
import { notifyCrmUpdate } from '@/services/crmSync';
import { ENV } from '@/config/env';
import { companyQuotationPdfTemplates, issuingCompanyNames, type CompanySettingsDto, type SaveCompanyPayload, type SaveCompanySettingsPayload } from '@/types/companySettings.types';
import { DOCUMENT_SERIES_QUERY_KEY } from './useDocumentSeries';
import { FORM_CONFIGS_QUERY_KEY, useDropdownOptions } from './useFormConfigs';

export const COMPANY_SETTINGS_QUERY_KEY = ['company-settings'] as const;
export const COMPANIES_QUERY_KEY = ['company-settings', 'companies'] as const;
/** Under COMPANY_SETTINGS_QUERY_KEY, so a company settings sync refreshes the logo too. */
export const COMPANY_BRANDING_QUERY_KEY = ['company-settings', 'branding'] as const;
/** The built-in logo, shown while no company logo is uploaded (or the address can't be read). */
export const DEFAULT_LOGO_SRC = '/images/NIPL-Updated-Logo-Large.png';
/** Other users pick up an admin's change within this time (or on reload); tabs of the same browser at once (QueryProvider). */
const COMPANY_SETTINGS_STALE_MS = 30 * 60 * 1000;

/** The company details (Company State, financial year start, time zone, logo). */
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

/** Saves the financial year start month (ORG-01); Document Series shows it, so its page refreshes too. */
export function useSaveCompanySettings() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (payload: SaveCompanySettingsPayload) => companySettingsService.save(payload),
        onSuccess: (dto: CompanySettingsDto) => {
            queryClient.setQueryData(COMPANY_SETTINGS_QUERY_KEY, dto);
            void queryClient.invalidateQueries({ queryKey: DOCUMENT_SERIES_QUERY_KEY });
            notifyCrmUpdate(COMPANY_SETTINGS_SYNC_ENTITY);
        },
    });
}

/** Uploads (a file) or removes (null) the company logo: the header and sign-in page pick it up at once. */
export function useSaveCompanyLogo() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (file: File | null) => (file ? companySettingsService.saveLogo(file) : companySettingsService.removeLogo()),
        onSuccess: (dto: CompanySettingsDto) => {
            queryClient.setQueryData(COMPANY_SETTINGS_QUERY_KEY, dto);
            queryClient.setQueryData(COMPANY_BRANDING_QUERY_KEY, { logoUrl: dto.logo?.url ?? '' });
            notifyCrmUpdate(COMPANY_SETTINGS_SYNC_ENTITY);
        },
    });
}

/**
 * The logo to show in the app header and on the sign-in page (no sign-in needed): the company logo, else the built-in
 * one. null only while the first read is in flight, so the built-in logo doesn't flash before the company's.
 */
export function useCompanyLogoSrc(): string | null {
    const query = useQuery({
        queryKey: COMPANY_BRANDING_QUERY_KEY,
        queryFn: () => companySettingsService.branding(),
        staleTime: COMPANY_SETTINGS_STALE_MS,
        retry: false,
    });
    if (query.isPending) return null;
    return companyLogoSrc(query.data?.logoUrl);
}

/** An image address for the company logo's API path (the API may be on another host), else the built-in logo. */
export function companyLogoSrc(logoUrl: string | null | undefined): string {
    return logoUrl ? `${ENV.API_URL}${logoUrl}` : DEFAULT_LOGO_SRC;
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
 * The quotation form's Issuing Company options (CRM-381): the active companies of Admin › Company Details, read afresh
 * each time a form opens so a branch an admin just added (or switched off) shows at once, in every user's browser. The
 * Issuing Company dropdown's options (`fallback` before they load) only until the companies arrive. `principal` is the
 * principal company's name once known (a new quotation's default).
 */
export function useIssuingCompanyOptions(fallback: readonly string[]): { options: string[]; principal: string | null } {
    const dropdown = useDropdownOptions('quote_company', fallback, 'quotations');
    const { data } = useQuery({
        queryKey: COMPANIES_QUERY_KEY,
        queryFn: () => companySettingsService.listCompanies(),
        staleTime: COMPANY_SETTINGS_STALE_MS,
        refetchOnMount: 'always',
    });
    return useMemo(() => {
        const names = data ? issuingCompanyNames(data, dropdown) : [];
        const principal = data?.find((c) => c.kind === 'principal' && c.isActive)?.companyName ?? null;
        return { options: names.length ? names : dropdown, principal };
    }, [data, dropdown]);
}

const NO_TEMPLATES: string[] = [];

/** The Quotation PDF templates a quotation issued from `company` may print with (Admin › PDF Templates, CRM-359); empty = every active one. */
export function useQuotationPdfTemplates(company: string | null | undefined): string[] {
    const { data } = useCompanies();
    const ids = companyQuotationPdfTemplates(data, company);
    return ids.length ? ids : NO_TEMPLATES;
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
/** Admin › PDF Templates' Companies column (CRM-358): the issuing companies that print with a Quotation template. */
export const useSetQuotationTemplateCompanies = () =>
    useCompanyMutation(({ templateId, companyIds }: { templateId: string; companyIds: string[] }) => companySettingsService.setQuotationTemplateCompanies(templateId, companyIds));
export const useMakePrincipalCompany = () => useCompanyMutation((id: string) => companySettingsService.makePrincipal(id));
