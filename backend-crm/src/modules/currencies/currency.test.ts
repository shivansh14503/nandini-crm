import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { chargesGst, currencyCodeOf, currencyLabel, CURRENCY_CATALOG, FOREIGN_CURRENCY_CODES, toCurrencyCode } from './currency.catalog.js';
import { currencySettingsSchema, defaultCurrencySettings, type CurrencySettings } from './currencies.setting.js';
import { emptyRateState, fetchRound, nextRefreshAt, parseRateState, quotationCurrencies, rateFor, RETRY_AFTER_FAILURE_MS, shouldRefresh } from './currency.service.js';
import { httpFailure, networkCause, parseFrankfurter, parseOpenErApi, type SourceResult } from './rateSources.js';

describe('currency catalog', () => {
    it('has unique codes, INR first', () => {
        const codes = CURRENCY_CATALOG.map((c) => c.code);
        assert.equal(new Set(codes).size, codes.length);
        assert.equal(codes[0], 'INR');
        assert.ok(!FOREIGN_CURRENCY_CODES.includes('INR'));
        for (const code of codes) assert.match(code, /^[A-Z]{3}$/);
    });

    it('reads codes, names and the labels saved before CRM-291', () => {
        assert.equal(toCurrencyCode('USD'), 'USD');
        assert.equal(toCurrencyCode(' usd '), 'USD');
        assert.equal(toCurrencyCode('Euro'), 'EUR');
        assert.equal(toCurrencyCode('Indian Rupee: ₹'), 'INR');
        assert.equal(toCurrencyCode('US Dollar: $'), 'USD');
        assert.equal(toCurrencyCode('Euro: €'), 'EUR');
        assert.equal(toCurrencyCode('GBP: £'), 'GBP');
        assert.equal(toCurrencyCode('AED: د.إ'), 'AED');
        assert.equal(toCurrencyCode('Australian Dollar'), 'AUD');
        assert.equal(toCurrencyCode(''), 'INR');
        assert.equal(toCurrencyCode(null), 'INR');
        assert.equal(toCurrencyCode('Doubloons'), null);
        assert.equal(currencyCodeOf('Doubloons'), 'INR');
    });

    it('labels a currency and charges GST only in rupees', () => {
        assert.equal(currencyLabel('USD'), 'USD ($) · US Dollar');
        assert.equal(currencyLabel('CHF'), 'CHF · Swiss Franc');
        assert.equal(currencyLabel('Indian Rupee: ₹'), 'INR (₹) · Indian Rupee');
        assert.equal(chargesGst('INR'), true);
        assert.equal(chargesGst(''), true);
        assert.equal(chargesGst('USD'), false);
    });
});

describe('currency settings', () => {
    it('accepts the default', () => {
        assert.ok(currencySettingsSchema.safeParse(defaultCurrencySettings()).success);
    });

    it('refuses INR, unknown and repeated currencies, bad intervals and bad fixed rates', () => {
        const base = defaultCurrencySettings();
        assert.equal(currencySettingsSchema.safeParse({ ...base, quotationCurrencies: ['INR'] }).success, false);
        assert.equal(currencySettingsSchema.safeParse({ ...base, quotationCurrencies: ['XYZ'] }).success, false);
        assert.equal(currencySettingsSchema.safeParse({ ...base, quotationCurrencies: ['USD', 'USD'] }).success, false);
        assert.equal(currencySettingsSchema.safeParse({ ...base, refreshHours: 5 }).success, false);
        assert.equal(currencySettingsSchema.safeParse({ ...base, fixedRates: { USD: 0 } }).success, false);
        assert.equal(currencySettingsSchema.safeParse({ ...base, fixedRates: { USD: 0.0000004 } }).success, false);
        assert.equal(currencySettingsSchema.safeParse({ ...base, fixedRates: { INR: 1 } }).success, false);
    });

    it('keeps fixed rates to 2 decimals, 6 below ₹1 (CRM-382; older rates read rounded)', () => {
        const parsed = currencySettingsSchema.parse({ ...defaultCurrencySettings(), fixedRates: { USD: 84.123456, JPY: 0.5612345, IDR: 0.0053219 } });
        assert.deepEqual(parsed.fixedRates, { USD: 84.12, JPY: 0.561235, IDR: 0.005322 });
    });
});

describe('rate sources', () => {
    it('names the network cause of a failed request for the server log (CRM-375)', () => {
        const refused = Object.assign(new Error('getaddrinfo ENOTFOUND api.frankfurter.dev'), { code: 'ENOTFOUND' });
        assert.equal(networkCause(new TypeError('fetch failed', { cause: refused })), 'ENOTFOUND getaddrinfo ENOTFOUND api.frankfurter.dev');
        const timeout = new Error('The operation was aborted due to timeout');
        timeout.name = 'TimeoutError';
        assert.equal(networkCause(timeout), 'TimeoutError: The operation was aborted due to timeout');
        assert.equal(networkCause('odd'), 'odd');
    });

    it('reads Frankfurter: rupees for one unit, the latest date, only wanted codes', () => {
        const result = parseFrankfurter(
            [
                { date: '2026-12-07', base: 'INR', quote: 'USD', rate: 0.0118 },
                { date: '2026-12-07', base: 'INR', quote: 'EUR', rate: 0.0101 },
                { date: '2026-12-07', base: 'INR', quote: 'JPY', rate: 1.8 },
                { date: '2026-12-07', base: 'INR', quote: 'GBP', rate: 0 },
            ],
            ['USD', 'EUR', 'GBP'],
        );
        assert.ok(result.ok);
        assert.deepEqual(result.rates, { USD: 84.75, EUR: 99.01 });
        assert.equal(result.rateDate, '2026-12-07');
    });

    it('reports a Frankfurter answer it cannot read', () => {
        assert.equal(parseFrankfurter({ message: 'x' }, ['USD']).ok, false);
        assert.equal(parseFrankfurter([], ['USD']).ok, false);
    });

    it('reads ExchangeRate-API', () => {
        const result = parseOpenErApi({ result: 'success', time_last_update_unix: 1_796_601_600, rates: { INR: 1, USD: 0.0125, AED: 0.0459 } }, ['USD', 'AED', 'EUR']);
        assert.ok(result.ok);
        assert.deepEqual(result.rates, { USD: 80, AED: 21.79 });
        assert.equal(result.rateDate, new Date(1_796_601_600_000).toISOString().slice(0, 10));
        const refused = parseOpenErApi({ result: 'error', 'error-type': 'unsupported-code' }, ['USD']);
        assert.equal(refused.ok, false);
        assert.match((refused as { error: string }).error, /unsupported-code/);
    });

    it('explains HTTP failures', () => {
        assert.match(httpFailure('openErApi', 429), /too many requests/);
        assert.match(httpFailure('frankfurter', 503), /HTTP 503/);
    });
});

