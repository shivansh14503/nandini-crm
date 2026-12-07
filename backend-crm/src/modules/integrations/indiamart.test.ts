import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { fetchEnquiries, indiamartTime, parseQueryTime, readEnvelope, type IndiamartEnquiry } from './indiamart.client.js';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import { firstCallSlot } from '../leads/lead.channel.js';
import { leadInputFor } from './indiamart.intake.js';
import { FALLBACK_NAME, INDIAMART_LEAD_SOURCE, cleanMessage, mapEnquiry, productCategoryOf } from './indiamart.mapper.js';
import { CALL_GAP_MS, isBehind, nextScheduledAt, planWindow, type RunHistory } from './indiamart.pull.js';
import { indiamartHealth } from './indiamart.service.js';
import { defaultIndiamartSettings, indiamartSettingsSchema, readIndiamartSettings } from './indiamart.settings.js';

const MIN = 60_000;
const DAY = 24 * 60 * MIN;
const now = new Date('2026-12-07T06:30:00Z'); // 12:00 IST

const enquiry = (over: Partial<IndiamartEnquiry> = {}): IndiamartEnquiry => ({
    UNIQUE_QUERY_ID: '2795385461',
    QUERY_TYPE: 'W',
    QUERY_TIME: '2026-12-07 11:52:10',
    SENDER_NAME: 'Rakesh  Kumar',
    SENDER_MOBILE: '+91-9811234567',
    SENDER_EMAIL: 'Rakesh@Example.com',
    SUBJECT: 'Requirement for CCTV Camera',
    SENDER_COMPANY: 'Kumar Traders',
    SENDER_ADDRESS: '12, MG Road',
    SENDER_CITY: 'Pune',
    SENDER_STATE: 'Maharashtra',
    SENDER_PINCODE: '411001',
    SENDER_COUNTRY_ISO: 'in',
    SENDER_MOBILE_ALT: '+91-9811234567',
    SENDER_PHONE: '',
    SENDER_EMAIL_ALT: 'rakesh@example.com',
    QUERY_PRODUCT_NAME: 'CCTV Dome Camera',
    QUERY_MESSAGE: 'Need 20 cameras\\nfor a warehouse.',
    QUERY_MCAT_NAME: 'Security Cameras',
    ...over,
});

describe('IndiaMART client', () => {
    it('formats IST times the way IndiaMART takes them, and reads QUERY_TIME as IST', () => {
        assert.equal(indiamartTime(now), '07-Dec-202612:00:00');
        assert.equal(indiamartTime(new Date('2026-12-31T20:00:00Z')), '01-Jan-202701:30:00');
        assert.equal(parseQueryTime('2026-12-07 11:52:10')?.toISOString(), '2026-12-07T06:22:10.000Z');
        assert.equal(parseQueryTime('yesterday'), null);
        assert.equal(parseQueryTime(undefined), null);
    });

    it('reads the envelope: enquiries, none, and each refusal', () => {
        const ok = readEnvelope({ CODE: 200, RESPONSE: [{ UNIQUE_QUERY_ID: ' 1 ' }, { UNIQUE_QUERY_ID: '' }, null] }, 200);
        assert.deepEqual(ok, { ok: true, enquiries: [{ UNIQUE_QUERY_ID: '1' }] });
        assert.deepEqual(readEnvelope({ CODE: 204, MESSAGE: 'There are no leads' }, 200), { ok: true, enquiries: [] });
        const codeOf = (body: unknown, status = 200) => {
            const r = readEnvelope(body, status);
            return r.ok ? 'ok' : r.code;
        };
        assert.equal(codeOf({ CODE: 401, MESSAGE: 'Invalid key' }), 'invalid_key');
        assert.equal(codeOf({ CODE: 401, MESSAGE: 'This key has expired. Key is no longer in use' }), 'expired_key');
        assert.equal(codeOf({ CODE: 429, MESSAGE: 'too many' }), 'rate_limited');
        assert.equal(codeOf({ CODE: 500 }), 'provider_error');
        assert.equal(codeOf(null, 502), 'provider_error');
        const bad = readEnvelope({ CODE: 400, MESSAGE: 'Bad window for glusr_crm_key=SECRET123&x' }, 200);
        assert.equal(bad.ok, false);
        assert.ok(!bad.ok && !bad.message.includes('SECRET123') && bad.message.includes('glusr_crm_key=***'));
    });

    it('calls with the key and the window, and never throws', async () => {
        let called = '';
        const res = await fetchEnquiries('KEY123', new Date(now.getTime() - 10 * MIN), now, {
            fetch: (async (url: URL) => {
                called = url.toString();
                return new Response(JSON.stringify({ CODE: 204 }), { status: 200 });
            }) as unknown as typeof fetch,
        });
        assert.deepEqual(res, { ok: true, enquiries: [] });
        const url = new URL(called);
        assert.equal(url.searchParams.get('glusr_crm_key'), 'KEY123');
        assert.equal(url.searchParams.get('start_time'), '07-Dec-202611:50:00');
        assert.equal(url.searchParams.get('end_time'), '07-Dec-202612:00:00');

        const down = await fetchEnquiries('KEY123', now, now, { fetch: (async () => Promise.reject(new Error('ECONNRESET KEY123'))) as unknown as typeof fetch });
        assert.ok(!down.ok && down.code === 'unreachable' && !down.message.includes('KEY123'));
        const html = await fetchEnquiries('KEY123', now, now, { fetch: (async () => new Response('<html>', { status: 503 })) as unknown as typeof fetch });
        assert.ok(!html.ok && html.code === 'provider_error');
    });
});

