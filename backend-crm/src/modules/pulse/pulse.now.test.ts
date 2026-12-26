import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { addDays, zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import type { Busy } from './pulse.busy.js';
import { byNeed, hoursOf, modulesInUse, nowRow, slippingShare, stretchesOf, workdaysBefore, type NowContext, type NowFacts } from './pulse.now.js';
import type { PulseUser } from './pulse.people.js';
import { defaultPulse } from './pulse.setting.js';
import type { Span } from './pulse.spans.js';
import type { PersonWork, WorkDay } from './pulse.work.js';

const TZ = 'Asia/Kolkata';
/** A Thursday. */
const DAY = '2026-12-24';
const at = (time: string, day = DAY) => zonedWallClockToInstant(`${day}T${time}`, TZ);
const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: TZ, holidays: new Set() };

const span = (from: string, to: string, state: Span['state'] = 'active', place: Partial<Span> = {}): Span => ({ startedAt: at(from), endedAt: at(to), state, page: '/leads', module: 'leads', recordId: null, ...place });
const call = (from: string, to: string, over: Partial<Busy> = {}): Busy => ({ username: 'asha', activityId: 'a1', kind: 'call', title: 'Call with Kaveri', from: at(from), to: at(to), done: false, ...over });
const day = (total: number, onTime = total, done = onTime): WorkDay => ({ total, onTime, done });
const work = (late: number, days: Record<string, WorkDay> = {}): PersonWork => ({ late, days: new Map(Object.entries(days)) });

const user = (over: Partial<PulseUser> = {}): PulseUser => ({
    id: 1,
    person: { username: 'asha', name: 'Asha Rao', photoUrl: null, role: 'Sales Executive' },
    onLeave: false,
    awayOn: () => false,
    outUntil: null,
    ...over,
});
const facts = (over: Partial<NowFacts> = {}): NowFacts => ({ user: user(), recorded: true, spans: [], seenBefore: null, busy: [], work: undefined, followUps: 0, goals: new Map(), remindedAt: null, ...over });
const context = (now: string, over: Partial<NowContext> = {}): NowContext => ({
    clock: { now: at(now), timeZone: TZ, day: DAY },
    workday: true,
    workdays: ['2026-12-21', '2026-12-22', '2026-12-23'],
    settings: defaultPulse(),
    names: (module, id) => ({ module, id, name: id && `Record ${id}` }),
    ...over,
});

describe('nowRow: the goals of the day', () => {
    it('counts what took place today towards them: a call that is still to come or began yesterday does not', () => {
        const busy = [call('10:00', '10:10', { done: true }), call('10:20', '10:30'), call('10:50', '11:20'), call('15:00', '15:10'), call('11:00', '11:30', { kind: 'visit', from: at('18:00', '2026-12-23') }), call('09:30', '10:00', { kind: 'visit', done: true })];
        const goals = new Map([['calls', 4], ['meetings', 1], ['followUps', 5]] as const);
        assert.deepEqual(nowRow(facts({ busy, goals, followUps: 2 }), context('11:00')).goals, { share: 63, goals: [{ key: 'calls', target: 4, done: 2 }, { key: 'meetings', target: 1, done: 1 }, { key: 'followUps', target: 5, done: 2 }] });
        assert.equal(nowRow(facts({ busy }), context('11:00')).goals, null);
    });
});

