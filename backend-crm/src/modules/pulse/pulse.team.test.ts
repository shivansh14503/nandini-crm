import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { zonedWallClockToInstant } from '../../utils/zonedTime.js';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { busyOf } from './pulse.busy.js';
import { goalBook, noGoals } from './pulse.goals.js';
import type { PulseUser } from './pulse.people.js';
import { periodAsked } from './pulse.asked.js';
import { defaultPulse } from './pulse.setting.js';
import type { DayTotals } from './pulse.spans.js';
import { byHourOf, cellOf, columnsOf, teamQuerySchema, teamRows, teamTable, totalsUntil, workFigures, type TeamFacts } from './pulse.team.js';
import type { WorkDay } from './pulse.work.js';

const TZ = 'Asia/Kolkata';
/** A Thursday. */
const TODAY = '2026-12-24';
const FIRST = '2025-12-23';
const at = (time: string, day = TODAY) => zonedWallClockToInstant(`${day}T${time}`, TZ);
const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: TZ, holidays: new Set() };

const user = (id: number, username: string, over: Partial<PulseUser> = {}): PulseUser => ({ id, person: { username, name: username, photoUrl: null, role: 'Sales' }, onLeave: false, awayOn: () => false, outUntil: null, ...over });
const asha = user(1, 'Asha');
const ravi = user(2, 'ravi');
const totals = (activeSeconds: number, hours: Record<string, number> = {}): DayTotals => ({ activeSeconds, idleSeconds: 0, recordsOpened: 0, firstAt: at('10:00'), lastAt: at('11:00'), hours, modules: {} });
const work = (total: number, onTime: number, done = onTime): WorkDay => ({ total, onTime, done });
const facts = (over: Partial<TeamFacts> = {}): TeamFacts => ({ totals: new Map(), work: new Map(), followUps: new Map(), emails: new Map(), calls: new Map(), meetings: new Map(), goals: noGoals, ...over });

describe('the days asked for', () => {
    const of = (query: Parameters<typeof periodAsked>[0]) => periodAsked(query, TODAY, FIRST);
    it('stops at today and compares with as many days before', () => {
        assert.deepEqual(of({ period: 'last_7_days' }), { period: { from: '2026-12-18', to: TODAY }, previous: { from: '2026-12-11', to: '2026-12-17' } });
        assert.deepEqual(of({ period: 'this_week' }), { period: { from: '2026-12-21', to: TODAY }, previous: { from: '2026-12-14', to: '2026-12-17' } });
        assert.deepEqual(of({ period: 'custom', from: '2026-12-31', to: '2026-12-23' }), { period: { from: '2026-12-23', to: TODAY }, previous: { from: '2026-12-21', to: '2026-12-22' } });
    });
    it('takes one day beside the day before', () => {
        assert.deepEqual(of({ period: 'today' }), { period: { from: TODAY, to: TODAY }, previous: { from: '2026-12-23', to: '2026-12-23' } });
        assert.deepEqual(of({ period: 'yesterday' }), { period: { from: '2026-12-23', to: '2026-12-23' }, previous: { from: '2026-12-22', to: '2026-12-22' } });
    });
    it('compares with nothing when the days before are no longer kept', () => {
        assert.equal(of({ period: 'custom', from: '2025-12-25', to: '2025-12-31' }).previous, null);
    });
    it('refuses days to come, days no longer kept and more than 92 days', () => {
        assert.throws(() => of({ period: 'custom', from: '2026-12-25', to: '2026-12-26' }), /still to come/);
        assert.throws(() => of({ period: 'custom', from: '2025-12-22', to: '2025-12-30' }), /so long ago/);
        assert.throws(() => of({ period: 'custom', from: '2026-09-23', to: TODAY }), /at most 92 days/);
        assert.equal(of({ period: 'custom', from: '2026-09-24', to: TODAY }).period.from, '2026-09-24');
    });
    it('needs both dates of a period of their own', () => {
        assert.equal(teamQuerySchema.parse({}).period, 'last_7_days');
        assert.equal(teamQuerySchema.safeParse({ period: 'custom', from: TODAY }).success, false);
    });
});

