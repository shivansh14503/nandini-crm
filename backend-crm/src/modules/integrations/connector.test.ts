import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { ENV } from '../../config/env.js';
import { qevKeyState } from '../email-verification/qevKey.js';
import { testQevKey } from '../email-verification/provider.js';
import { CONNECTOR_CATALOG, CONNECTOR_KEYS, HUB_CONNECTORS, connectorSecretsAad, last4 } from './connector.catalog.js';
import { pendingConnectorCalls, recordConnectorCall, setConnectorsForTests } from './connector.store.js';

const serverKey = ENV.EMAIL_VERIFICATION.QEV_API_KEY;
const setServerKey = (key: string | undefined) => {
    (ENV.EMAIL_VERIFICATION as { QEV_API_KEY: string | undefined }).QEV_API_KEY = key;
};

describe('connector catalog (INT-07)', () => {
    it('has unique keys and every hub connector in it', () => {
        assert.equal(new Set(CONNECTOR_KEYS).size, CONNECTOR_KEYS.length);
        for (const key of HUB_CONNECTORS) assert.equal(CONNECTOR_CATALOG.find((c) => c.key === key)?.managedOn, 'overview');
    });
    it('names the plan items of every connector not built yet', () => {
        for (const c of CONNECTOR_CATALOG) if (c.availability !== 'live') assert.ok(c.planItem);
    });
    it('hints only the last 4 characters of a long enough secret', () => {
        assert.equal(last4('abcdefgh1234'), '1234');
        assert.equal(last4('short'), null);
        assert.equal(connectorSecretsAad('quickemailverification'), 'Connector:quickemailverification:secrets');
    });
});

describe('qevKeyState', () => {
    afterEach(() => {
        setConnectorsForTests(null);
        setServerKey(serverKey);
    });
    it('uses the key saved on the page over the server key', () => {
        setServerKey('server-key-0000');
        setConnectorsForTests({ quickemailverification: { secrets: { apiKey: 'page-key-1111' } } });
        assert.deepEqual(qevKeyState(), { key: 'page-key-1111', source: 'page', switchedOff: false, unreadable: false });
    });
    it('falls back to the server key while no key is saved', () => {
        setServerKey('server-key-0000');
        setConnectorsForTests({ quickemailverification: {} });
        assert.equal(qevKeyState().source, 'server');
        assert.equal(qevKeyState().key, 'server-key-0000');
    });
    it('uses no key when switched off, even with a server key', () => {
        setServerKey('server-key-0000');
        setConnectorsForTests({ quickemailverification: { enabled: false, secrets: { apiKey: 'page-key-1111' } } });
        assert.equal(qevKeyState().key, undefined);
        assert.equal(qevKeyState().switchedOff, true);
    });
    it('never falls back to the server key when the saved one can’t be opened', () => {
        setServerKey('server-key-0000');
        setConnectorsForTests({ quickemailverification: { unreadable: true } });
        assert.equal(qevKeyState().key, undefined);
        assert.equal(qevKeyState().unreadable, true);
    });
});

describe('recordConnectorCall', () => {
    it('counts calls and errors per day and keeps the last error', () => {
        const day = new Date('2026-12-07T10:00:00Z');
        recordConnectorCall('quickemailverification', { ok: true }, day);
        recordConnectorCall('quickemailverification', { ok: false, error: 'http_500: x' }, new Date('2026-12-07T10:05:00Z'));
        const p = pendingConnectorCalls().get('quickemailverification')?.get('2026-12-07');
        assert.equal(p?.calls, 2);
        assert.equal(p?.errors, 1);
        assert.equal(p?.lastError, 'http_500: x');
        assert.equal(p?.lastOkAt?.toISOString(), day.toISOString());
    });
});

describe('testQevKey', () => {
    const realFetch = globalThis.fetch;
    afterEach(() => {
        globalThis.fetch = realFetch;
    });
    const respond = (status: number, body: unknown, headers: Record<string, string> = {}) => {
        globalThis.fetch = (async () => new Response(JSON.stringify(body), { status, headers })) as typeof fetch;
    };
    it('passes with the remaining credits', async () => {
        respond(200, { success: 'true', result: 'invalid' }, { 'X-QEV-Remaining-Credits': '420' });
        assert.deepEqual(await testQevKey('secret-key-1234'), { ok: true, code: 'ok', message: 'The key works.', remainingCredits: 420 });
    });
    it('names a rejected key without echoing it', async () => {
        respond(200, { success: 'false', message: 'Invalid API key secret-key-1234' });
        const result = await testQevKey('secret-key-1234');
        assert.equal(result.code, 'invalid_key');
        assert.ok(!result.message.includes('secret-key-1234'));
    });
    it('reports no credits', async () => {
        respond(402, {});
        assert.equal((await testQevKey('secret-key-1234')).code, 'out_of_credits');
    });
    it('reports an unreachable provider', async () => {
        globalThis.fetch = (async () => {
            throw new Error('getaddrinfo ENOTFOUND');
        }) as typeof fetch;
        assert.equal((await testQevKey('secret-key-1234')).code, 'unreachable');
    });
});
