import type { LocationSignal } from './location.types.js';

/** When somebody's place is recorded, and what is believed about their browser (CRM-728). Pure; unit tested in location.rules.test.ts. */

/** The CRM is open while its browser was heard this recently: a tab behind others speaks once a minute, or two. */
export const OPEN_MS = 3 * 60_000;
/** A ping waits this long for the person to come back to the CRM. */
export const PING_WAITS_MS = 30 * 60_000;
/** Timers are never exact: an update this much early still counts as due. */
const EARLY_MS = 10_000;

/** A ping nobody's browser has answered yet. */
export const isPending = (pingedAt: Date | null, lastAt: Date | null, now: Date): boolean =>
    pingedAt !== null && now.getTime() - pingedAt.getTime() <= PING_WAITS_MS && (lastAt === null || lastAt < pingedAt);

export interface WantedFacts {
    signal: LocationSignal;
    inFront: boolean;
    /** They went on from the message about it. */
    noticed: boolean;
    /** Business hours. */
    openNow: boolean;
    lastAt: Date | null;
    pingedAt: Date | null;
    everyMinutes: number;
    now: Date;
}

/** Whether the browser should send its place now: pinged, or the last one is old enough. A device that had none to give tries again. */
export function isWanted({ signal, inFront, noticed, openNow, lastAt, pingedAt, everyMinutes, now }: WantedFacts): boolean {
    if (!openNow || !noticed || !inFront || (signal !== 'granted' && signal !== 'unavailable')) return false;
    return isPending(pingedAt, lastAt, now) || lastAt === null || now.getTime() - lastAt.getTime() >= everyMinutes * 60_000 - EARLY_MS;
}

export interface Heard {
    signal: LocationSignal | null;
    seenAt: Date | null;
    inFront: boolean;
}

/**
 * Whether what one browser says replaces what is stored. Somebody with a phone and a computer has two: the one that gives
 * its location counts as long as it is open, so a refusal on the other doesn't hide it.
 */
export function replaces(stored: Heard | null, { signal, inFront }: Pick<Heard, 'inFront'> & { signal: LocationSignal }, now: Date): boolean {
    if (!stored?.seenAt) return true;
    const age = now.getTime() - stored.seenAt.getTime();
    if (stored.signal === 'granted' && signal !== 'granted' && age <= OPEN_MS) return false;
    // Browsers in front ask every few seconds: nothing new is written down each minute at most.
    return stored.signal !== signal || stored.inFront !== inFront || age >= 45_000;
}
