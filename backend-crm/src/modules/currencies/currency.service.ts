import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import { HttpError } from '../../utils/httpError.js';
import { settingsService } from '../settings/settings.service.js';
import { BASE_CURRENCY, CURRENCY_CATALOG, findCurrency, FOREIGN_CURRENCY_CODES, roundRate } from './currency.catalog.js';
import { CURRENCIES_SETTING, defaultCurrencySettings, RATE_SOURCES, type CurrencySettings, type RateSource } from './currencies.setting.js';
import { fetchRates, RATE_SOURCE_LABELS } from './rateSources.js';

/**
 * Exchange rates (admin plan ORG-04, Jira CRM-291). The latest fetched rate of every catalog currency is kept in one
 * `ModuleSetting` row (`system` / `exchangeRates`, JSON), read through a guarded cache key, with when it was fetched and
 * how each source last answered. Rates are fetched again when they are older than the admin's refresh interval: the
 * next read after that starts a fetch in the background (and waits for it only while there are no rates at all), so no
 * timer runs. A failed fetch is not tried again for 10 minutes; Admin › Company Formats › Currencies can refresh at once.
 *
 * Sources go in order (Frankfurter, then ExchangeRate-API), each only for the currencies the ones before it didn't
 * quote; a source that fails leaves the earlier rates in place. A fixed rate an admin sets wins over the fetched one.
 * A quotation keeps the rate it was saved with (`Quotation.exchangeRate`): new rates never change saved quotations.
 */

export interface RateEntry {
    /** Rupees for one unit. */
    rate: number;
    source: RateSource;
    /** `YYYY-MM-DD`: the day the source's rates are for. */
    rateDate: string;
}

export interface SourceStatus {
    lastOkAt: string | null;
    lastError: string | null;
    lastErrorAt: string | null;
}

export interface ExchangeRateState {
    rates: Record<string, RateEntry>;
    /** Last fetch that brought rates. */
    fetchedAt: string | null;
    /** Last fetch, whatever came of it. */
    lastAttemptAt: string | null;
    sources: Record<RateSource, SourceStatus>;
}

/** Where a currency's rate comes from: an admin's fixed rate, or a source. */
export type RateOrigin = 'fixed' | RateSource;

/** One option of the quotation Currency dropdown (`GET /api/currencies`). */
export interface QuotationCurrencyDto {
    code: string;
    name: string;
    symbol: string;
    /** Rupees for one unit (1 for INR); null when no source has quoted it and no fixed rate is set. */
    rate: number | null;
    rateOrigin: RateOrigin | null;
    rateDate: string | null;
}

export interface QuotationCurrenciesDto {
    base: string;
    currencies: QuotationCurrencyDto[];
    fetchedAt: string | null;
}

export interface CurrencyAdminRowDto {
    code: string;
    name: string;
    symbol: string;
    /** The latest fetched rate, whatever the fixed rate. */
    fetchedRate: number | null;
    fetchedSource: RateSource | null;
    rateDate: string | null;
}

export interface RateSourceDto extends SourceStatus {
    key: RateSource;
    label: string;
    enabled: boolean;
}

/** `GET /api/admin/currencies`: the fetched rates of the whole catalog and how the sources are doing. */
export interface CurrencyOverviewDto {
    base: string;
    fetchedAt: string | null;
    lastAttemptAt: string | null;
    /** When the rates go stale and the next read fetches them again; null while no source is on. */
    nextRefreshAt: string | null;
    sources: RateSourceDto[];
    currencies: CurrencyAdminRowDto[];
}

export interface RefreshOutcomeDto {
    /** At least one source brought rates. */
    ok: boolean;
    results: { source: RateSource; label: string; ok: boolean; count: number; error: string | null }[];
}

export interface SourceTestDto {
    source: RateSource;
    label: string;
    ok: boolean;
    error: string | null;
    /** How long the source took to answer. */
    ms: number;
    rateDate: string | null;
    /** Rupees for one unit of each currency it quoted. */
    rates: Record<string, number>;
}

