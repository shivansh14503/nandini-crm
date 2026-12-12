import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultBusinessHours } from '../business-hours/businessHours.setting.js';
import { wallClockOf, type BusinessCalendar } from '../business-hours/businessTime.js';
import { advanceTimer, clockState, dueEvents, nextCheckAt, NO_STAMPS, stampsAfterSave, warnMinutes, type SlaTargets } from './sla.core.js';

/** 2026-12-07 is a Monday. IST = UTC+05:30. Business hours: Monday to Saturday 09:00–19:00. */
const ist = (wall: string) => new Date(`${wall}:00+05:30`);
const calendar: BusinessCalendar = { hours: defaultBusinessHours(), timeZone: 'Asia/Kolkata', holidays: new Set() };
const wall = (d: Date | null) => (d ? wallClockOf(calendar, d) : null);
const targets: SlaTargets = { firstResponseMinutes: 60, resolutionMinutes: 480, pauseStatuses: ['Pending Customer'] };

describe('SLA timer', () => {
    it('starts at the save and sets both due times in business hours', () => {
        const timer = advanceTimer(calendar, null, targets, 'New', false, ist('2026-12-07T18:30'));
        assert.equal(wall(timer.responseDueAt), '2026-12-08T09:30');
        assert.equal(wall(timer.resolveDueAt), '2026-12-08T16:30');
        assert.equal(wall(timer.responseWarnAt), '2026-12-08T09:15');
        assert.equal(wall(timer.resolveWarnAt), '2026-12-08T14:30');
        assert.equal(timer.respondedAt, null);
        assert.equal(warnMinutes(60), 45);
    });

    it('counts leaving New as the first response and keeps its due time afterwards', () => {
        const started = advanceTimer(calendar, null, targets, 'New', false, ist('2026-12-07T10:00'));
        const answered = advanceTimer(calendar, started, targets, 'In Progress', false, ist('2026-12-07T10:20'));
        assert.equal(wall(answered.respondedAt), '2026-12-07T10:20');
        const later = advanceTimer(calendar, answered, { ...targets, firstResponseMinutes: 10 }, 'In Progress', false, ist('2026-12-07T11:00'));
        assert.equal(wall(later.responseDueAt), '2026-12-07T11:00');
        assert.equal(wall(later.respondedAt), '2026-12-07T10:20');
        assert.equal(clockState(later, NO_STAMPS, 'response', ist('2026-12-07T12:00')), 'met');
    });

    it('stands still in a pausing status and moves the due time by the paused business time', () => {
        const started = advanceTimer(calendar, null, targets, 'In Progress', false, ist('2026-12-07T10:00'));
        assert.equal(wall(started.resolveDueAt), '2026-12-07T18:00');
        const paused = advanceTimer(calendar, started, targets, 'Pending Customer', false, ist('2026-12-07T12:00'));
        assert.equal(wall(paused.pausedAt), '2026-12-07T12:00');
        assert.equal(clockState(paused, NO_STAMPS, 'resolve', ist('2026-12-09T12:00')), 'paused');
        assert.deepEqual(dueEvents(paused, NO_STAMPS, ist('2026-12-09T12:00')), []);
        assert.equal(nextCheckAt(paused, NO_STAMPS), null);
        // Resumed the next morning: 7 business hours on Monday afternoon and 1 on Tuesday morning stood still.
        const resumed = advanceTimer(calendar, paused, targets, 'In Progress', false, ist('2026-12-08T10:00'));
        assert.equal(resumed.pausedAt, null);
        assert.equal(resumed.pausedMinutes, 480);
        assert.equal(wall(resumed.resolveDueAt), '2026-12-08T16:00');
    });

    it('stops at Resolved and goes on without the closed time when reopened', () => {
        const started = advanceTimer(calendar, null, targets, 'New', false, ist('2026-12-07T10:00'));
        const resolved = advanceTimer(calendar, started, targets, 'Resolved', true, ist('2026-12-07T12:00'));
        assert.equal(wall(resolved.resolvedAt), '2026-12-07T12:00');
        assert.equal(wall(resolved.respondedAt), '2026-12-07T12:00');
        assert.equal(clockState(resolved, NO_STAMPS, 'resolve', ist('2026-12-10T12:00')), 'met');
        assert.equal(clockState(resolved, NO_STAMPS, 'response', ist('2026-12-10T12:00')), 'breached');
        const reopened = advanceTimer(calendar, resolved, targets, 'In Progress', false, ist('2026-12-07T15:00'));
        assert.equal(reopened.resolvedAt, null);
        assert.equal(reopened.pausedMinutes, 180);
        assert.equal(wall(reopened.resolveDueAt), '2026-12-08T11:00');
    });

    it('has no clock for a target left empty', () => {
        const timer = advanceTimer(calendar, null, { ...targets, firstResponseMinutes: null }, 'New', false, ist('2026-12-07T10:00'));
        assert.equal(timer.responseDueAt, null);
        assert.equal(clockState(timer, NO_STAMPS, 'response', ist('2026-12-07T12:00')), 'none');
    });
});