describe('workFigures', () => {
    const days = ['2026-12-23', TODAY];
    it('judges what is on time only by the days that are over', () => {
        const some = facts({ work: new Map([['asha', { late: 0, days: new Map([['2026-12-23', work(4, 3)], [TODAY, work(6, 0)]]) }]]) });
        assert.equal(workFigures([asha], days, some, TODAY).onTime, 75);
        assert.equal(workFigures([asha], [TODAY], some, TODAY).onTime, null);
    });
    it('averages active time over the days somebody was active, and adds the rest up', () => {
        const some = facts({ totals: new Map([[1, new Map([['2026-12-23', totals(3600)], [TODAY, totals(1800)]])], [2, new Map([['2026-12-23', totals(0)]])]]), followUps: new Map([['asha', new Map([[TODAY, 2]])], ['ravi', new Map([['2026-12-23', 1], ['2026-12-01', 9]])]]) });
        const figures = workFigures([asha, ravi], days, some, TODAY);
        assert.equal(figures.activeSeconds, 2700);
        assert.equal(figures.followUps, 3);
    });
    it('holds what was done against the goals of the days that are over', () => {
        const goals = goalBook([{ userId: 1, metric: 'calls', from: '2026-12-01', target: 10 }, { userId: 2, metric: 'calls', from: '2026-12-23', target: 5 }], ['calls'], () => true);
        const calls = new Map([['asha', new Map([['2026-12-22', 4], ['2026-12-23', 12], [TODAY, 1]])], ['ravi', new Map([['2026-12-22', 9]])]]);
        // Ravi had no goal on the 22nd: what he did then counts for nobody's.
        assert.deepEqual(workFigures([asha, ravi], ['2026-12-22', ...days], facts({ goals, calls }), TODAY).goals, { share: 64, goals: [{ key: 'calls', target: 25, done: 16 }] });
        assert.equal(workFigures([asha], [TODAY], facts({ goals, calls }), TODAY).goals, null);
        const away = user(1, 'Asha', { awayOn: () => true });
        assert.equal(workFigures([away], ['2026-12-22'], facts({ goals, calls }), TODAY).goals, null);
        assert.equal(workFigures([away], ['2026-12-22'], facts({ goals, calls, totals: new Map([[1, new Map([['2026-12-22', totals(600)]])]]) }), TODAY).goals?.share, 40);
    });
    it('has no calls and meetings when Pulse leaves them out', () => {
        const { calls, meetings } = workFigures([asha], days, facts({ calls: null, meetings: null }), TODAY);
        assert.deepEqual([calls, meetings], [null, null]);
    });
});

describe('totalsUntil', () => {
    it('is the day as it stood at that time, to hold half a day against', () => {
        assert.equal(totalsUntil(totals(9000, { 10: 3600, 11: 3600, 15: 1800 }), '11:30').activeSeconds, 5400);
    });
});

describe('the grid', () => {
    const period = { from: '2026-12-19', to: TODAY };
    it('has a column a working day, and a day off only with something on it', () => {
        const days = (some: TeamFacts) => columnsOf(period, [asha], some, { ...calendar, holidays: new Set(['2026-12-22']) }).map((column) => column.from);
        assert.equal(days(facts()).includes('2026-12-22'), false);
        assert.equal(days(facts()).includes('2026-12-20'), false);
        assert.equal(days(facts({ totals: new Map([[1, new Map([['2026-12-20', totals(60)]])]]) })).includes('2026-12-20'), true);
    });
    it('has a column for one day asked for by itself, also a day off', () => {
        const sunday = { from: '2026-12-20', to: '2026-12-20' };
        assert.deepEqual(columnsOf(sunday, [asha], facts(), calendar), [sunday]);
    });
    it('has a column a week for more than two weeks, from Monday', () => {
        assert.deepEqual(columnsOf({ from: '2026-12-09', to: TODAY }, [asha], facts(), calendar), [{ from: '2026-12-09', to: '2026-12-13' }, { from: '2026-12-14', to: '2026-12-20' }, { from: '2026-12-21', to: TODAY }]);
    });
    it('counts today in a column of its own, not in its week', () => {
        const some = facts({ work: new Map([['asha', { late: 0, days: new Map([['2026-12-23', work(2, 2)], [TODAY, work(5, 1)]]) }]]) });
        assert.deepEqual([cellOf([asha], { from: TODAY, to: TODAY }, some, TODAY)].map(({ total, onTime }) => [total, onTime]), [[5, 1]]);
        assert.deepEqual([cellOf([asha], { from: '2026-12-21', to: TODAY }, some, TODAY)].map(({ total, onTime }) => [total, onTime]), [[2, 2]]);
    });
    it('is away only when they were away on all of its days and did not work', () => {
        const away = user(1, 'Asha', { awayOn: (day) => day >= '2026-12-23' });
        assert.equal(cellOf([away], { from: '2026-12-23', to: '2026-12-23' }, facts(), TODAY).away, true);
        assert.equal(cellOf([away], { from: '2026-12-22', to: '2026-12-23' }, facts(), TODAY).away, false);
        assert.equal(cellOf([away], { from: '2026-12-23', to: '2026-12-23' }, facts({ totals: new Map([[1, new Map([['2026-12-23', totals(600)]])]]) }), TODAY).away, false);
    });
});

