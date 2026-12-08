import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { currencyService } from '@/services/currency.service';
import { CURRENCIES_SETTING_KEY, type CurrencyOverview, type CurrencySettings } from '@/types/currency.types';
import { useAdminSetting } from './useAdminSetting';

export const currencyKeys = {
    all: ['currencies'] as const,
    quotation: ['currencies', 'quotation'] as const,
    overview: ['currencies', 'admin-overview'] as const,
};

/** The quotation Currency dropdown with starting rates (ORG-04). Rates change once a day: 10 minutes fresh. */
export function useQuotationCurrencies(enabled = true) {
    return useQuery({ queryKey: currencyKeys.quotation, queryFn: () => currencyService.forQuotations(), enabled, staleTime: 10 * 60 * 1000 });
}

/** The `company.currencies` company setting. */
export const useCurrencySettings = () => useAdminSetting<CurrencySettings>(CURRENCIES_SETTING_KEY);

/** Admin › Company Formats › Currencies: fetched rates and source health. */
export function useCurrencyOverview() {
    return useQuery({ queryKey: currencyKeys.overview, queryFn: () => currencyService.overview() });
}

/** Fetch the rates now; the overview and the quotation dropdown follow. */
export function useRefreshRates() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: () => currencyService.refresh(),
        onSuccess: (result) => {
            queryClient.setQueryData<CurrencyOverview>(currencyKeys.overview, {
                base: result.base,
                fetchedAt: result.fetchedAt,
                lastAttemptAt: result.lastAttemptAt,
                nextRefreshAt: result.nextRefreshAt,
                sources: result.sources,
                currencies: result.currencies,
            });
            void queryClient.invalidateQueries({ queryKey: currencyKeys.quotation });
        },
    });
}

export function useTestRateSource() {
    return useMutation({ mutationFn: currencyService.test });
}