describe('nowRow: what a person is doing', () => {
    it('is active on the page they have open, since they opened it', () => {
        const row = nowRow(facts({ spans: [span('10:00', '10:30'), span('10:30', '10:59', 'active', { recordId: 'L1' })] }), context('11:00'));
        assert.equal(row.state, 'active');
        assert.equal(row.since, at('10:30').toISOString());
        assert.deepEqual(row.place, { module: 'leads', record: { module: 'leads', id: 'L1', name: 'Record L1' } });
        assert.equal(row.activeSeconds, 59 * 60);
        assert.deepEqual(row.flags, []);
    });
    it('is idle since the first of the idle stretches that follow each other', () => {
        const row = nowRow(facts({ spans: [span('10:00', '10:20'), span('10:20', '10:30', 'idle'), span('10:30', '10:35', 'idle')] }), context('10:36'));
        assert.equal(row.state, 'idle');
        assert.equal(row.since, at('10:20').toISOString());
        assert.deepEqual(row.flags, []);
    });
    it('is offline once nothing was heard for a while, last seen then', () => {
        const row = nowRow(facts({ spans: [span('10:00', '10:20')] }), context('10:40'));
        assert.equal(row.state, 'offline');
        assert.equal(row.place, null);
        assert.equal(row.since, at('10:20').toISOString());
    });
    it('is last seen on an earlier day when nothing was recorded today', () => {
        const before = at('18:10', '2026-12-23');
        assert.equal(nowRow(facts({ seenBefore: before }), context('09:30')).since, before.toISOString());
    });
    it('is on leave until the day after the last one away, and needs no attention', () => {
        const away = user({ awayOn: () => true, outUntil: '2026-12-26' });
        const row = nowRow(facts({ user: away, work: work(9) }), context('15:00'));
        assert.equal(row.state, 'leave');
        assert.equal(row.back, '2026-12-27');
        assert.deepEqual(row.flags, []);
    });
    it('shows somebody on leave who works anyway as they are', () => {
        assert.equal(nowRow(facts({ user: user({ awayOn: () => true }), spans: [span('10:00', '10:59')] }), context('11:00')).state, 'active');
    });
    it('tells the call they are in, by name only when the viewer may open it', () => {
        const busy = [call('10:50', '11:20')];
        assert.deepEqual(nowRow(facts({ busy }), context('11:00')).busy, { kind: 'call', title: 'Call with Kaveri', until: at('11:20').toISOString() });
        const hidden = nowRow(facts({ busy }), context('11:00', { names: (module) => ({ module, id: null, name: null }) }));
        assert.equal(hidden.busy?.title, null);
        assert.equal(hidden.day.at(-1)?.label, null);
    });
    it('draws calls that took place, up to now, and none that is only planned', () => {
        const { day: strip } = nowRow(facts({ busy: [call('10:00', '10:10'), call('10:20', '10:30', { done: true }), call('10:50', '11:20'), call('12:00', '12:10')] }), context('11:00'));
        assert.deepEqual(
            strip.map(({ from, to, kind }) => [from, to, kind]),
            [
                [at('10:20').toISOString(), at('10:30').toISOString(), 'busy'],
                [at('10:50').toISOString(), at('11:00').toISOString(), 'busy'],
            ],
        );
    });
});

describe('nowRow: who needs attention', () => {
    const flags = (over: Partial<NowFacts>, now: string, more: Partial<NowContext> = {}) => nowRow(facts(over), context(now, more)).flags;

    it('is missing from the set time on, on a working day', () => {
        assert.deepEqual(flags({}, '10:59'), []);
        assert.deepEqual(flags({}, '11:00'), ['missing']);
        assert.deepEqual(flags({}, '11:00', { workday: false }), []);
        assert.deepEqual(flags({}, '11:00', { settings: { attention: { ...defaultPulse().attention, notSignedInBy: null } } }), []);
    });
    it('is not missing when nothing is recorded about them, or a visit began', () => {
        assert.deepEqual(flags({ recorded: false }, '12:00'), []);
        assert.deepEqual(flags({ busy: [call('10:00', '13:00', { kind: 'visit' })] }, '12:00'), []);
        assert.deepEqual(flags({ busy: [call('16:00', '17:00')] }, '12:00'), ['missing']);
    });
    it('is idle from the set minutes on, unless in a call', () => {
        const spans = [span('10:00', '10:20'), span('10:20', '10:39', 'idle')];
        assert.deepEqual(flags({ spans }, '10:39'), []);
        assert.deepEqual(flags({ spans }, '10:40'), ['idle']);
        assert.deepEqual(flags({ spans, busy: [call('10:15', '10:45')] }, '10:40'), []);
    });
    it('is late from the set number on, also before signing in', () => {
        assert.deepEqual(flags({ work: work(2) }, '10:00'), []);
        assert.deepEqual(flags({ work: work(3) }, '10:00'), ['late']);
        assert.deepEqual(flags({ work: work(3) }, '11:30'), ['missing', 'late']);
    });
    it('is slipping with the share when little was done on time', () => {
        const row = nowRow(facts({ work: work(0, { '2026-12-22': day(4, 1), '2026-12-23': day(4, 2) }) }), context('10:00'));
        assert.deepEqual(row.flags, ['slipping']);
        assert.equal(row.onTime, 38);
    });
});