const STATE_ROW = { module: 'system', key: 'exchangeRates' } as const;
const STATE_CACHE_KEY = CACHE_KEYS.lookups('exchangeRates');
const STATE_CACHE_TTL_SECONDS = 600;
/** A failed fetch is not tried again sooner than this (both sources limit how often they may be called). */
export const RETRY_AFTER_FAILURE_MS = 10 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
/** How long a read with no rates at all waits for the first fetch before it answers without them. */
export const FIRST_FETCH_WAIT_MS = 8_000;
const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());

const emptyStatus = (): SourceStatus => ({ lastOkAt: null, lastError: null, lastErrorAt: null });
export const emptyRateState = (): ExchangeRateState => ({
    rates: {},
    fetchedAt: null,
    lastAttemptAt: null,
    sources: { frankfurter: emptyStatus(), openErApi: emptyStatus() },
});

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** The stored state, with anything malformed dropped (pure). */
export function parseRateState(json: string | null | undefined): ExchangeRateState {
    const state = emptyRateState();
    if (!json) return state;
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        return state;
    }
    if (!isRecord(raw)) return state;
    const text = (value: unknown) => (typeof value === 'string' ? value : null);
    if (isRecord(raw.rates)) {
        for (const [code, entry] of Object.entries(raw.rates)) {
            if (!FOREIGN_CURRENCY_CODES.includes(code) || !isRecord(entry)) continue;
            // Rates fetched before CRM-382 were kept to 6 decimals: read them to the 2 a quotation takes.
            const rate = typeof entry.rate === 'number' && roundRate(entry.rate) > 0 ? roundRate(entry.rate) : null;
            const source = (RATE_SOURCES as readonly unknown[]).includes(entry.source) ? (entry.source as RateSource) : null;
            if (rate !== null && source) state.rates[code] = { rate, source, rateDate: text(entry.rateDate) ?? '' };
        }
    }
    state.fetchedAt = text(raw.fetchedAt);
    state.lastAttemptAt = text(raw.lastAttemptAt);
    if (isRecord(raw.sources)) {
        for (const source of RATE_SOURCES) {
            const status = raw.sources[source];
            if (isRecord(status)) state.sources[source] = { lastOkAt: text(status.lastOkAt), lastError: text(status.lastError), lastErrorAt: text(status.lastErrorAt) };
        }
    }
    return state;
}

async function readState(): Promise<ExchangeRateState> {
    const json = await cacheService.getOrSetGuarded(STATE_CACHE_KEY, STATE_CACHE_TTL_SECONDS, async () => {
        const row = await prisma.moduleSetting.findUnique({ where: { module_key: STATE_ROW }, select: { valueJson: true } });
        return row?.valueJson ?? null;
    });
    return parseRateState(json);
}

async function writeState(state: ExchangeRateState): Promise<void> {
    const valueJson = JSON.stringify(state);
    await prisma.moduleSetting.upsert({
        where: { module_key: STATE_ROW },
        create: { ...STATE_ROW, valueJson, updatedBy: 'system' },
        update: { valueJson, updatedBy: 'system' },
    });
    await cacheService.invalidate(STATE_CACHE_KEY);
}

