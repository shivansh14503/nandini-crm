import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { activeUntil, alongSameHours, countByDay, dayQuerySchema, dueOver, openOf, timeByRecord, usualOf, visitsOf } from './pulse.day.js';
import { assertDaysKept } from './pulse.days.js';
import { withoutCopies, type SentEmail } from './pulse.emails.js';
import type { Span } from './pulse.spans.js';

const TZ = 'Asia/Kolkata';
const at = (time: string, day = '2026-12-24') => zonedWallClockToInstant(`${day}T${time}`, TZ);
const span = (from: string, to: string, recordId: string | null, over: Partial<Span> = {}): Span => ({ startedAt: at(from), endedAt: at(to), state: 'active', page: '/leads', module: 'leads', recordId, ...over });

describe('visitsOf', () => {
    const visits = (...spans: Span[]) => visitsOf(spans).map(({ module, id, from, to }) => [module, id, from.toISOString(), to.toISOString()]);
    it('counts one record left open as one visit, idle or not, on its page or in its drawer', () => {
        assert.deepEqual(visits(span('10:00', '10:10', 'L1'), span('10:10', '10:20', 'L1', { state: 'idle' }), span('10:20', '10:25', 'L1', { page: '/leads/L1' })), [['leads', 'L1', at('10:00').toISOString(), at('10:25').toISOString()]]);
    });
    it('starts another one after another record, a list or a break', () => {
        assert.deepEqual(
            visits(span('10:00', '10:05', 'L1'), span('10:05', '10:06', 'L2'), span('10:06', '10:07', 'L1'), span('10:07', '10:08', null), span('10:08', '10:09', 'L1'), span('11:00', '11:05', 'L1')).map(([, id]) => id),
            ['L1', 'L2', 'L1', 'L1', 'L1'],
        );
    });
    it('leaves out a record that was only passed by', () => {
        const passed = new Date(at('10:00').getTime() + 3000);
        assert.deepEqual(visits(span('10:00', '10:00', 'L1', { endedAt: passed }), span('10:00', '10:01', 'L2', { startedAt: passed })).map(([, id]) => id), ['L2']);
    });
});

describe('timeByRecord', () => {
    it('adds up the active time of each record, the most first', () => {
        const spans = [span('10:00', '10:05', 'L1'), span('10:05', '10:30', 'L1', { state: 'idle' }), span('10:30', '10:40', 'L2'), span('10:40', '10:50', null), span('10:50', '10:52', 'L1'), span('10:52', '10:53', 'L1', { module: 'tickets' })];
        assert.deepEqual(timeByRecord(spans), [
            { module: 'leads', id: 'L2', seconds: 600 },
            { module: 'leads', id: 'L1', seconds: 420 },
            { module: 'tickets', id: 'L1', seconds: 60 },
        ]);
    });
});

describe('openOf', () => {
    it('tells what was open when, a record or only a page, idle or not', () => {
        const open = openOf([span('10:00', '10:10', 'L1'), span('10:10', '10:20', 'L1', { state: 'idle' }), span('10:20', '10:25', null), span('10:25', '10:30', null, { page: '/leads/new' }), span('11:00', '11:05', null), span('11:05', '11:05', 'L2')]);
        assert.deepEqual(
            open.map(({ module, id, from, to }) => [module, id, from, to]),
            [
                ['leads', 'L1', at('10:00'), at('10:20')],
                ['leads', null, at('10:20'), at('10:30')],
                ['leads', null, at('11:00'), at('11:05')],
            ],
        );
    });
});

