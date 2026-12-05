import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { businessHoursSettingsSchema, defaultBusinessHours, type BusinessHoursSettings } from './businessHours.setting.js';
import {
    addBusinessDays,
    addBusinessMinutes,
    businessDaysBetween,
    businessMinutesBetween,
    closesAt,
    isBusinessDay,
    isOpenAt,
    nextOpening,
    openIntervalsOn,
    weekdayOf,
    wallClockOf,
    type BusinessCalendar,
} from './businessTime.js';

const TZ = 'Asia/Kolkata';
/** 2026-12-07 is a Monday. IST = UTC+05:30. */
const ist = (wall: string) => new Date(`${wall}:00+05:30`);
const cal = (hours: BusinessHoursSettings = defaultBusinessHours(), holidays: string[] = []): BusinessCalendar => ({ hours, timeZone: TZ, holidays: new Set(holidays) });
const wall = (c: BusinessCalendar, d: Date | null) => (d ? wallClockOf(c, d) : null);

describe('business hours setting', () => {
    it('accepts the default: Monday to Saturday 09:00–19:00, holidays closed', () => {
        const d = defaultBusinessHours();
        assert.ok(businessHoursSettingsSchema.safeParse(d).success);
        assert.deepEqual(d.week['7'], []);
        assert.deepEqual(d.week['1'], [{ start: '09:00', end: '19:00' }]);
        assert.equal(d.holidaysClosed, true);
    });

    it('rejects a closing time before the opening, overlaps, bad times and too many windows', () => {
        const bad = (day: { start: string; end: string }[]) => businessHoursSettingsSchema.safeParse({ ...defaultBusinessHours(), week: { ...defaultBusinessHours().week, '1': day } }).success;
        assert.equal(bad([{ start: '10:00', end: '09:00' }]), false);
        assert.equal(bad([{ start: '09:00', end: '13:00' }, { start: '12:00', end: '18:00' }]), false);
        assert.equal(bad([{ start: '9:00', end: '18:00' }]), false);
        assert.equal(bad([{ start: '24:00', end: '24:00' }]), false);
        assert.equal(bad([{ start: '01:00', end: '02:00' }, { start: '03:00', end: '04:00' }, { start: '05:00', end: '06:00' }, { start: '07:00', end: '08:00' }]), false);
        assert.equal(bad([{ start: '09:00', end: '13:00' }, { start: '14:00', end: '24:00' }]), true);
    });
});

describe('business time', () => {
    it('reads ISO weekdays', () => {
        assert.equal(weekdayOf('2026-12-07'), '1');
        assert.equal(weekdayOf('2026-12-13'), '7');
    });

    it('open now and business days', () => {
        const c = cal(defaultBusinessHours(), ['2026-12-08']);
        assert.equal(isOpenAt(c, ist('2026-12-07T09:00')), true);
        assert.equal(isOpenAt(c, ist('2026-12-07T19:00')), false);
        assert.equal(isOpenAt(c, ist('2026-12-07T08:59')), false);
        assert.equal(isOpenAt(c, ist('2026-12-08T10:00')), false, 'holiday');
        assert.equal(isBusinessDay(c, '2026-12-13'), false, 'Sunday');
        assert.equal(isBusinessDay(c, '2026-12-12'), true, 'Saturday');
    });

    it('holidays stay open when holidaysClosed is off', () => {
        const c = cal({ ...defaultBusinessHours(), holidaysClosed: false }, ['2026-12-08']);
        assert.equal(isOpenAt(c, ist('2026-12-08T10:00')), true);
    });

    it('next opening skips the night, Sunday and holidays', () => {
        const c = cal(defaultBusinessHours(), ['2026-12-14']);
        assert.equal(wall(c, nextOpening(c, ist('2026-12-07T10:00'))), '2026-12-07T10:00', 'open: now');
        assert.equal(wall(c, nextOpening(c, ist('2026-12-07T20:00'))), '2026-12-08T09:00');
        assert.equal(wall(c, nextOpening(c, ist('2026-12-12T19:30'))), '2026-12-15T09:00', 'Saturday evening → Tuesday (Sunday closed, Monday holiday)');
    });

    it('closes at, with a lunch break and back-to-back windows', () => {
        const hours = defaultBusinessHours();
        hours.week['1'] = [{ start: '09:00', end: '13:00' }, { start: '14:00', end: '18:00' }];
        hours.week['2'] = [{ start: '09:00', end: '13:00' }, { start: '13:00', end: '18:00' }];
        const c = cal(hours);
        assert.equal(wall(c, closesAt(c, ist('2026-12-07T10:00'))), '2026-12-07T13:00');
        assert.equal(closesAt(c, ist('2026-12-07T13:30')), null);
        assert.equal(wall(c, closesAt(c, ist('2026-12-08T10:00'))), '2026-12-08T18:00');
        assert.equal(openIntervalsOn(c, '2026-12-07').length, 2);
    });

    it('adds business minutes across the evening and the weekend', () => {
        const c = cal();
        assert.equal(wall(c, addBusinessMinutes(c, ist('2026-12-07T18:00'), 120)), '2026-12-08T10:00');
        assert.equal(wall(c, addBusinessMinutes(c, ist('2026-12-12T18:30'), 60)), '2026-12-14T09:30', 'Saturday → Monday');
        assert.equal(wall(c, addBusinessMinutes(c, ist('2026-12-07T07:00'), 0)), '2026-12-07T09:00');
        assert.equal(wall(c, addBusinessMinutes(c, ist('2026-12-07T09:00'), 600)), '2026-12-07T19:00', 'exactly the day');
    });

    it('counts business minutes between two instants', () => {
        const c = cal();
        assert.equal(businessMinutesBetween(c, ist('2026-12-07T18:00'), ist('2026-12-08T10:00')), 120);
        assert.equal(businessMinutesBetween(c, ist('2026-12-08T10:00'), ist('2026-12-07T18:00')), 0);
    });

    it('adds and counts business days', () => {
        const c = cal(defaultBusinessHours(), ['2026-12-14']);
        assert.equal(addBusinessDays(c, '2026-12-11', 2), '2026-12-15', 'Fri + 2 → Sat, (Sun, Mon holiday) Tue');
        assert.equal(addBusinessDays(c, '2026-12-13', 0), '2026-12-15');
        assert.equal(addBusinessDays(c, '2026-12-07', 0), '2026-12-07');
        assert.equal(businessDaysBetween(c, '2026-12-11', '2026-12-15'), 2);
    });

    it('a week with no open hours never opens', () => {
        const hours = defaultBusinessHours();
        for (const d of Object.keys(hours.week) as (keyof typeof hours.week)[]) hours.week[d] = [];
        const c = cal(hours);
        assert.equal(nextOpening(c, ist('2026-12-07T10:00')), null);
        assert.equal(addBusinessMinutes(c, ist('2026-12-07T10:00'), 60), null);
        assert.equal(addBusinessDays(c, '2026-12-07', 1), null);
    });

    it('a window to midnight ends at the next day', () => {
        const hours = defaultBusinessHours();
        hours.week['1'] = [{ start: '20:00', end: '24:00' }];
        const c = cal(hours);
        assert.equal(isOpenAt(c, ist('2026-12-07T23:59')), true);
        assert.equal(wall(c, closesAt(c, ist('2026-12-07T22:00'))), '2026-12-08T00:00');
    });
});
