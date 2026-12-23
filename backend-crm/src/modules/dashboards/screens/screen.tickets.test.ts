import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NO_STAMPS } from '../../sla/sla.core.js';
import { standingOf, type TicketTimer } from './screen.tickets.js';

/** How an open ticket stands, the same on every screen. */

/** A wall clock in India as an instant. */
const ist = (wall: string) => new Date(`${wall}:00+05:30`);
/** A Tuesday. */
const NOW = ist('2026-12-22T12:00');

/** Answered in time, and to be resolved on Monday. */
const timer = (extra: Partial<TicketTimer> = {}): TicketTimer => ({
    ...NO_STAMPS,
    startedAt: ist('2026-12-21T10:00'),
    pausedAt: null,
    pausedMinutes: 0,
    responseDueAt: ist('2026-12-21T12:00'),
    responseWarnAt: ist('2026-12-21T11:30'),
    respondedAt: ist('2026-12-21T10:45'),
    resolveDueAt: ist('2026-12-28T10:00'),
    resolveWarnAt: ist('2026-12-26T10:00'),
    resolvedAt: null,
    ...extra,
});

describe('how an open ticket stands', () => {
    const stands = (dueDate: string, sla: TicketTimer | null = null) => {
        // `Ticket.dueDate` stores a wall clock as if it were UTC.
        const { state, tone, at } = standingOf({ dueDate: new Date(`${dueDate}:00Z`), sla }, NOW, 'Asia/Kolkata');
        return [state, tone, at];
    };
    const goesBy = (wall: string) => ist(wall).toISOString();

    it('goes by the Due Date, in the business time zone, while no SLA covers it', () => {
        assert.deepEqual(stands('2026-12-22T11:59'), ['late', 'bad', goesBy('2026-12-22T11:59')]);
        assert.deepEqual(stands('2026-12-22T12:01'), ['due', 'warn', goesBy('2026-12-22T12:01')]);
        assert.deepEqual(stands('2026-12-23T12:00'), ['due', 'warn', goesBy('2026-12-23T12:00')]);
        assert.deepEqual(stands('2026-12-23T12:01'), ['due', 'plain', goesBy('2026-12-23T12:01')]);
    });

    it('goes by the SLA clock it waits on, whatever the Due Date says', () => {
        assert.deepEqual(stands('2026-12-20T10:00', timer()), ['due', 'plain', goesBy('2026-12-28T10:00')]);
        assert.deepEqual(stands('2026-12-30T10:00', timer({ resolveDueAt: ist('2026-12-22T11:00') })), ['late', 'bad', goesBy('2026-12-22T11:00')]);
        const unanswered = timer({ respondedAt: null, responseDueAt: ist('2026-12-22T15:00'), responseWarnAt: ist('2026-12-22T14:00') });
        assert.deepEqual(stands('2026-12-30T10:00', unanswered), ['due', 'warn', goesBy('2026-12-22T15:00')]);
    });

    it('is due soon from the warning point on, however far the deadline is', () => {
        assert.deepEqual(stands('2026-12-30T10:00', timer({ resolveWarnAt: ist('2026-12-22T11:00') })), ['due', 'warn', goesBy('2026-12-28T10:00')]);
    });

    it('is not kept late by a first answer that came late', () => {
        const answeredLate = timer({ respondedAt: ist('2026-12-21T12:30'), responseBreachedAt: ist('2026-12-21T12:15') });
        assert.deepEqual(stands('2026-12-30T10:00', answeredLate), ['due', 'plain', goesBy('2026-12-28T10:00')]);
    });

    it('is paused with its clock, never due soon, but late once the Due Date is past', () => {
        const held = timer({ pausedAt: ist('2026-12-22T09:00'), resolveDueAt: ist('2026-12-22T14:00'), resolveWarnAt: ist('2026-12-22T08:00') });
        assert.deepEqual(stands('2026-12-22T18:00', held), ['paused', 'plain', goesBy('2026-12-22T18:00')]);
        assert.deepEqual(stands('2026-12-22T10:00', held), ['late', 'bad', goesBy('2026-12-22T10:00')]);
    });

    it('stays late while paused when its time had run out before', () => {
        const ranOut = timer({ pausedAt: ist('2026-12-22T09:00'), resolveDueAt: ist('2026-12-22T08:30') });
        assert.deepEqual(stands('2026-12-30T10:00', ranOut), ['late', 'bad', goesBy('2026-12-22T08:30')]);
    });
});
