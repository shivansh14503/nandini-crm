/**
 * Currencies and exchange rates (admin plan ORG-04, Jira CRM-291). Mirrors backend modules/currencies
 * (contractSync.test.ts checks the setting key, the sources, the refresh choices and the default).
 */

export const CURRENCIES_SETTING_KEY = 'company.currencies';

/** Rate sources, tried in this order: Frankfurter first, ExchangeRate-API as the fallback. */
export const RATE_SOURCES = ['frankfurter', 'openErApi'] as const;
export type RateSource = (typeof RATE_SOURCES)[number];

export const RATE_SOURCE_LABELS: Record<RateSource, string> = { frankfurter: 'Frankfurter', openErApi: 'ExchangeRate-API' };

/** Each source's site, and what it is. ExchangeRate-API asks pages that show its rates to credit it with this link. */
export const RATE_SOURCE_INFO: Record<RateSource, { href: string; description: string }> = {
    frankfurter: {
        href: 'https://frankfurter.dev',
        description: 'Central bank reference rates (European Central Bank and others), published once a working day. Free, no key.',
    },
    openErApi: {
        href: 'https://www.exchangerate-api.com',
        description: 'Daily rates from ExchangeRate-API’s open access. Free, no key; used for any currency the first source didn’t quote.',
    },
};

/** How often the rates are fetched again (hours). */
export const REFRESH_HOURS = [6, 12, 24] as const;

export interface CurrencySettings {
    /** Codes the quotation Currency dropdown offers after INR, in this order. */
    quotationCurrencies: string[];
    sources: Record<RateSource, boolean>;
    refreshHours: (typeof REFRESH_HOURS)[number];
    /** Rupees for one unit, set by an admin instead of the fetched rate. */
    fixedRates: Record<string, number>;
}

/** Built-in: USD, EUR, GBP and AED, both sources on, a fresh fetch every 12 hours. */
export const defaultCurrencySettings = (): CurrencySettings => ({
    quotationCurrencies: ['USD', 'EUR', 'GBP', 'AED'],
    sources: { frankfurter: true, openErApi: true },
    refreshHours: 12,
    fixedRates: {},
});

/** Where a currency's starting rate comes from. */
export type RateOrigin = 'fixed' | RateSource;

/** One option of the quotation Currency dropdown (`GET /api/currencies`). */
export interface QuotationCurrency {
    code: string;
    name: string;
    symbol: string;
    /** Rupees for one unit (1 for INR); null when no source quoted it and no fixed rate is set. */
    rate: number | null;
    rateOrigin: RateOrigin | null;
    rateDate: string | null;
}

export interface QuotationCurrencies {
    base: string;
    currencies: QuotationCurrency[];
    fetchedAt: string | null;
}

export interface CurrencyAdminRow {
    code: string;
    name: string;
    symbol: string;
    fetchedRate: number | null;
    fetchedSource: RateSource | null;
    rateDate: string | null;
}

export interface RateSourceStatus {
    key: RateSource;
    label: string;
    enabled: boolean;
    lastOkAt: string | null;
    lastError: string | null;
    lastErrorAt: string | null;
}

/** `GET /api/admin/currencies`. */
export interface CurrencyOverview {
    base: string;
    fetchedAt: string | null;
    lastAttemptAt: string | null;
    nextRefreshAt: string | null;
    sources: RateSourceStatus[];
    currencies: CurrencyAdminRow[];
}

export interface RefreshOutcome {
    ok: boolean;
    results: { source: RateSource; label: string; ok: boolean; count: number; error: string | null }[];
}

export interface SourceTest {
    source: RateSource;
    label: string;
    ok: boolean;
    error: string | null;
    ms: number;
    rateDate: string | null;
    rates: Record<string, number>;
}