describe('IndiaMART settings', () => {
    it('falls back to the defaults for anything missing or unreadable', () => {
        assert.deepEqual(readIndiamartSettings(null), defaultIndiamartSettings());
        assert.deepEqual(readIndiamartSettings('{nope'), defaultIndiamartSettings());
        assert.deepEqual(readIndiamartSettings(JSON.stringify({ pullMinutes: 15 })), { ...defaultIndiamartSettings(), pullMinutes: 15 });
        assert.deepEqual(defaultIndiamartSettings().queryTypes, ['W', 'B', 'P', 'WA']);
    });

    it('keeps IndiaMART’s limits and orders the kinds', () => {
        const base = defaultIndiamartSettings();
        assert.equal(indiamartSettingsSchema.safeParse({ ...base, pullMinutes: 4 }).success, false);
        assert.equal(indiamartSettingsSchema.safeParse({ ...base, pullMinutes: 61 }).success, false);
        assert.equal(indiamartSettingsSchema.safeParse({ ...base, queryTypes: [] }).success, false);
        assert.equal(indiamartSettingsSchema.safeParse({ ...base, productMap: [{ text: 'a', category: 'CCTV' }] }).success, false);
        assert.equal(indiamartSettingsSchema.safeParse({ ...base, extra: true }).success, false);
        assert.deepEqual(indiamartSettingsSchema.parse({ ...base, queryTypes: ['WA', 'W'] }).queryTypes, ['W', 'WA']);
    });
});

describe('IndiaMART enquiry → lead', () => {
    const categories = new Set(['CCTV', 'Networking', 'Security Cameras']);

    it('maps the buyer, phones, emails and the Description', () => {
        const m = mapEnquiry(enquiry(), [], categories);
        assert.equal(m.externalId, '2795385461');
        assert.equal(m.receivedAt?.toISOString(), '2026-12-07T06:22:10.000Z');
        assert.equal(m.summary, 'CCTV Dome Camera');
        assert.equal(m.lead.name, 'Rakesh Kumar');
        assert.ok(m.lead.mobile);
        assert.equal(m.lead.otherPhone, undefined, 'the same number twice is one number');
        assert.deepEqual(m.lead.emails, ['rakesh@example.com']);
        assert.equal(m.lead.primaryCountry, 'IN');
        assert.deepEqual(m.lead.productCategory, ['Security Cameras'], 'an IndiaMART category named like a Product Category');
        const lines = m.lead.description.split('\n');
        assert.equal(lines[0], 'IndiaMART direct enquiry, received 2026-12-07 11:52:10 IST.');
        assert.ok(lines.includes('Product: CCTV Dome Camera'));
        assert.ok(lines.includes('Subject: Requirement for CCTV Camera'));
        assert.ok(m.lead.description.includes('Message:\nNeed 20 cameras\nfor a warehouse.'));
        assert.ok(lines.includes('Company: Kumar Traders'));
        assert.ok(lines.includes('IndiaMART query id: 2795385461'));
    });

    it('names a buyer with no name, and a kind it doesn’t know', () => {
        const m = mapEnquiry(enquiry({ SENDER_NAME: '  ', QUERY_TYPE: 'X', QUERY_PRODUCT_NAME: '', SUBJECT: '', QUERY_MCAT_NAME: '' }), [], categories);
        assert.equal(m.lead.name, FALLBACK_NAME);
        assert.equal(m.senderName, null);
        assert.equal(m.summary, 'Enquiry');
        assert.ok(m.lead.description.startsWith('IndiaMART enquiry, received'));
        assert.ok(mapEnquiry(enquiry({ QUERY_TYPE: 'P', CALL_DURATION: '42' }), [], categories).lead.description.includes('Call duration: 42 s'));
    });

    it('picks the Product Category by the first rule that matches an active category', () => {
        const rules = [
            { text: 'router', category: 'Networking' },
            { text: 'dome', category: 'Retired' },
            { text: 'camera', category: 'CCTV' },
        ];
        assert.equal(productCategoryOf(enquiry(), rules, categories), 'CCTV');
        assert.equal(productCategoryOf(enquiry({ QUERY_PRODUCT_NAME: 'WiFi Router', SUBJECT: '', QUERY_MCAT_NAME: '' }), rules, categories), 'Networking');
        assert.equal(productCategoryOf(enquiry({ QUERY_PRODUCT_NAME: 'Steel pipes', SUBJECT: '', QUERY_MCAT_NAME: '' }), rules, categories), null);
    });

    it('turns escaped line breaks into real ones', () => {
        assert.equal(cleanMessage('a\\r\\nb\\tc  \nd'), 'a\nb c\nd');
    });

    it('builds a lead create input, dropping values the lead rules refuse (they stay in the Description)', () => {
        const slot = { date: '2026-12-07', time: '12:30' };
        const input = leadInputFor(mapEnquiry(enquiry(), [], categories), 'asha', slot);
        assert.equal(input.leadSource, INDIAMART_LEAD_SOURCE);
        assert.equal(input.assignedTo, 'asha');
        assert.equal(input.followupType, 'Call');
        assert.equal(input.nextFollowupDate, '2026-12-07');

        const bad = mapEnquiry(enquiry({ SENDER_EMAIL: 'not an email', SENDER_EMAIL_ALT: '' }), [], categories);
        const dropped = leadInputFor(bad, 'asha', slot);
        assert.deepEqual(dropped.emailAddress ?? [], []);
        assert.ok(dropped.description?.includes('Email: not an email'));
    });

    it('books the first call 30 business minutes on (Mon–Sat 09:00–19:00 IST by default)', () => {
        const calendar = { hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set<string>() };
        assert.deepEqual(firstCallSlot(calendar, now), { date: '2026-12-07', time: '12:30' });
        // Sunday evening: Monday 09:30.
        assert.deepEqual(firstCallSlot(calendar, new Date('2026-12-06T13:30:00Z')), { date: '2026-12-07', time: '09:30' });
    });
});