/** The admin's currency settings. Never throws: when they can't be read the built-in ones apply. */
export async function loadCurrencySettings(): Promise<CurrencySettings> {
    try {
        return await settingsService.read(CURRENCIES_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Currency settings could not be read; the built-in ones apply');
        return defaultCurrencySettings();
    }
}

const enabledSources = (settings: CurrencySettings): RateSource[] => RATE_SOURCES.filter((source) => settings.sources[source]);

/** When the rates go stale (pure); null while no source is on. */
export function nextRefreshAt(state: ExchangeRateState, settings: CurrencySettings): Date | null {
    if (enabledSources(settings).length === 0) return null;
    if (!state.fetchedAt) return new Date(0);
    return new Date(Date.parse(state.fetchedAt) + settings.refreshHours * HOUR_MS);
}

/** Whether a read should start a fetch (pure): the rates are stale and the last attempt isn't a recent failure. */
export function shouldRefresh(state: ExchangeRateState, settings: CurrencySettings, now: Date = new Date()): boolean {
    const due = nextRefreshAt(state, settings);
    if (!due || due.getTime() > now.getTime()) return false;
    const lastAttempt = state.lastAttemptAt ? Date.parse(state.lastAttemptAt) : 0;
    const lastFetch = state.fetchedAt ? Date.parse(state.fetchedAt) : 0;
    // The last attempt brought nothing: wait a while before asking the sources again.
    return !(lastAttempt > lastFetch && now.getTime() - lastAttempt < RETRY_AFTER_FAILURE_MS);
}

/**
 * The state after one fetch round (pure apart from `fetch`): each enabled source in order, asked only for the
 * currencies no source before it quoted.
 */
export async function fetchRound(
    previous: ExchangeRateState,
    sources: readonly RateSource[],
    fetch: typeof fetchRates,
    now: Date = new Date(),
): Promise<{ state: ExchangeRateState; outcome: RefreshOutcomeDto }> {
    const at = now.toISOString();
    const state: ExchangeRateState = { ...previous, rates: { ...previous.rates }, sources: { ...previous.sources }, lastAttemptAt: at };
    let missing = [...FOREIGN_CURRENCY_CODES];
    const results: RefreshOutcomeDto['results'] = [];
    for (const source of sources) {
        if (missing.length === 0) break;
        const result = await fetch(source, missing);
        if (result.ok) {
            for (const [code, rate] of Object.entries(result.rates)) state.rates[code] = { rate, source, rateDate: result.rateDate };
            missing = missing.filter((code) => !(code in result.rates));
            state.sources[source] = { ...state.sources[source], lastOkAt: at };
            results.push({ source, label: RATE_SOURCE_LABELS[source], ok: true, count: Object.keys(result.rates).length, error: null });
        } else {
            state.sources[source] = { ...state.sources[source], lastError: result.error, lastErrorAt: at };
            results.push({ source, label: RATE_SOURCE_LABELS[source], ok: false, count: 0, error: result.error });
        }
    }
    const ok = results.some((r) => r.ok);
    if (ok) state.fetchedAt = at;
    return { state, outcome: { ok, results } };
}

let inflight: Promise<RefreshOutcomeDto> | null = null;

/** Fetches the rates now (one fetch at a time in this process; a second caller shares it). */
function refresh(settings: CurrencySettings): Promise<RefreshOutcomeDto> {
    inflight ??= (async () => {
        try {
            const { state, outcome } = await fetchRound(await readState(), enabledSources(settings), fetchRates);
            await writeState(state);
            if (!outcome.ok) logger.warn({ results: outcome.results }, 'Exchange rates could not be fetched; the last rates stay in use');
            return outcome;
        } finally {
            inflight = null;
        }
    })();
    return inflight;
}

/** The state, after starting a fetch when the rates are stale (waited for only while there are none). */
async function currentState(settings: CurrencySettings): Promise<ExchangeRateState> {
    const state = await readState();
    if (!shouldRefresh(state, settings)) return state;
    const pending = refresh(settings).catch((err: Error) => {
        logger.warn({ err: err.message }, 'Exchange rate refresh failed');
        return null;
    });
    if (Object.keys(state.rates).length > 0) return state;
    // No rates yet: wait for the fetch, but not longer than FIRST_FETCH_WAIT_MS, so the quotation dropdown always
    // answers (CRM-375); it then offers the currencies without rates until the fetch lands.
    const settled = await Promise.race([pending.then(() => true), delay(FIRST_FETCH_WAIT_MS).then(() => false)]);
    if (!settled) logger.warn({ waitedMs: FIRST_FETCH_WAIT_MS }, 'Exchange rates are still being fetched; answering without rates');
    return settled ? readState() : state;
}

/** The rate a quotation in `code` starts with (pure): the fixed rate, else the fetched one. */
export function rateFor(code: string, state: ExchangeRateState, settings: CurrencySettings): Pick<QuotationCurrencyDto, 'rate' | 'rateOrigin' | 'rateDate'> {
    if (code === BASE_CURRENCY) return { rate: 1, rateOrigin: null, rateDate: null };
    const fixed = settings.fixedRates[code];
    if (fixed) return { rate: fixed, rateOrigin: 'fixed', rateDate: null };
    const fetched = state.rates[code];
    return fetched ? { rate: fetched.rate, rateOrigin: fetched.source, rateDate: fetched.rateDate || null } : { rate: null, rateOrigin: null, rateDate: null };
}

/** The quotation Currency dropdown (pure): INR, then the admin's currencies in their order. */
export function quotationCurrencies(state: ExchangeRateState, settings: CurrencySettings): QuotationCurrenciesDto {
    const codes = [BASE_CURRENCY, ...settings.quotationCurrencies.filter((code) => code !== BASE_CURRENCY)];
    const currencies = codes.flatMap((code) => {
        const currency = findCurrency(code);
        return currency ? [{ code, name: currency.name, symbol: currency.symbol, ...rateFor(code, state, settings) }] : [];
    });
    return { base: BASE_CURRENCY, currencies, fetchedAt: state.fetchedAt };
}

function overview(state: ExchangeRateState, settings: CurrencySettings): CurrencyOverviewDto {
    return {
        base: BASE_CURRENCY,
        fetchedAt: state.fetchedAt,
        lastAttemptAt: state.lastAttemptAt,
        nextRefreshAt: nextRefreshAt(state, settings)?.toISOString() ?? null,
        sources: RATE_SOURCES.map((key) => ({ key, label: RATE_SOURCE_LABELS[key], enabled: settings.sources[key], ...state.sources[key] })),
        currencies: CURRENCY_CATALOG.filter((c) => c.code !== BASE_CURRENCY).map((c) => {
            const fetched = state.rates[c.code];
            return { code: c.code, name: c.name, symbol: c.symbol, fetchedRate: fetched?.rate ?? null, fetchedSource: fetched?.source ?? null, rateDate: fetched?.rateDate || null };
        }),
    };
}

export const testSourceSchema = z.object({ source: z.enum(RATE_SOURCES, { error: 'Pick Frankfurter or ExchangeRate-API.' }) }).strict();

export const currencyService = {
    /** GET /api/currencies: what the quotation form offers, with each currency's starting rate. */
    async forQuotations(): Promise<QuotationCurrenciesDto> {
        const settings = await loadCurrencySettings();
        return quotationCurrencies(await currentState(settings), settings);
    },

    /** GET /api/admin/currencies */
    async overview(): Promise<CurrencyOverviewDto> {
        const settings = await loadCurrencySettings();
        return overview(await currentState(settings), settings);
    },

    /** POST /api/admin/currencies/refresh: fetch now, whatever the interval. 409 while no source is on. */
    async refreshNow(): Promise<CurrencyOverviewDto & { outcome: RefreshOutcomeDto }> {
        const settings = await loadCurrencySettings();
        if (enabledSources(settings).length === 0) throw HttpError.conflict('Switch on a rate source first.');
        const outcome = await refresh(settings);
        return { ...overview(await readState(), settings), outcome };
    },

    /** POST /api/admin/currencies/test { source }: asks one source for today's rates, whether it is on or not. Saves nothing. */
    async testSource(body: unknown): Promise<SourceTestDto> {
        const { source } = testSourceSchema.parse(body ?? {});
        const started = Date.now();
        const result = await fetchRates(source, FOREIGN_CURRENCY_CODES);
        const ms = Date.now() - started;
        return result.ok
            ? { source, label: RATE_SOURCE_LABELS[source], ok: true, error: null, ms, rateDate: result.rateDate, rates: result.rates }
            : { source, label: RATE_SOURCE_LABELS[source], ok: false, error: result.error, ms, rateDate: null, rates: {} };
    },

    /**
     * 400 unless a quotation may be saved in `code`: INR, a currency the admin offers, or the one it was saved in
     * (`previous`), so a quotation stays editable after its currency is taken off the dropdown.
     */
    async assertQuotationCurrency(code: string, previous?: string | null): Promise<void> {
        if (code === BASE_CURRENCY || code === previous) return;
        const settings = await loadCurrencySettings();
        if (settings.quotationCurrencies.includes(code)) return;
        const message = `${findCurrency(code)?.name ?? code} is not offered for quotations. Pick another currency, or ask an admin to add it in Admin › Company Formats › Currencies.`;
        throw HttpError.badRequest(message, [{ path: ['currency'], message }]);
    },
};
