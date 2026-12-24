import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    describeTiming,
    isoWeekday,
    LAST_DAY_OF_MONTH,
    lastDayOfMonth,
    nextRunAfter,
    runOutcome,
    runSummary,
    sendsOn,
    type RecipientResult,
    type ScheduleTiming,
} from './schedule.core.js';
import { DEFAULT_DISPLAY_FORMATS } from '../company-formats/core/displayFormats.js';
import { narrowedTo } from './schedule.files.js';
import { parseRecipients, targetPath } from './schedule.runner.js';
import { scheduleCreateSchema, scheduleTestSchema } from './schedule.validator.js';

const TZ = 'Asia/Kolkata';
const always = () => true;
const at = (iso: string) => new Date(iso);

describe('schedule timing', () => {
    it('knows weekdays and month ends', () => {
        assert.equal(isoWeekday('2026-12-07'), 1); // Monday
        assert.equal(isoWeekday('2026-12-13'), 7); // Sunday
        assert.equal(lastDayOfMonth('2027-02-10'), 28);
        assert.equal(lastDayOfMonth('2028-02-10'), 29);
        assert.equal(lastDayOfMonth('2026-12-01'), 31);
    });

    it('sends on the right days', () => {
        const weekly: ScheduleTiming = { frequency: 'weekly', dayOfPeriod: 1, hour: 9 };
        assert.equal(sendsOn(weekly, '2026-12-07', always), true);
        assert.equal(sendsOn(weekly, '2026-12-08', always), false);
        const last: ScheduleTiming = { frequency: 'monthly', dayOfPeriod: LAST_DAY_OF_MONTH, hour: 18 };
        assert.equal(sendsOn(last, '2027-02-28', always), true);
        assert.equal(sendsOn(last, '2026-12-30', always), false);
        assert.equal(sendsOn(last, '2026-12-31', always), true);
        const workdays: ScheduleTiming = { frequency: 'workdays', dayOfPeriod: null, hour: 9 };
        assert.equal(sendsOn(workdays, '2026-12-13', (d) => d !== '2026-12-13'), false);
    });

    it('finds the next send time in the business time zone', () => {
        const daily: ScheduleTiming = { frequency: 'daily', dayOfPeriod: null, hour: 9 };
        // 08:00 IST → 09:00 IST the same day (03:30 UTC).
        assert.equal(nextRunAfter(daily, at('2026-12-09T02:30:00Z'), TZ, always)?.toISOString(), '2026-12-09T03:30:00.000Z');
        // Exactly at 09:00 IST → tomorrow.
        assert.equal(nextRunAfter(daily, at('2026-12-09T03:30:00Z'), TZ, always)?.toISOString(), '2026-12-10T03:30:00.000Z');
        const monday: ScheduleTiming = { frequency: 'weekly', dayOfPeriod: 1, hour: 9 };
        assert.equal(nextRunAfter(monday, at('2026-12-09T03:30:00Z'), TZ, always)?.toISOString(), '2026-12-14T03:30:00.000Z');
        const workdays: ScheduleTiming = { frequency: 'workdays', dayOfPeriod: null, hour: 9 };
        const noWeekend = (d: string) => isoWeekday(d) < 6;
        // Friday 10:00 IST → Monday.
        assert.equal(nextRunAfter(workdays, at('2026-12-11T04:30:00Z'), TZ, noWeekend)?.toISOString(), '2026-12-14T03:30:00.000Z');
        assert.equal(nextRunAfter(workdays, at('2026-12-11T04:30:00Z'), TZ, () => false), null);
        const lastDay: ScheduleTiming = { frequency: 'monthly', dayOfPeriod: LAST_DAY_OF_MONTH, hour: 0 };
        assert.equal(nextRunAfter(lastDay, at('2027-01-31T00:00:00Z'), TZ, always)?.toISOString(), '2027-02-27T18:30:00.000Z');
    });

    it('describes the timing', () => {
        assert.equal(describeTiming({ frequency: 'daily', dayOfPeriod: null, hour: 7 }), 'Every day at 07:00');
        assert.equal(describeTiming({ frequency: 'workdays', dayOfPeriod: null, hour: 9 }), 'Every working day at 09:00');
        assert.equal(describeTiming({ frequency: 'weekly', dayOfPeriod: 5, hour: 18 }), 'Every Friday at 18:00');
        assert.equal(describeTiming({ frequency: 'monthly', dayOfPeriod: 2, hour: 9 }), 'On the 2nd of every month at 09:00');
        assert.equal(describeTiming({ frequency: 'monthly', dayOfPeriod: 11, hour: 9 }), 'On the 11th of every month at 09:00');
        assert.equal(describeTiming({ frequency: 'monthly', dayOfPeriod: LAST_DAY_OF_MONTH, hour: 9 }), 'On the last day of every month at 09:00');
    });
});