describe('slippingShare', () => {
    const DAYS = ['2026-12-21', '2026-12-22', '2026-12-23'];
    it('takes two poor days, and counts the good one into the share', () => {
        assert.equal(slippingShare(work(0, { '2026-12-21': day(10, 10), '2026-12-22': day(10, 5), '2026-12-23': day(10, 3) }), DAYS, 60), 60);
        assert.equal(slippingShare(work(0, { '2026-12-22': day(10, 9), '2026-12-23': day(10, 1) }), DAYS, 60), null);
    });
    it('passes over days with nothing due, and is off without a limit', () => {
        assert.equal(slippingShare(work(0, { '2026-12-23': day(10, 1) }), DAYS, 60), null);
        assert.equal(slippingShare(undefined, DAYS, 60), null);
        assert.equal(slippingShare(work(0, { '2026-12-22': day(1, 0), '2026-12-23': day(1, 0) }), DAYS, null), null);
    });
});

describe('stretchesOf', () => {
    it('joins stretches of the same kind that follow each other', () => {
        const strip = stretchesOf([span('10:00', '10:10'), span('10:10', '10:20', 'active', { page: '/tickets' }), span('10:20', '10:30', 'idle'), span('10:40', '10:50'), span('10:50', '10:50')]);
        assert.deepEqual(
            strip.map(({ from, kind }) => [from, kind]),
            [
                [at('10:00').toISOString(), 'active'],
                [at('10:20').toISOString(), 'idle'],
                [at('10:40').toISOString(), 'active'],
            ],
        );
    });
});

describe('the order and the modules in use', () => {
    const row = (name: string, over: Partial<NowFacts>, now = '11:30') => nowRow(facts({ ...over, user: user({ person: { username: name, name, photoUrl: null, role: '' } }) }), context(now));
    const active = [span('11:00', '11:29')];
    it('puts who needs attention first, then who is there, then by name', () => {
        const rows = [row('Zoya', { spans: active }), row('Bina', { spans: [span('10:00', '10:20')] }), row('Anil', { spans: active }), row('Late', { spans: active, work: work(5) }), row('Gone', {})];
        assert.deepEqual(rows.sort(byNeed).map(({ person }) => person.name), ['Gone', 'Late', 'Anil', 'Zoya', 'Bina']);
    });
    it('counts the modules active people have open', () => {
        const ticket = [span('11:00', '11:29', 'active', { module: 'tickets' })];
        const idle = [span('11:20', '11:29', 'idle', { module: 'tickets' })];
        assert.deepEqual(modulesInUse([row('A', { spans: ticket }), row('B', { spans: ticket }), row('C', { spans: active }), row('D', { spans: idle }), row('E', {})]), [
            { module: 'tickets', value: 2 },
            { module: 'leads', value: 1 },
        ]);
    });
});

describe('the hours and working days', () => {
    it('shows the business hours, wider when something was recorded outside them', () => {
        const usual = hoursOf(calendar, DAY, []);
        const wide = hoursOf(calendar, DAY, [{ from: at('07:40').toISOString(), to: at('21:10').toISOString() }]);
        assert.equal(wide.from, at('07:00').toISOString());
        assert.equal(wide.to, at('22:00').toISOString());
        assert.ok(usual.from > wide.from && usual.to < wide.to);
    });
    it('has hours for a day the business is closed', () => {
        const closed = hoursOf({ ...calendar, holidays: new Set([DAY]) }, DAY, []);
        assert.equal(closed.from, at('09:00').toISOString());
        assert.equal(closed.to, at('19:00').toISOString());
    });
    it('steps over weekends and holidays', () => {
        const days = workdaysBefore({ ...calendar, holidays: new Set(['2026-12-23']) }, DAY, 3);
        assert.equal(days.length, 3);
        assert.ok(!days.includes('2026-12-23') && !days.includes('2026-12-20'));
        assert.deepEqual(days, [...days].sort());
        assert.ok(days.every((one) => one < DAY && one > addDays(DAY, -7)));
    });
});
