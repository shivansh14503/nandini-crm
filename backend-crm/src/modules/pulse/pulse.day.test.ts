import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { activeUntil, countByDay, dayQuerySchema, timeByRecord, usualOf, visitsOf } from './pulse.day.js';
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
});
