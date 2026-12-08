import type { ApiResponse } from '../types/api.types';
import type { CurrencyOverview, QuotationCurrencies, RateSource, RefreshOutcome, SourceTest } from '../types/currency.types';
import { apiClient } from './apiClient';

/** Currencies and exchange rates (ORG-04, Jira CRM-291): backend modules/currencies/currency.routes.ts. */
export const currencyService = {
    /** The quotation Currency dropdown: INR, then the admin's currencies, each with the rate a quotation starts with. */
    async forQuotations(): Promise<QuotationCurrencies> {
        return (await apiClient.get<ApiResponse<QuotationCurrencies>>('/api/currencies')).data;
    },

    /** Admin › Company Formats › Currencies: the fetched rates of every currency and how the sources are doing. */
    async overview(): Promise<CurrencyOverview> {
        return (await apiClient.get<ApiResponse<CurrencyOverview>>('/api/admin/currencies')).data;
    },

    /** Fetches the rates now. */
    async refresh(): Promise<CurrencyOverview & { outcome: RefreshOutcome }> {
        return (await apiClient.post<ApiResponse<CurrencyOverview & { outcome: RefreshOutcome }>>('/api/admin/currencies/refresh', {})).data;
    },

    /** Asks one source for today's rates; saves nothing. */
    async test(source: RateSource): Promise<SourceTest> {
        return (await apiClient.post<ApiResponse<SourceTest>>('/api/admin/currencies/test', { source })).data;
    },
};
