import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { PulseUser } from './pulse.people.js';
import type { DayTotals } from './pulse.spans.js';
import { countedSince, daysCounted, leastFirst, levelOf, moduleUse, usageRow, type Trace, type UsageFacts } from './pulse.usage.js';

/** A Thursday. */
const TODAY = '2026-12-24';
/** Monday to Thursday. */
const WEEK = ['2026-12-21', '2026-12-22', '2026-12-23', TODAY];
const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set() };
const at = (day: string) => new Date(`${day}T06:00:00Z`);

const user = (over: Partial<PulseUser> = {}): PulseUser => ({ id: 1, person: { username: 'Asha', name: 'Asha', photoUrl: null, role: 'Sales' }, onLeave: false, awayOn: () => false, outUntil: null, ...over });
const totals = (modules: Record<string, number>): DayTotals => ({ activeSeconds: Object.values(modules).reduce((sum, seconds) => sum + seconds, 0), idleSeconds: 0, recordsOpened: 0, firstAt: at(TODAY), lastAt: at(TODAY), hours: {}, modules });
const active = (days: Record<string, Record<string, number>>): UsageFacts['totals'] => new Map([[1, new Map(Object.entries(days).map(([day, modules]) => [day, totals(modules)]))]]);
const trace = (over: Partial<Trace>): Trace => ({ username: 'Asha', day: null, module: null, created: 0, changed: 0, imported: 0, at: at('2026-12-21'), ...over });
const facts = (over: Partial<UsageFacts> = {}): UsageFacts => ({
    days: WEEK,
    totals: new Map(),
    traces: new Map(),
    recordedDays: new Set(WEEK.slice(0, 3)),
    accounts: new Map([[1, { since: '2026-01-01', lastLoginAt: null, invited: false }]]),
    seen: new Map(),
    ...over,
});
const limits = { highMinutes: 120, mediumMinutes: 30 };
const row = (over: Partial<UsageFacts> = {}, who = user()) => usageRow(who, facts(over), calendar, limits, TODAY);

before(() => setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: { leads: { view: 'own' }, contacts: { view: 'all' }, tickets: { view: 'none', edit: 'all' } } }]));
after(() => setSnapshotForTests(null));

describe('how much somebody uses the CRM', () => {
    it('is told by the time they were active on an average working day', () => {
        const of = (minutes: number) => levelOf(3, minutes * 60, limits);
        assert.deepEqual([of(120), of(119.99), of(30), of(29.99), of(0)], ['high', 'medium', 'medium', 'low', 'low']);
        assert.equal(levelOf(0, 0, limits), 'inactive');
        assert.equal(levelOf(3, 3600, { highMinutes: 60, mediumMinutes: 15 }), 'high');
    });

    it('counts a day they were active, signed in or changed something on, once', () => {
        const some = row({ totals: active({ '2026-12-21': { leads: 60 }, '2026-12-22': { leads: 0 } }), traces: new Map([['asha', [trace({ day: '2026-12-21', created: 1, changed: 2 }), trace({ day: '2026-12-23', imported: 40 }), trace({ module: 'leads', created: 1, changed: 2 })]]]) });
        assert.deepEqual([some.days, some.of, some.changes, some.activeSeconds, some.level], [2, 3, 43, 20, 'low']);
    });

    it('averages their time over the working days they were there, and today only once that doesn’t pull it down', () => {
        const averageOf = (today: number) => row({ totals: active({ '2026-12-21': { leads: 3000 }, '2026-12-22': { leads: 6000 }, ...(today ? { [TODAY]: { leads: today } } : {}) }) });
        assert.deepEqual([averageOf(0).activeSeconds, averageOf(600).activeSeconds, averageOf(7000).activeSeconds], [3000, 3000, 4000]);
        assert.deepEqual([averageOf(600).days, averageOf(600).of, averageOf(600).level], [3, 4, 'medium']);
    });

    it('misses nobody today, on a day off, on a day away, before their account or while nothing was recorded', () => {
        assert.deepEqual([row().days, row().of, row().level], [0, 3, 'inactive']);
        assert.equal(row({ days: ['2026-12-20', ...WEEK], recordedDays: new Set(['2026-12-20', ...WEEK]) }).of, 3);
        assert.equal(row({}, user({ awayOn: (day) => day === '2026-12-22' })).of, 2);
        assert.equal(row({ accounts: new Map([[1, { since: '2026-12-23', lastLoginAt: null, invited: false }]]) }).of, 1);
        assert.equal(row({ recordedDays: new Set(['2026-12-23']) }).of, 1);
    });

    it('goes by today so far when it is the only day', () => {
        const today = (over: Partial<UsageFacts> = {}, who = user()) => {
            const { days, of, level } = row({ days: [TODAY], recordedDays: new Set(), ...over }, who);
            return [days, of, level];
        };
        assert.deepEqual(today(), [0, 1, 'inactive']);
        assert.deepEqual(today({ totals: active({ [TODAY]: { leads: 5 } }) }), [1, 1, 'low']);
        assert.deepEqual(today({}, user({ awayOn: () => true })), [0, 0, null]);
    });

    it('is not told of somebody on leave', () => {
        assert.equal(row({}, user({ onLeave: true })).level, null);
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
    it('are told of when working days of the period come before them', () => {
        assert.equal(countedSince({ days: WEEK.slice(1) }, period, calendar), '2026-12-22');
        // The day before is a Sunday.
        assert.equal(countedSince({ days: WEEK }, { from: '2026-12-20', to: TODAY }, calendar), null);
        assert.equal(countedSince({ days: [] }, period, calendar), null);
    });
});

describe('which modules are used', () => {
    it('tells those somebody opened or changed something in, and those their role opens that they didn’t', () => {
        const some = row({ totals: active({ '2026-12-21': { leads: 60, other: 30, contacts: 0 } }), traces: new Map([['asha', [trace({ module: 'tickets', changed: 1 })]]]) });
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
    it('puts who was active least first, then on the fewest days, then who was seen longest ago, and whom it can’t be told of last', () => {
        const named = (name: string, over: object) => ({ ...row(), person: { username: name, name, photoUrl: null, role: 'Sales' }, ...over });
        const rows = [named('leave', { level: null }), named('much', { level: 'high', activeSeconds: 9000, days: 1 }), named('signs in', { level: 'low', days: 3 }), named('gone', { lastSeen: '2026-11-01T00:00:00.000Z' }), named('new', { lastSeen: null })];
        assert.deepEqual(rows.sort(leastFirst).map(({ person }) => person.name), ['new', 'gone', 'signs in', 'much', 'leave']);
    });
});
