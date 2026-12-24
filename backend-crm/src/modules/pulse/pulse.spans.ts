import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import type { Place } from './pulse.places.js';

/**
 * How beats become stretches of time (Pulse, CRM-686). The open web app sends a beat each minute and whenever the page,
 * the record or being active changes; each one makes the person's last stretch longer or starts a new one, so a day is a
 * few hundred rows at most and nothing has to be worked out from raw events. Pure; unit tested in pulse.spans.test.ts.
 */

export type SpanState = 'active' | 'idle';

export interface Span extends Place {
    startedAt: Date;
    endedAt: Date;
    state: SpanState;
}

export interface Beat extends Place {
    at: Date;
    /** Since the last click, typing or scrolling in any of the person's tabs. */
    idleSeconds: number;
}

/**
 * Longer than this without a beat, the CRM was closed (or the computer slept) and the time in between is nobody's. A
 * browser slows a hidden tab's timers to one a minute, so a beat may come up to two minutes after the last.
 */
export const GAP_MS = 3 * 60_000;

/** What one beat does to the person's last stretch of the day: how it ends now, and the new one it starts. */
export interface BeatResult {
    /** The last stretch as it is after the beat; null when the beat leaves it alone. */
    last: Pick<Span, 'endedAt' | 'state'> | null;
    next: Span | null;
}

const samePlace = (a: Place, b: Place) => a.page === b.page && a.module === b.module && a.recordId === b.recordId;

export function applyBeat(last: Span | null, beat: Beat, idleAfterMinutes: number): BeatResult {
    const { at, idleSeconds, page, module, recordId } = beat;
    const place: Place = { page, module, recordId };
    const idle = idleSeconds >= idleAfterMinutes * 60;
    const starts = (startedAt: Date): Span => ({ ...place, startedAt, endedAt: at, state: idle ? 'idle' : 'active' });

    if (!last || at.getTime() - last.endedAt.getTime() > GAP_MS) return { last: null, next: starts(at) };
    const here = samePlace(last, place);
    if (last.state === (idle ? 'idle' : 'active')) return here ? { last: { endedAt: at, state: last.state }, next: null } : { last: { endedAt: at, state: last.state }, next: starts(at) };
    // Back from being idle: the beat comes with the first click.
    if (!idle) return { last: { endedAt: at, state: 'idle' }, next: starts(at) };
    // Idle since the last click, which was a few minutes ago: that much of the stretch wasn't used after all.
    const since = new Date(at.getTime() - idleSeconds * 1000);
    if (since > last.startedAt) return { last: { endedAt: since, state: 'active' }, next: starts(since) };
    return here ? { last: { endedAt: at, state: 'idle' }, next: null } : { last: { endedAt: at, state: 'idle' }, next: starts(at) };
}

export const secondsOf = (span: Pick<Span, 'startedAt' | 'endedAt'>): number => Math.max(0, Math.round((span.endedAt.getTime() - span.startedAt.getTime()) / 1000));

/** A day's totals. `hours` and `modules` count active seconds only. */
export interface DayTotals {
    activeSeconds: number;
    idleSeconds: number;
    recordsOpened: number;
    firstAt: Date;
    lastAt: Date;
    hours: Record<string, number>;
    modules: Record<string, number>;
}

const HOUR_MS = 3_600_000;

/** Adds the seconds of a stretch to the clock hours it touches, on the business clock. */
export function addToHours(hours: Record<string, number>, span: Pick<Span, 'startedAt' | 'endedAt'>, timeZone: string): void {
    let from = span.startedAt.getTime();
    const end = span.endedAt.getTime();
    while (from < end) {
        const wall = instantToZonedWallClock(new Date(from), timeZone);
        const intoHour = Number(wall.slice(14, 16)) * 60_000 + (from % 60_000);
        const to = Math.min(end, from - intoHour + HOUR_MS);
        const hour = String(Number(wall.slice(11, 13)));
        hours[hour] = (hours[hour] ?? 0) + Math.round((to - from) / 1000);
        from = to;
    }
}

/** The totals of one person's day; null when nothing was recorded. */
export function totalsOf(spans: readonly Span[], timeZone: string): DayTotals | null {
    if (spans.length === 0) return null;
    const totals: DayTotals = { activeSeconds: 0, idleSeconds: 0, recordsOpened: 0, firstAt: spans[0].startedAt, lastAt: spans[0].endedAt, hours: {}, modules: {} };
    const opened = new Set<string>();
    for (const span of spans) {
        const seconds = secondsOf(span);
        if (span.startedAt < totals.firstAt) totals.firstAt = span.startedAt;
        if (span.endedAt > totals.lastAt) totals.lastAt = span.endedAt;
        if (span.recordId) opened.add(`${span.module}:${span.recordId}`);
        if (span.state === 'idle') {
            totals.idleSeconds += seconds;
            continue;
        }
        totals.activeSeconds += seconds;
        totals.modules[span.module] = (totals.modules[span.module] ?? 0) + seconds;
        addToHours(totals.hours, span, timeZone);
    }
    totals.recordsOpened = opened.size;
    return totals;
}