describe('several days', () => {
    it('go along the same hours, from the earliest to the latest of any', () => {
        const row = (day: string, from: string, to: string) => ({ day, hours: { from: at(from, day).toISOString(), to: at(to, day).toISOString() } });
        assert.deepEqual(alongSameHours([row('2026-12-24', '09:00', '21:00'), row('2026-12-23', '07:00', '19:00')], TZ), [row('2026-12-24', '07:00', '21:00'), row('2026-12-23', '07:00', '21:00')]);
        assert.deepEqual(alongSameHours([], TZ), []);
    });
    it('add up what was due: on time or not for a day that is over, done by now for today', () => {
        const work = { late: 9, days: new Map([['2026-12-22', { total: 4, done: 3, onTime: 1 }], ['2026-12-24', { total: 5, done: 2, onTime: 2 }]]) };
        const days = ['2026-12-22', '2026-12-23', '2026-12-24'];
        assert.deepEqual(dueOver(work, days, '2026-12-24'), { total: 9, done: 3, late: 3 });
        assert.deepEqual(dueOver(work, days, '2026-12-25'), { total: 9, done: 3, late: 6 });
        assert.deepEqual(dueOver(undefined, days, '2026-12-24'), { total: 0, done: 0, late: 0 });
    });
    it('are at most 92, not to come and still kept', () => {
        const kept = (from: string, to: string) => () => assertDaysKept({ from, to }, '2026-01-01', '2026-12-24');
        assert.doesNotThrow(kept('2026-09-24', '2026-12-24'));
        for (const refused of [kept('2026-09-23', '2026-12-24'), kept('2026-12-25', '2026-12-25'), kept('2025-12-31', '2026-01-02')]) assert.throws(refused, { statusCode: 400 });
    });
});

describe('what is usual', () => {
    it('is the average, once enough days are known', () => {
        assert.equal(usualOf([4, 6, 9]), 6);
        assert.equal(usualOf([0, 0, 0]), 0);
        assert.equal(usualOf([4, 6]), null);
    });
    it('counts by the day of the office, only up to the time of day asked for', () => {
        const moments = [at('09:30'), at('16:00'), at('00:10'), at('10:00', '2026-12-23')];
        assert.deepEqual([...countByDay(moments, TZ, null)], [['2026-12-24', 3], ['2026-12-23', 1]]);
        assert.deepEqual([...countByDay(moments, TZ, '10:00')], [['2026-12-24', 2]]);
    });
    it('takes the running hour in proportion', () => {
        assert.equal(activeUntil({ 9: 3000, 10: 1800, 11: 3600 }, '10:20'), 3600);
        assert.equal(activeUntil({ 9: 3000 }, '09:00'), 0);
    });
});

describe('withoutCopies', () => {
    const email = (id: string, time: string, over: Partial<SentEmail> = {}): SentEmail => ({ id, username: 'asha', at: at(time), subject: 'Your quotation', fromCrm: true, record: null, ...over });
    const logged = (id: string, time: string, over: Partial<SentEmail> = {}) => email(id, time, { username: 'Asha', subject: 'your quotation ', fromCrm: false, ...over });
    const ids = (...args: Parameters<typeof withoutCopies>) => withoutCopies(...args).map(({ id }) => id);
    it('counts an email of the CRM and its copy in the mailbox once', () => {
        assert.deepEqual(ids([email('c1', '10:00')], [logged('m1', '10:01')]), ['c1']);
    });
    it('keeps a second email with the same subject, another subject, another time and another person', () => {
        assert.deepEqual(ids([email('c1', '10:00')], [logged('m1', '10:01'), logged('m2', '10:02')]), ['c1', 'm2']);
        assert.deepEqual(ids([email('c1', '10:00')], [logged('m1', '09:59', { subject: 'Hello' }), logged('m2', '11:00'), logged('m3', '10:03', { username: 'ravi' })]), ['m1', 'c1', 'm3', 'm2']);
    });
});

describe('dayQuerySchema', () => {
    it('takes a real day or none', () => {
        assert.deepEqual(dayQuerySchema.parse({}), {});
        assert.deepEqual(dayQuerySchema.parse({ date: '2026-12-24' }), { date: '2026-12-24' });
        assert.equal(dayQuerySchema.safeParse({ date: '2026-02-30' }).success, false);
        assert.equal(dayQuerySchema.safeParse({ date: 'today' }).success, false);
    });
    it('takes several days with the first before the last', () => {
        assert.equal(dayQuerySchema.safeParse({ from: '2026-12-21', to: '2026-12-24' }).success, true);
        for (const bad of [{ from: '2026-12-21' }, { to: '2026-12-24' }, { from: '2026-12-24', to: '2026-12-21' }]) assert.equal(dayQuerySchema.safeParse(bad).success, false);
    });
});