describe('schedule run outcome', () => {
    const r = (status: RecipientResult['status']): RecipientResult => ({ username: 'a', status, message: '' });

    it('is done, partial, failed or skipped', () => {
        assert.equal(runOutcome([r('sent'), r('skipped')]), 'done');
        assert.equal(runOutcome([r('sent'), r('failed')]), 'partial');
        assert.equal(runOutcome([r('failed'), r('skipped')]), 'failed');
        assert.equal(runOutcome([r('skipped')]), 'skipped');
        assert.equal(runOutcome([]), 'skipped');
    });

    it('sums up the run', () => {
        assert.equal(runSummary([]), 'Nobody to email');
        assert.equal(runSummary([r('sent')]), '1 of 1 person emailed');
        assert.equal(runSummary([r('sent'), r('failed'), r('skipped')]), '1 of 3 people emailed, 1 failed');
    });
});

describe('schedule validation', () => {
    const base = {
        name: 'Weekly leads',
        targetKind: 'report',
        reportSource: 'saved',
        targetId: 'r1',
        format: 'xlsx',
        frequency: 'weekly',
        dayOfPeriod: 1,
        hour: 9,
        recipients: { users: ['asha', 'Asha'], roleIds: [2, 2] },
    };

    it('accepts a schedule and tidies it', () => {
        const parsed = scheduleCreateSchema.parse(base);
        assert.deepEqual(parsed.recipients, { users: ['Asha'], roleIds: [2] });
        assert.equal(parsed.skipEmpty, false);
        assert.equal(parsed.isActive, true);
        const daily = scheduleCreateSchema.parse({ ...base, frequency: 'daily', dayOfPeriod: 3 });
        assert.equal(daily.dayOfPeriod, null);
        const dashboard = scheduleCreateSchema.parse({ ...base, targetKind: 'dashboard', format: 'pdf' });
        assert.equal(dashboard.reportSource, null);
    });

    it('refuses what does not fit', () => {
        const issue = (body: object) => scheduleCreateSchema.safeParse({ ...base, ...body }).error?.issues[0]?.path.join('.');
        assert.equal(issue({ targetKind: 'dashboard', format: 'xlsx' }), 'format');
        assert.equal(issue({ reportSource: null }), 'reportSource');
        assert.equal(issue({ dayOfPeriod: 8 }), 'dayOfPeriod');
        assert.equal(issue({ frequency: 'monthly', dayOfPeriod: 29 }), 'dayOfPeriod');
        assert.equal(scheduleCreateSchema.safeParse({ ...base, frequency: 'monthly', dayOfPeriod: LAST_DAY_OF_MONTH }).success, true);
        assert.equal(issue({ recipients: { users: [], roleIds: [] } }), 'recipients.users');
        assert.equal(issue({ hour: 24 }), 'hour');
        assert.equal(scheduleTestSchema.safeParse({ name: 'x', targetKind: 'dashboard', targetId: 'd1', format: 'csv' }).success, false);
    });
});

describe('what an emailed dashlet says about itself', () => {
    const reader = { user: { id: 1, username: 'Asha.Rao', role: 'Sales' }, ctx: { userNames: new Map([['asha.rao', 'Asha Rao'], ['ravi', 'Ravi Kumar']]) }, formats: DEFAULT_DISPLAY_FORMATS };
    const days = (from: string, to: string) => ({ from, to, field: 'startAt', label: 'Start', replaces: false });

    it('is whose records it shows and which days, when it was narrowed to some', () => {
        assert.deepEqual(narrowedTo({ kind: 'me' }, { people: true, period: days('2026-12-24', '2026-12-24') }, reader), ['Asha Rao', '24 Dec 2026 by Start']);
        assert.deepEqual(narrowedTo({ kind: 'user', username: 'Ravi' }, { people: true, period: null }, reader), ['Ravi Kumar']);
        assert.deepEqual(narrowedTo({ kind: 'user', username: 'gone' }, { people: true, period: null }, reader), ['gone']);
        assert.deepEqual(narrowedTo({ kind: 'team' }, { people: true, period: days('2026-12-28', '2027-01-03') }, reader), ['Asha Rao and their team', '28 Dec 2026 – 03 Jan 2027 by Start']);
    });

    it('is nothing where nothing was narrowed: nobody was picked, or its records have no owner', () => {
        assert.deepEqual(narrowedTo({ kind: 'everyone' }, { people: false, period: null }, reader), []);
        assert.deepEqual(narrowedTo({ kind: 'me' }, { people: false, period: null }, reader), []);
    });
});

describe('schedule helpers', () => {
    it('reads stored recipients safely', () => {
        assert.deepEqual(parseRecipients('{"users":["a",3],"roleIds":[1,"x"]}'), { users: ['a'], roleIds: [1] });
        assert.deepEqual(parseRecipients('not json'), { users: [], roleIds: [] });
    });

    it('links to the report or dashboard', () => {
        assert.equal(targetPath({ targetKind: 'dashboard', reportSource: null, targetId: 'd 1' }), '/dashboard?id=d%201');
        assert.equal(targetPath({ targetKind: 'report', reportSource: 'standard', targetId: 'open-leads' }), '/reports/standard/open-leads');
        assert.equal(targetPath({ targetKind: 'report', reportSource: 'saved', targetId: 'r1' }), '/reports/r1');
    });
});
