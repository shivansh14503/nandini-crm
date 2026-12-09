import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import {
    clockMinutes,
    defaultJobSchedules,
    insideWindow,
    jobSchedules,
    jobSchedulesSchema,
    minutesClock,
    morningCron,
    morningFromCron,
    nightlyClock,
    nightlyCron,
    parseHours,
    setJobSchedulesSnapshot,
    windowCron,
    type JobSchedules,
} from './jobSchedules.setting.js';
import { isInsideSyncHours, pollMinutes, syncHours } from '../calendar-sync/syncHours.js';
import { shouldCatchUpMorningSummary } from '../notifications/morningSummary.schedule.js';

const value = (over: Partial<JobSchedules> = {}): JobSchedules => ({ ...defaultJobSchedules(), ...over });

describe('job schedules (SYS-01)', () => {
    afterEach(() => setJobSchedulesSnapshot(defaultJobSchedules()));

    it('defaults: morning summary from the env cron (09:00 Mon–Sat), reminders 07:00–22:00 every 15, nights at 00:05, calendar 07:00–22:00 every 5', () => {
        const d = defaultJobSchedules();
        assert.deepEqual(d.morningSummary, { enabled: true, time: '09:00', days: [1, 2, 3, 4, 5, 6] });
        assert.deepEqual(d.reminderSweep, { start: '07:00', end: '22:00', everyMinutes: 15 });
        assert.deepEqual(d.nightly, { time: '00:05' });
        assert.deepEqual(d.calendarSync, { start: '07:00', end: '22:00', pollMinutes: 5 });
        assert.ok(jobSchedulesSchema.safeParse(d).success);
    });

    it('reads a time and weekdays from a cron pattern, or nothing it cannot keep', () => {
        assert.deepEqual(morningFromCron('0 9 * * 1-6'), { time: '09:00', days: [1, 2, 3, 4, 5, 6] });
        assert.deepEqual(morningFromCron('30 8 * * *'), { time: '08:30', days: [0, 1, 2, 3, 4, 5, 6] });
        assert.deepEqual(morningFromCron('0 0 9 * * 7,1'), { time: '09:00', days: [0, 1] }, 'seconds field, 7 = Sunday');
        for (const bad of ['*/5 9 * * *', '0 9,10 * * *', '0 9 1 * *', 'nonsense']) assert.equal(morningFromCron(bad), null, bad);
    });

    it('parses HH:MM-HH:MM hours; refuses overnight, empty or unreadable ones', () => {
        assert.deepEqual(parseHours('07:00-22:00'), { start: '07:00', end: '22:00' });
        assert.deepEqual(parseHours(' 07:30-21:45 '), { start: '07:30', end: '21:45' });
        assert.deepEqual(parseHours('00:00-24:00'), { start: '00:00', end: '24:00' });
        for (const bad of ['22:00-07:00', '07:00-07:00', '7-22', '', '07:00-24:30', '24:00-24:00']) assert.equal(parseHours(bad), null, bad);
    });

    it('validates a save: windows end after they start, steps from the lists, nights before 05:00, at least one day', () => {
        const ok = (v: unknown) => jobSchedulesSchema.safeParse(v).success;
        assert.equal(ok(value({ reminderSweep: { start: '08:00', end: '24:00', everyMinutes: 30 } })), true);
        assert.equal(ok(value({ reminderSweep: { start: '22:00', end: '07:00', everyMinutes: 15 } })), false);
        assert.equal(ok(value({ reminderSweep: { start: '07:00', end: '22:00', everyMinutes: 7 } })), false);
        assert.equal(ok(value({ calendarSync: { start: '07:00', end: '22:00', pollMinutes: 45 } })), false);
        assert.equal(ok(value({ nightly: { time: '05:00' } })), true);
        assert.equal(ok(value({ nightly: { time: '05:01' } })), false);
        assert.equal(ok(value({ morningSummary: { enabled: true, time: '09:00', days: [] } })), false);
        assert.equal(ok(value({ morningSummary: { enabled: true, time: '9:00', days: [1] } })), false);
        const parsed = jobSchedulesSchema.parse(value({ morningSummary: { enabled: true, time: '09:00', days: [5, 1, 1] } }));
        assert.deepEqual(parsed.morningSummary.days, [1, 5], 'sorted, no repeats');
    });

    it('builds the cron patterns', () => {
        assert.equal(windowCron('07:00', '22:00', 15), '*/15 7-21 * * *');
        assert.equal(windowCron('07:30', '18:00', 60), '30 7-17 * * *', 'hourly at the start minute');
        assert.equal(morningCron({ enabled: true, time: '08:45', days: [1, 2, 3, 4, 5] }), '45 8 * * 1,2,3,4,5');
        assert.equal(morningCron({ enabled: true, time: '09:00', days: [0, 1, 2, 3, 4, 5, 6] }), '0 9 * * *');
        const night = { time: '00:05' };
        assert.deepEqual(
            (['leadRating', 'auditDigest', 'reminders', 'calendar'] as const).map((job) => nightlyCron(night, job)),
            ['5 0 * * *', '15 0 * * *', '20 0 * * *', '25 0 * * *'],
            'the times the jobs always had',
        );
        assert.equal(nightlyClock({ time: '04:50' }, 'calendar'), '05:10');
    });

    it('the morning catch-up follows the saved time and days', () => {
        const pattern = morningCron({ enabled: true, time: '08:00', days: [1] });
        // Monday 2026-12-07 08:30 IST = 03:00Z.
        assert.equal(shouldCatchUpMorningSummary(new Date('2026-12-07T03:00:00Z'), pattern, 'Asia/Kolkata', null), true);
        assert.equal(shouldCatchUpMorningSummary(new Date('2026-12-08T03:00:00Z'), pattern, 'Asia/Kolkata', null), false, 'Tuesday is not picked');
    });

    it('clock helpers', () => {
        assert.equal(clockMinutes('07:30'), 450);
        assert.equal(clockMinutes('24:00'), 1440);
        assert.equal(clockMinutes('7:30'), null);
        assert.equal(minutesClock(1450), '00:10');
        assert.equal(insideWindow(450, '07:30', '08:00'), true);
        assert.equal(insideWindow(480, '07:30', '08:00'), false);
    });

    it('calendar sync hours read the snapshot', () => {
        setJobSchedulesSnapshot(value({ calendarSync: { start: '09:30', end: '18:00', pollMinutes: 10 } }));
        assert.deepEqual(syncHours(), { startMinute: 570, endMinute: 1080 });
        assert.equal(pollMinutes(), 10);
        // 09:29 IST = 03:59Z; 09:30 IST = 04:00Z.
        assert.equal(isInsideSyncHours(new Date('2026-12-07T03:59:00Z'), undefined, 'Asia/Kolkata'), false);
        assert.equal(isInsideSyncHours(new Date('2026-12-07T04:00:00Z'), undefined, 'Asia/Kolkata'), true);
        assert.equal(jobSchedules().calendarSync.pollMinutes, 10);
    });
});
