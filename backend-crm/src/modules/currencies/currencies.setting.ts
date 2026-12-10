import { z } from 'zod';
import { defineSetting } from '../settings/settings.registry.js';
import { FOREIGN_CURRENCY_CODES, MAX_EXCHANGE_RATE, roundRate, SMALL_RATE_DECIMALS } from './currency.catalog.js';

/**
 * Currencies (admin plan ORG-04, Jira CRM-291; Admin › Company Formats › Currencies): which currencies the quotation Currency
 * dropdown offers besides INR, the exchange rate sources, how often rates are fetched again, and fixed rates an admin
 * sets instead of the fetched ones. A company setting of the settings registry (Company area; versioned saves, audited
 * as Configuration). Frontend `types/currency.types.ts` mirrors the key, the sources, the refresh choices and the default.
 */

/** Rate sources, tried in this order: Frankfurter first, ExchangeRate-API's open access endpoint as the fallback. */
export const RATE_SOURCES = ['frankfurter', 'openErApi'] as const;
export type RateSource = (typeof RATE_SOURCES)[number];

/** How often the rates are fetched again (hours). Both sources publish once a day. */
export const REFRESH_HOURS = [6, 12, 24] as const;

export interface CurrencySettings {
    /** Codes the quotation Currency dropdown offers after INR, in this order. INR is always offered. */
    quotationCurrencies: string[];
    /** Each source on or off. With both off, only fixed rates (and rates typed on the quotation) are used. */
    sources: Record<RateSource, boolean>;
    refreshHours: (typeof REFRESH_HOURS)[number];
    /** Rupees for one unit, set by an admin: used instead of the fetched rate for that currency. */
    fixedRates: Record<string, number>;
}

const foreignCode = z.enum(FOREIGN_CURRENCY_CODES as [string, ...string[]], { error: 'Pick a currency from the list.' });

/**
 * Rupees for one unit: more than 0, at most 1,000,000, rounded to 2 decimals (6 below ₹1; CRM-382: a rate saved with
 * more before then reads rounded). Shared with the quotation's Exchange Rate.
 */
export const exchangeRateSchema = (label = 'Exchange Rate') =>
    z.coerce
        .number({ error: `${label} must be a number.` })
        .refine(Number.isFinite, { message: `${label} must be a number.` })
        .refine((value) => value > 0, { message: `${label} must be more than 0.` })
        .refine((value) => value <= MAX_EXCHANGE_RATE, { message: `${label} is too large.` })
        .transform(roundRate)
        .refine((value) => value > 0, { message: `${label} must be at least ${(10 ** -SMALL_RATE_DECIMALS).toFixed(SMALL_RATE_DECIMALS)}.` });

export const currencySettingsSchema = z
    .object({
        quotationCurrencies: z.array(foreignCode).max(FOREIGN_CURRENCY_CODES.length),
        sources: z.object({ frankfurter: z.boolean(), openErApi: z.boolean() }),
        refreshHours: z.union([z.literal(REFRESH_HOURS[0]), z.literal(REFRESH_HOURS[1]), z.literal(REFRESH_HOURS[2])], { error: 'Pick 6, 12 or 24 hours.' }),
        fixedRates: z.record(z.string(), exchangeRateSchema('Fixed rate')),
    })
    .superRefine((value, ctx) => {
        const seen = new Set<string>();
        value.quotationCurrencies.forEach((code, i) => {
            if (seen.has(code)) ctx.addIssue({ code: 'custom', path: ['quotationCurrencies', i], message: `${code} is listed twice.` });
            seen.add(code);
        });
        for (const code of Object.keys(value.fixedRates)) {
            if (!FOREIGN_CURRENCY_CODES.includes(code)) ctx.addIssue({ code: 'custom', path: ['fixedRates', code], message: `${code} is not a currency of the list.` });
        }
    }) satisfies z.ZodType<CurrencySettings>;

/** Built-in: the four currencies the dropdown offered before CRM-291, both sources on, a fresh fetch every 12 hours. */
export const defaultCurrencySettings = (): CurrencySettings => ({
    quotationCurrencies: ['USD', 'EUR', 'GBP', 'AED'],
    sources: { frankfurter: true, openErApi: true },
    refreshHours: 12,
    fixedRates: {},
});

export const CURRENCIES_SETTING = defineSetting<CurrencySettings>({
    key: 'company.currencies',
    area: 'company',
    label: 'Currencies',
    schema: currencySettingsSchema,
    defaultValue: defaultCurrencySettings,
});