describe('SLA sweep moments', () => {
    const started = advanceTimer(calendar, null, targets, 'New', false, ist('2026-12-07T10:00'));

    it('warns at 75%, then breaches at the due time, each once', () => {
        assert.equal(wall(nextCheckAt(started, NO_STAMPS)), '2026-12-07T10:45');
        assert.deepEqual(dueEvents(started, NO_STAMPS, ist('2026-12-07T10:44')), []);
        assert.deepEqual(dueEvents(started, NO_STAMPS, ist('2026-12-07T10:50')), [{ clock: 'response', kind: 'warning' }]);
        const warned = { ...NO_STAMPS, responseWarnedAt: ist('2026-12-07T10:50') };
        assert.deepEqual(dueEvents(started, warned, ist('2026-12-07T10:55')), []);
        assert.equal(wall(nextCheckAt(started, warned)), '2026-12-07T11:00');
        assert.deepEqual(dueEvents(started, warned, ist('2026-12-07T11:05')), [{ clock: 'response', kind: 'breach' }]);
        const breached = { ...warned, responseBreachedAt: ist('2026-12-07T11:05') };
        assert.equal(wall(nextCheckAt(started, breached)), '2026-12-07T16:00');
        assert.equal(clockState(started, breached, 'response', ist('2026-12-07T11:10')), 'breached');
        assert.equal(clockState(started, breached, 'resolve', ist('2026-12-07T11:10')), 'running');
        assert.equal(clockState(started, breached, 'resolve', ist('2026-12-07T16:10')), 'warning');
    });

    it('breaches without a warning when the sweep comes late', () => {
        assert.deepEqual(dueEvents(started, NO_STAMPS, ist('2026-12-07T11:30')), [{ clock: 'response', kind: 'breach' }]);
    });

    it('marks a late first response as breached at the save, and a clock with time again may warn again', () => {
        const answered = advanceTimer(calendar, started, targets, 'In Progress', false, ist('2026-12-07T11:30'));
        const stamps = stampsAfterSave(answered, NO_STAMPS, ist('2026-12-07T11:30'));
        assert.equal(wall(stamps.responseBreachedAt), '2026-12-07T11:30');
        const resolved = advanceTimer(calendar, answered, targets, 'Resolved', true, ist('2026-12-07T17:00'));
        const warned = { ...stamps, resolveWarnedAt: ist('2026-12-07T16:00') };
        // Reopened with as little time left as before: still past 75%.
        const reopened = advanceTimer(calendar, resolved, targets, 'In Progress', false, ist('2026-12-08T10:00'));
        assert.deepEqual(stampsAfterSave(reopened, warned, ist('2026-12-08T10:00')).resolveWarnedAt, warned.resolveWarnedAt);
        // A longer target puts the 75% point back in the future.
        const longer = advanceTimer(calendar, resolved, { ...targets, resolutionMinutes: 960 }, 'In Progress', false, ist('2026-12-08T10:00'));
        const after = stampsAfterSave(longer, warned, ist('2026-12-08T10:00'));
        assert.equal(after.resolveWarnedAt, null);
        assert.equal(wall(after.responseBreachedAt), '2026-12-07T11:30');
        assert.equal(nextCheckAt(resolved, warned), null);
    });
});
