import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { PulseUser } from './pulse.people.js';
import type { DayTotals } from './pulse.spans.js';
import { daysCounted, leastFirst, levelOf, moduleUse, usageRow, type Trace, type UsageFacts } from './pulse.usage.js';

/** A Thursday. */
const TODAY = '2026-12-24';
/** Monday to Thursday. */
const WEEK = ['2026-12-21', '2026-12-22', '2026-12-23', TODAY];
const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set() };
const at = (day: string) => new Date(`${day}T06:00:00Z`);

const user = (over: Partial<PulseUser> = {}): PulseUser => ({ id: 1, person: { username: 'Asha', name: 'Asha', photoUrl: null, role: 'Sales' }, onLeave: false, awayOn: () => false, outUntil: null, ...over });
const totals = (modules: Record<string, number>): DayTotals => ({ activeSeconds: Object.values(modules).reduce((sum, seconds) => sum + seconds, 0), idleSeconds: 0, recordsOpened: 0, firstAt: at(TODAY), lastAt: at(TODAY), hours: {}, modules });
const active = (days: Record<string, Record<string, number>>): UsageFacts['totals'] => new Map([[1, new Map(Object.entries(days).map(([day, modules]) => [day, totals(modules)]))]]);
const trace = (over: Partial<Trace>): Trace => ({ username: 'Asha', day: null, module: null, count: 0, at: at('2026-12-21'), ...over });
const facts = (over: Partial<UsageFacts> = {}): UsageFacts => ({
    days: WEEK,
    totals: new Map(),
    traces: new Map(),
    recordedDays: new Set(WEEK.slice(0, 3)),
    accepted: new Set([1]),
    accounts: new Map([[1, { since: '2026-01-01', lastLoginAt: null, invited: false }]]),
    seen: new Map(),
    ...over,
});
const row = (over: Partial<UsageFacts> = {}, who = user()) => usageRow(who, facts(over), calendar, TODAY);

before(() => setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: { leads: { view: 'own' }, contacts: { view: 'all' }, tickets: { view: 'none', edit: 'all' } } }]));
after(() => setSnapshotForTests(null));

describe('how often somebody uses the CRM', () => {
    it('is told by the share of the days', () => {
        assert.deepEqual([levelOf(0, 20), levelOf(4, 20), levelOf(5, 20), levelOf(11, 20), levelOf(12, 20)], ['never', 'hardly', 'sometimes', 'sometimes', 'regularly']);
    });

    it('counts a day they were active, signed in or changed something on, once', () => {
        const some = row({ totals: active({ '2026-12-21': { leads: 60 }, '2026-12-22': { leads: 0 } }), traces: new Map([['asha', [trace({ day: '2026-12-21', count: 3 }), trace({ day: '2026-12-23' }), trace({ module: 'leads', count: 3 })]]]) });
        assert.deepEqual([some.days, some.of, some.changes, some.activeSeconds, some.level], [2, 3, 3, 60, 'regularly']);
    });

    it('misses nobody today, on a day off, on a day away, before their account or while nothing was recorded', () => {
        assert.deepEqual([row().days, row().of, row().level], [0, 3, 'never']);
        assert.equal(row({ days: ['2026-12-20', ...WEEK], recordedDays: new Set(['2026-12-20', ...WEEK]) }).of, 3);
        assert.equal(row({}, user({ awayOn: (day) => day === '2026-12-22' })).of, 2);
        assert.equal(row({ accounts: new Map([[1, { since: '2026-12-23', lastLoginAt: null, invited: false }]]) }).of, 1);
        assert.equal(row({ recordedDays: new Set(['2026-12-23']) }).of, 1);
        assert.deepEqual([row({ days: [TODAY], recordedDays: new Set() }).of, row({ days: [TODAY], recordedDays: new Set() }).level], [0, null]);
        assert.deepEqual([row({ days: [TODAY], totals: active({ [TODAY]: { leads: 5 } }) }).days, row({ days: [TODAY], totals: active({ [TODAY]: { leads: 5 } }) }).of], [1, 1]);
    });

    it('is not told of somebody on leave, or somebody whose pages aren’t recorded who was there', () => {
        assert.equal(row({}, user({ onLeave: true })).level, null);
        const signedIn = { accepted: new Set<number>(), traces: new Map([['asha', [trace({ day: '2026-12-21' })]]]) };
        assert.deepEqual([row(signedIn).level, row(signedIn).unused], [null, []]);
        assert.equal(row({ accepted: new Set<number>() }).level, 'never');
    });

    it('knows the last time they were seen from any of its sources', () => {
        assert.equal(row().lastSeen, null);
        const lastLoginAt = at('2026-12-01');
        assert.equal(row({ accounts: new Map([[1, { since: '2026-01-01', lastLoginAt, invited: false }]]) }).lastSeen, lastLoginAt.toISOString());
        assert.equal(row({ seen: new Map([[1, at('2026-12-22')]]), traces: new Map([['asha', [trace({ day: '2026-12-21' })]]]) }).lastSeen, at('2026-12-22').toISOString());
    });
});

describe('the days that can be judged', () => {
    const period = { from: '2026-12-21', to: TODAY };
    it('begin with the first one something was recorded on, gaps after it included', () => {
        assert.deepEqual(daysCounted(period, new Set(['2026-12-22']), TODAY), WEEK.slice(1));
        assert.deepEqual(daysCounted(period, new Set(), TODAY), [TODAY]);
        assert.deepEqual(daysCounted({ from: '2026-12-21', to: '2026-12-22' }, new Set(), TODAY), []);
    });
});

describe('which modules are used', () => {
    it('tells those somebody opened or changed something in, and those their role opens that they didn’t', () => {
        const some = row({ totals: active({ '2026-12-21': { leads: 60, other: 30, contacts: 0 } }), traces: new Map([['asha', [trace({ module: 'tickets', count: 1 })]]]) });
        assert.deepEqual(some.modules, ['leads', 'tickets']);
        assert.deepEqual(some.unused, ['contacts', 'reports']);
    });

    it('counts those who opened one out of those who can, the least used first, without modules nobody can open', () => {
        const one = row({ totals: active({ '2026-12-21': { leads: 60 } }) });
        const away = row({}, user({ onLeave: true }));
        assert.deepEqual(moduleUse([one, row(), away]), [
            { module: 'contacts', people: 0, of: 2 },
            { module: 'reports', people: 0, of: 2 },
            { module: 'leads', people: 1, of: 2 },
        ]);
    });
});

describe('the order of the people', () => {
    it('puts who uses it least first, then who was seen longest ago, and whom it can’t be told of last', () => {
        const named = (name: string, over: object) => ({ ...row(), person: { username: name, name, photoUrl: null, role: 'Sales' }, ...over });
        const rows = [named('leave', { level: null }), named('often', { level: 'regularly', days: 3 }), named('gone', { lastSeen: '2026-11-01T00:00:00.000Z' }), named('new', { lastSeen: null })];
        assert.deepEqual(rows.sort(leastFirst).map(({ person }) => person.name), ['new', 'gone', 'often', 'leave']);
    });
});