describe('IndiaMART pull planning', () => {
    it('takes the last 24 hours first, then from the last pull less 5 minutes', () => {
        const first = planWindow(null, now);
        assert.equal(now.getTime() - first.start.getTime(), DAY);
        assert.equal(first.end.getTime(), now.getTime());
        assert.equal(first.behind, false);
        const next = planWindow(new Date(now.getTime() - 10 * MIN), now);
        assert.equal(now.getTime() - next.start.getTime(), 15 * MIN);
    });

    it('catches up after downtime 7 days at a time, never past 365 days', () => {
        const after = planWindow(new Date(now.getTime() - 20 * DAY), now);
        assert.ok(after.end.getTime() - after.start.getTime() < 7 * DAY);
        assert.equal(after.behind, true);
        const ancient = planWindow(new Date(now.getTime() - 400 * DAY), now);
        assert.ok(now.getTime() - ancient.start.getTime() < 365 * DAY);
    });

    const history = (over: Partial<RunHistory>): RunHistory => ({ lastCallAt: null, lastPull: null, lastOkEnd: null, ...over });
    const settings = { ...defaultIndiamartSettings(), pullMinutes: 10 };

    it('pulls every pullMinutes, every 5 minutes while catching up, never inside the gap', () => {
        assert.equal(nextScheduledAt(history({}), settings), null, 'never called: due now');
        const at = new Date(now.getTime() - 2 * MIN);
        const caughtUp = history({ lastCallAt: at, lastPull: { startedAt: at, windowEnd: at, status: 'ok' } });
        assert.equal(nextScheduledAt(caughtUp, settings)?.getTime(), at.getTime() + 10 * MIN);
        assert.equal(isBehind(caughtUp), false);

        const behind = history({ lastCallAt: at, lastPull: { startedAt: at, windowEnd: new Date(at.getTime() - 3 * DAY), status: 'ok' } });
        assert.equal(nextScheduledAt(behind, settings)?.getTime(), at.getTime() + CALL_GAP_MS);
        assert.equal(isBehind(behind), true);

        const testedJustNow = history({ lastCallAt: new Date(now.getTime() - MIN), lastPull: { startedAt: new Date(now.getTime() - 20 * MIN), windowEnd: now, status: 'ok' } });
        assert.equal(nextScheduledAt(testedJustNow, settings)?.getTime(), now.getTime() - MIN + CALL_GAP_MS, 'a key test counts toward the gap');
    });

    it('tells the card how IndiaMART is doing', () => {
        const base = { encryptionReady: true, keySaved: true, unreadable: false, enabled: true, lastPull: { status: 'ok', error: null }, behind: false, givenUp: 0, pullMinutes: 10 };
        assert.equal(indiamartHealth({ ...base, keySaved: false }).health, 'not_configured');
        assert.equal(indiamartHealth({ ...base, unreadable: true }).health, 'error');
        assert.equal(indiamartHealth({ ...base, enabled: false }).health, 'off');
        const failed = indiamartHealth({ ...base, lastPull: { status: 'failed', error: 'invalid_key: IndiaMART says the key is wrong.' } });
        assert.deepEqual(failed, { health: 'error', healthText: 'The last pull failed: IndiaMART says the key is wrong.' });
        assert.equal(indiamartHealth({ ...base, givenUp: 2 }).health, 'warning');
        assert.equal(indiamartHealth({ ...base, behind: true }).health, 'warning');
        assert.deepEqual(indiamartHealth(base), { health: 'ok', healthText: 'Working. Pulls every 10 minutes.' });
    });
});
