import { addBusinessMinutes, businessMinutesBetween, type BusinessCalendar } from '../business-hours/businessTime.js';
import { SLA_UNANSWERED_STATUS, SLA_WARN_SHARE, type SlaClockKey } from './sla.constants.js';

/**
 * The SLA timer's arithmetic (AUT-04). Pure: the engine hands over the business calendar, the ticket's status and the
 * stored timer, and stores what comes back.
 *
 * A timer starts once, counts business minutes, and stands still while the ticket is in a pausing status or closed.
 * Two clocks run on it: the first response (met when the status first leaves New) and the resolution (met when the
 * ticket is resolved or closed; a reopened ticket's clock goes on, without the time it was closed).
 */

export interface SlaTargets {
    /** Business minutes; null: no target. */
    firstResponseMinutes: number | null;
    resolutionMinutes: number | null;
    pauseStatuses: readonly string[];
}

/** The part of a ticket's timer the status and the targets decide. */
export interface SlaTimer {
    startedAt: Date;
    pausedAt: Date | null;
    pausedMinutes: number;
    responseDueAt: Date | null;
    responseWarnAt: Date | null;
    respondedAt: Date | null;
    resolveDueAt: Date | null;
    resolveWarnAt: Date | null;
    resolvedAt: Date | null;
}

/** What the sweep has stamped on a timer. */
export interface SlaStamps {
    responseWarnedAt: Date | null;
    responseBreachedAt: Date | null;
    resolveWarnedAt: Date | null;
    resolveBreachedAt: Date | null;
}

export const NO_STAMPS: SlaStamps = { responseWarnedAt: null, responseBreachedAt: null, resolveWarnedAt: null, resolveBreachedAt: null };

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const among = (list: readonly string[], value: string) => list.some((item) => same(item, value));

/** The 75% point of a target, in whole minutes. */
export const warnMinutes = (target: number): number => Math.floor(target * SLA_WARN_SHARE);

/**
 * The timer after the ticket was saved with `status` at `now`. `previous` null starts it. A clock that was met keeps
 * its due time; a running one is worked out again from the targets and the paused time.
 */
export function advanceTimer(
    calendar: BusinessCalendar,
    previous: SlaTimer | null,
    targets: SlaTargets,
    status: string,
    closed: boolean,
    now: Date,
): SlaTimer {
    const timer: SlaTimer = previous
        ? { ...previous }
        : { startedAt: now, pausedAt: null, pausedMinutes: 0, responseDueAt: null, responseWarnAt: null, respondedAt: null, resolveDueAt: null, resolveWarnAt: null, resolvedAt: null };

    // Reopened: the time it was closed doesn't count.
    if (!closed && timer.resolvedAt) {
        timer.pausedMinutes += businessMinutesBetween(calendar, timer.resolvedAt, now);
        timer.resolvedAt = null;
    }
    const pausing = !closed && among(targets.pauseStatuses, status);
    if (pausing && !timer.pausedAt) timer.pausedAt = now;
    if (!pausing && timer.pausedAt) {
        timer.pausedMinutes += businessMinutesBetween(calendar, timer.pausedAt, now);
        timer.pausedAt = null;
    }
    if (!timer.respondedAt && (closed || !same(status, SLA_UNANSWERED_STATUS))) timer.respondedAt = now;
    if (closed && !timer.resolvedAt) timer.resolvedAt = now;

    const at = (minutes: number | null) => (minutes === null ? null : addBusinessMinutes(calendar, timer.startedAt, minutes + timer.pausedMinutes));
    if (!timer.respondedAt) {
        timer.responseDueAt = at(targets.firstResponseMinutes);
        timer.responseWarnAt = targets.firstResponseMinutes === null ? null : at(warnMinutes(targets.firstResponseMinutes));
    }
    if (!timer.resolvedAt) {
        timer.resolveDueAt = at(targets.resolutionMinutes);
        timer.resolveWarnAt = targets.resolutionMinutes === null ? null : at(warnMinutes(targets.resolutionMinutes));
    }
    return timer;
}