const settings = (patch: Partial<CurrencySettings> = {}): CurrencySettings => ({ ...defaultCurrencySettings(), ...patch });

describe('exchange rate state', () => {
    it('asks the fallback only for what the first source missed, and keeps rates when every source fails', async () => {
        const asked: Record<string, string[]> = {};
        const fake = async (source: 'frankfurter' | 'openErApi', wanted: readonly string[]): Promise<SourceResult> => {
            asked[source] = [...wanted];
            if (source === 'frankfurter') return { ok: true, rateDate: '2026-12-07', rates: Object.fromEntries(wanted.filter((c) => c !== 'AED').map((c) => [c, 2])) };
            return { ok: true, rateDate: '2026-12-08', rates: { AED: 22.5 } };
        };
        const now = new Date('2026-12-08T04:00:00Z');
        const { state, outcome } = await fetchRound(emptyRateState(), ['frankfurter', 'openErApi'], fake, now);
        assert.ok(outcome.ok);
        assert.deepEqual(asked.openErApi, ['AED']);
        assert.deepEqual(state.rates.AED, { rate: 22.5, source: 'openErApi', rateDate: '2026-12-08' });
        assert.equal(state.rates.USD.source, 'frankfurter');
        assert.equal(state.fetchedAt, now.toISOString());

        const failing = async (): Promise<SourceResult> => ({ ok: false, error: 'down' });
        const later = new Date('2026-12-09T04:00:00Z');
        const next = await fetchRound(state, ['frankfurter'], failing, later);
        assert.equal(next.outcome.ok, false);
        assert.equal(next.state.rates.USD.rate, 2);
        assert.equal(next.state.fetchedAt, now.toISOString());
        assert.equal(next.state.lastAttemptAt, later.toISOString());
        assert.equal(next.state.sources.frankfurter.lastError, 'down');
    });

    it('refreshes stale rates, but not right after a failed attempt or with every source off', () => {
        const now = new Date('2026-12-08T12:00:00Z');
        const state = { ...emptyRateState(), fetchedAt: '2026-12-07T12:00:00.000Z', lastAttemptAt: '2026-12-07T12:00:00.000Z' };
        assert.equal(shouldRefresh(state, settings(), now), true);
        assert.equal(shouldRefresh({ ...state, fetchedAt: '2026-12-08T06:00:00.000Z', lastAttemptAt: '2026-12-08T06:00:00.000Z' }, settings(), now), false);
        const failedJustNow = { ...state, lastAttemptAt: new Date(now.getTime() - RETRY_AFTER_FAILURE_MS / 2).toISOString() };
        assert.equal(shouldRefresh(failedJustNow, settings(), now), false);
        assert.equal(shouldRefresh(state, settings({ sources: { frankfurter: false, openErApi: false } }), now), false);
        assert.equal(nextRefreshAt(state, settings({ refreshHours: 6 }))?.toISOString(), '2026-12-07T18:00:00.000Z');
        assert.equal(shouldRefresh(emptyRateState(), settings(), now), true);
    });

    it('offers INR first, then the admin’s currencies, a fixed rate winning over the fetched one', () => {
        const state = { ...emptyRateState(), rates: { USD: { rate: 84.2, source: 'frankfurter' as const, rateDate: '2026-12-07' } } };
        const dto = quotationCurrencies(state, settings({ quotationCurrencies: ['USD', 'EUR'], fixedRates: { EUR: 99 } }));
        assert.deepEqual(
            dto.currencies.map((c) => [c.code, c.rate, c.rateOrigin]),
            [
                ['INR', 1, null],
                ['USD', 84.2, 'frankfurter'],
                ['EUR', 99, 'fixed'],
            ],
        );
        assert.deepEqual(rateFor('GBP', state, settings()), { rate: null, rateOrigin: null, rateDate: null });
    });

    it('drops malformed stored state', () => {
        const state = parseRateState(JSON.stringify({ rates: { USD: { rate: 84, source: 'frankfurter', rateDate: '2026-12-07' }, XYZ: { rate: 1, source: 'frankfurter' }, EUR: { rate: -1, source: 'frankfurter' } }, fetchedAt: 5 }));
        assert.deepEqual(Object.keys(state.rates), ['USD']);
        assert.equal(state.fetchedAt, null);
        assert.deepEqual(parseRateState('not json'), emptyRateState());
    });
});