describe('teamRows', () => {
    const { attention } = defaultPulse();
    const rows = (late: number, onTime: number, limits = attention) => teamRows([asha], [], { from: '2026-12-23', to: '2026-12-23' }, facts({ work: new Map([['asha', { late, days: new Map([['2026-12-23', work(10, onTime)]]) }]]) }), new Map(), { attention: limits }, TODAY)[0].needsHelp;
    it('marks who has a lot late or does little on time, by the limits of the settings', () => {
        assert.deepEqual([rows(0, 6), rows(0, 5), rows(3, 10), rows(2, 10)], [false, true, true, false]);
        assert.equal(rows(9, 0, { ...attention, lateItems: null, onTimeBelow: null }), false);
    });
});

describe('byHourOf', () => {
    const clock = { now: at('11:20'), timeZone: TZ, day: TODAY };
    it('averages the people active in each hour by day of the week, without the hours to come', () => {
        const some = facts({ totals: new Map([[1, new Map([['2026-12-17', totals(4000, { 10: 3600, 11: 200 })], [TODAY, totals(3600, { 10: 3600 })]])], [2, new Map([['2026-12-17', totals(3600, { 10: 3600, 21: 900 })]])]]) });
        const { hours, days } = byHourOf({ from: '2026-12-17', to: TODAY }, [asha, ravi], some, calendar, clock);
        const thursday = days.find((day) => day.weekday === 3)!;
        const on = (hour: number) => thursday.people[hours.indexOf(hour)];
        assert.equal(on(10), 1.5);
        // 200 seconds are no work in that hour.
        assert.equal(on(11), 0);
        // Outside the business hours, and only the week before counts.
        assert.equal(on(21), 1);
        const alone = byHourOf({ from: TODAY, to: TODAY }, [asha], some, calendar, clock);
        assert.equal(alone.days[0].people[alone.hours.indexOf(12)], null);
    });
});

describe('teamTable', () => {
    const some = facts({ totals: new Map([[1, new Map([['2026-12-23', totals(5400)]])]]), work: new Map([['asha', { late: 2, days: new Map([['2026-12-23', work(4, 2, 3)]]) }]]), emails: new Map([['asha', new Map([['2026-12-23', 5]])]]) });
    const period = { from: '2026-12-22', to: '2026-12-23' };
    it('has a row a person, with numbers a spreadsheet adds up', () => {
        const { columns, cells } = teamTable('people', [asha, ravi], period, some, TODAY);
        assert.deepEqual(Object.fromEntries(columns.map(({ header }, i) => [header, cells[0][i]])), { From: '2026-12-22', To: '2026-12-23', Person: 'Asha', Role: 'Sales', Due: 4, Done: 3, 'Done on time': 2, 'On time %': 50, 'Goals %': '', 'Late now': 2, 'Follow-ups': 0, Calls: 0, Meetings: 0, Emails: 5, 'Active hours': 1.5, 'Days active': 1, 'Active hours a day': 1.5 });
        assert.equal(cells.length, 2);
        assert.ok(cells.every((row) => row.length === columns.length));
    });
    it('has a row a person and day with something on it', () => {
        const { columns, cells } = teamTable('days', [asha, ravi], period, { ...some, calls: null, meetings: null }, TODAY);
        assert.deepEqual(cells.map((row) => row.slice(0, 2)), [['2026-12-23', 'Asha']]);
        assert.equal(cells[0].length, columns.length);
        assert.equal(columns.some(({ header }) => header === 'Calls'), false);
    });
});

describe('busyOf', () => {
    const kinds = new Map([['meeting', 'meeting'], ['site visit', 'visit']] as const);
    const row = (id: string, person: string, over = {}) => ({ id, person, subject: 'With Kaveri', followupType: 'Meeting', status: 'Completed', startAt: at('10:00'), endAt: at('11:00'), allDay: false, ...over });
    it('counts an owner who is invited too once, and each guest', () => {
        assert.deepEqual(busyOf([row('a', 'asha'), row('a', 'Asha '), row('a', 'ravi'), row('a', 'somebody')], kinds, ['Asha', 'ravi']).map(({ username }) => username), ['Asha', 'ravi']);
    });
    it('takes a whole day only as a visit', () => {
        assert.deepEqual(busyOf([row('a', 'asha', { allDay: true }), row('b', 'asha', { allDay: true, followupType: 'Site Visit' })], kinds, ['asha']).map(({ activityId, kind }) => [activityId, kind]), [['b', 'visit']]);
    });
});
