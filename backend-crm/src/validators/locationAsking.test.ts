/**
 * When a person is asked for their location (CRM-739, CRM-751): once per browser, and the browser never by itself.
 * Runs the frontend's framework-free frontend-crm/src/components/pulse/location/tracker/asking.ts.
 */
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { LOCATION_SIGNALS, type LocationSignal } from '../modules/pulse/location/location.types.js';

const CORE = path.resolve(import.meta.dirname, '../../../frontend-crm/src/components/pulse/location/tracker/asking.ts');
const skip = existsSync(CORE) ? false : `asking.ts not found at ${CORE}`;

interface Asking {
    mayAsk: (facts: { signal: LocationSignal; noticed: boolean; asked: boolean; allowed: boolean }) => boolean;
    mayRead: (facts: { state: 'granted' | 'denied' | 'prompt'; failedAt: number | null; now: number }) => boolean;
}
const load = async () => (await import(pathToFileURL(CORE).href)) as Asking;

describe('the question for the location', { skip }, () => {
    it('is not put again once answered, whatever the browser says', async () => {
        const { mayAsk } = await load();
        for (const signal of LOCATION_SIGNALS) for (const noticed of [true, false]) assert.equal(mayAsk({ signal, noticed, asked: true, allowed: false }), false, signal);
    });
    it('is put the first time, unless the browser refused or can’t', async () => {
        const { mayAsk } = await load();
        const asks = (noticed: boolean) => LOCATION_SIGNALS.filter((signal) => mayAsk({ signal, noticed, asked: false, allowed: false }));
        assert.deepEqual(asks(true), ['prompt']);
        assert.deepEqual(asks(false), ['granted', 'prompt']);
    });
    it('is put once more when who said "Not now" allows it in the browser', async () => {
        const { mayAsk } = await load();
        const asks = (noticed: boolean) => LOCATION_SIGNALS.filter((signal) => mayAsk({ signal, noticed, asked: true, allowed: true }));
        assert.deepEqual(asks(false), ['granted']);
        assert.deepEqual(asks(true), []);
    });
});

describe('the browser', { skip }, () => {
    it('is asked for a place only while it is allowed: else it would ask the person', async () => {
        const { mayRead } = await load();
        const now = 10 * 60_000;
        assert.deepEqual((['granted', 'denied', 'prompt'] as const).filter((state) => mayRead({ state, failedAt: null, now })), ['granted']);
    });
    it('is left alone for five minutes when the device gave none', async () => {
        const { mayRead } = await load();
        assert.equal(mayRead({ state: 'granted', failedAt: 0, now: 4 * 60_000 }), false);
        assert.equal(mayRead({ state: 'granted', failedAt: 0, now: 5 * 60_000 }), true);
    });
});
