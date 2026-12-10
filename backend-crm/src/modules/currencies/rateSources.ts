import { logger } from '../../config/logger.js';
import { BASE_CURRENCY, roundRate } from './currency.catalog.js';
import type { RateSource } from './currencies.setting.js';

/**
 * The exchange rate sources of Admin › Company Formats › Currencies (ORG-04, Jira CRM-291). Neither needs a key or a sign-up.
 *
 * - Frankfurter (https://frankfurter.dev): free, also for commercial use, no quotas (only abuse limits); central bank
 *   reference rates (the European Central Bank's and others'), published once a working day.
 *   `GET https://api.frankfurter.dev/v2/rates?base=INR&quotes=USD,EUR` → `[{ date, base, quote, rate }]`, `rate` being
 *   units of `quote` for one rupee.
 * - ExchangeRate-API open access (https://www.exchangerate-api.com/docs/free): free, updated once a day, rate limited
 *   (429 for 20 minutes when overused), and pages that show its rates must credit it ("Rates By Exchange Rate API").
 *   `GET https://open.er-api.com/v6/latest/INR` → `{ result: 'success', time_last_update_unix, rates: { USD: 0.0118 } }`.
 *
 * Both quote foreign units per rupee: the CRM stores the inverse, rupees for one unit, to 2 decimals (CRM-382).
 */

export const RATE_SOURCE_LABELS: Record<RateSource, string> = {
    frankfurter: 'Frankfurter',
    openErApi: 'ExchangeRate-API',
};

export const FRANKFURTER_URL = 'https://api.frankfurter.dev/v2/rates';
export const OPEN_ER_API_URL = `https://open.er-api.com/v6/latest/${BASE_CURRENCY}`;
const TIMEOUT_MS = 10_000;

/** Rupees for one unit of each currency the source quoted, and the day its rates are for. */
export interface SourceRates {
    rates: Record<string, number>;
    /** `YYYY-MM-DD`. */
    rateDate: string;
}

export type SourceResult = ({ ok: true } & SourceRates) | { ok: false; error: string };

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Rupees for one unit from "units for one rupee"; null for a value that isn't a positive number. */
function inverse(unitsPerRupee: unknown): number | null {
    const n = typeof unitsPerRupee === 'number' ? unitsPerRupee : Number.NaN;
    if (!Number.isFinite(n) || n <= 0) return null;
    const rate = roundRate(1 / n);
    return rate > 0 ? rate : null;
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** Frankfurter's answer, kept to `wanted` (pure). */
export function parseFrankfurter(body: unknown, wanted: readonly string[]): SourceResult {
    if (!Array.isArray(body)) return { ok: false, error: 'Frankfurter sent an answer the CRM does not understand.' };
    const rates: Record<string, number> = {};
    let rateDate = '';
    for (const row of body) {
        if (!isRecord(row) || row.base !== BASE_CURRENCY || typeof row.quote !== 'string' || !wanted.includes(row.quote)) continue;
        const rate = inverse(row.rate);
        if (rate === null) continue;
        rates[row.quote] = rate;
        if (typeof row.date === 'string' && DAY.test(row.date) && row.date > rateDate) rateDate = row.date;
    }
    if (Object.keys(rates).length === 0) return { ok: false, error: 'Frankfurter sent no rates for these currencies.' };
    return { ok: true, rates, rateDate: rateDate || new Date().toISOString().slice(0, 10) };
}

/** ExchangeRate-API's answer, kept to `wanted` (pure). */
export function parseOpenErApi(body: unknown, wanted: readonly string[]): SourceResult {
    if (!isRecord(body)) return { ok: false, error: 'ExchangeRate-API sent an answer the CRM does not understand.' };
    if (body.result !== 'success') {
        const kind = typeof body['error-type'] === 'string' ? ` (${body['error-type']})` : '';
        return { ok: false, error: `ExchangeRate-API refused the request${kind}.` };
    }
    if (!isRecord(body.rates)) return { ok: false, error: 'ExchangeRate-API sent no rates.' };
    const rates: Record<string, number> = {};
    for (const code of wanted) {
        const rate = inverse(body.rates[code]);
        if (rate !== null) rates[code] = rate;
    }
    if (Object.keys(rates).length === 0) return { ok: false, error: 'ExchangeRate-API sent no rates for these currencies.' };
    const updated = typeof body.time_last_update_unix === 'number' ? new Date(body.time_last_update_unix * 1000) : new Date();
    return { ok: true, rates, rateDate: updated.toISOString().slice(0, 10) };
}

/** A failed HTTP answer as a short message (pure). */
export function httpFailure(source: RateSource, status: number): string {
    const name = RATE_SOURCE_LABELS[source];
    if (status === 429) return `${name} says too many requests were made. It is tried again at the next refresh.`;
    if (status >= 500) return `${name} had an error (HTTP ${status}). It is tried again at the next refresh.`;
    return `${name} refused the request (HTTP ${status}).`;
}

/** What a failed `fetch` ran into, e.g. `ENOTFOUND api.frankfurter.dev` or `TimeoutError` (pure). */
export function networkCause(err: unknown): string {
    if (!(err instanceof Error)) return String(err);
    const cause = (err as Error & { cause?: unknown }).cause;
    if (cause instanceof Error) {
        const code = (cause as Error & { code?: string }).code;
        return [code, cause.message].filter(Boolean).join(' ');
    }
    return err.name === 'Error' ? err.message : `${err.name}: ${err.message}`;
}

async function getJson(source: RateSource, url: string): Promise<{ ok: true; body: unknown } | { ok: false; error: string }> {
    try {
        const response = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (!response.ok) return { ok: false, error: httpFailure(source, response.status) };
        return { ok: true, body: await response.json() };
    } catch (err) {
        const timedOut = err instanceof Error && (err.name === 'TimeoutError' || err.name === 'AbortError');
        // The real cause (DNS, refused, TLS, proxy…) is only in the server log; the admin sees the short message (CRM-375).
        logger.warn({ source, url, cause: networkCause(err) }, 'Exchange rate source request failed');
        return { ok: false, error: timedOut ? `${RATE_SOURCE_LABELS[source]} did not answer within ${TIMEOUT_MS / 1000} seconds.` : `${RATE_SOURCE_LABELS[source]} could not be reached.` };
    }
}

/** Today's rates of `wanted` (foreign codes) from one source. Never throws. */
export async function fetchRates(source: RateSource, wanted: readonly string[]): Promise<SourceResult> {
    if (wanted.length === 0) return { ok: false, error: 'No currencies to fetch.' };
    if (source === 'frankfurter') {
        const url = `${FRANKFURTER_URL}?base=${BASE_CURRENCY}&quotes=${wanted.join(',')}`;
        const answer = await getJson(source, url);
        return answer.ok ? parseFrankfurter(answer.body, wanted) : answer;
    }
    const answer = await getJson(source, OPEN_ER_API_URL);
    return answer.ok ? parseOpenErApi(answer.body, wanted) : answer;
}