interface ClockView {
    dueAt: Date | null;
    warnAt: Date | null;
    doneAt: Date | null;
    warnedAt: Date | null;
    breachedAt: Date | null;
}

export function clockOf(timer: SlaTimer, stamps: SlaStamps, clock: SlaClockKey): ClockView {
    return clock === 'response'
        ? { dueAt: timer.responseDueAt, warnAt: timer.responseWarnAt, doneAt: timer.respondedAt, warnedAt: stamps.responseWarnedAt, breachedAt: stamps.responseBreachedAt }
        : { dueAt: timer.resolveDueAt, warnAt: timer.resolveWarnAt, doneAt: timer.resolvedAt, warnedAt: stamps.resolveWarnedAt, breachedAt: stamps.resolveBreachedAt };
}

/**
 * The stamps after a save: a clock met late is breached there and then; a running clock whose due time moved back into
 * the future (a pause ended, the ticket was reopened, the target grew) may warn and breach again.
 */
export function stampsAfterSave(timer: SlaTimer, stamps: SlaStamps, now: Date): SlaStamps {
    const next = { ...stamps };
    const settle = (clock: SlaClockKey, warned: keyof SlaStamps, breached: keyof SlaStamps) => {
        const view = clockOf(timer, stamps, clock);
        if (!view.dueAt) {
            next[warned] = null;
            next[breached] = null;
        } else if (view.doneAt) {
            if (view.doneAt > view.dueAt && !view.breachedAt) next[breached] = view.doneAt;
        } else if (view.dueAt > now && !timer.pausedAt) {
            next[breached] = null;
            if (view.warnAt && view.warnAt > now) next[warned] = null;
        }
    };
    settle('response', 'responseWarnedAt', 'responseBreachedAt');
    settle('resolve', 'resolveWarnedAt', 'resolveBreachedAt');
    return next;
}

export type SlaEventKind = 'warning' | 'breach';
export interface SlaEvent {
    clock: SlaClockKey;
    kind: SlaEventKind;
}

/** What the sweep must do for a timer at `now`: breaches first; a clock that breaches no longer warns. */
export function dueEvents(timer: SlaTimer, stamps: SlaStamps, now: Date): SlaEvent[] {
    if (timer.pausedAt) return [];
    const events: SlaEvent[] = [];
    for (const clock of ['response', 'resolve'] as const) {
        const view = clockOf(timer, stamps, clock);
        if (!view.dueAt || view.doneAt || view.breachedAt) continue;
        if (view.dueAt <= now) events.push({ clock, kind: 'breach' });
        else if (view.warnAt && view.warnAt <= now && !view.warnedAt) events.push({ clock, kind: 'warning' });
    }
    return events;
}

/** The next moment the sweep has something to do for a timer; null: nothing (met, breached, no target) or paused. */
export function nextCheckAt(timer: SlaTimer, stamps: SlaStamps): Date | null {
    if (timer.pausedAt) return null;
    const moments: Date[] = [];
    for (const clock of ['response', 'resolve'] as const) {
        const view = clockOf(timer, stamps, clock);
        if (!view.dueAt || view.doneAt || view.breachedAt) continue;
        moments.push(view.warnAt && !view.warnedAt && view.warnAt < view.dueAt ? view.warnAt : view.dueAt);
    }
    return moments.length ? new Date(Math.min(...moments.map((m) => m.getTime()))) : null;
}

export const SLA_STATES = ['none', 'running', 'warning', 'paused', 'met', 'breached'] as const;
export type SlaState = (typeof SLA_STATES)[number];

/** Where a clock stands at `now`. */
export function clockState(timer: SlaTimer, stamps: SlaStamps, clock: SlaClockKey, now: Date): SlaState {
    const view = clockOf(timer, stamps, clock);
    if (!view.dueAt) return 'none';
    if (view.breachedAt) return 'breached';
    if (view.doneAt) return view.doneAt > view.dueAt ? 'breached' : 'met';
    if (timer.pausedAt) return timer.pausedAt > view.dueAt ? 'breached' : 'paused';
    if (view.dueAt <= now) return 'breached';
    return view.warnAt && view.warnAt <= now ? 'warning' : 'running';
}
