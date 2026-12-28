import type { PulseHours, PulseMoment, PulseOpen, PulseStretch } from '@/types/pulseScreens.types';

/**
 * A person's day as a line of time: the stretches they were in the CRM, the gaps between them, and what was going on at one
 * moment of it. Pure; unit tested in backend validators/pulseDayLine.test.ts.
 */

/** When nobody was in the CRM. Before they came there is no `after`, once they left no `before`. */
export interface DayGap {
    from: string;
    to: string;
    /** The end of the stretch before it. */
    after: string | null;
    /** The start of the one after it. */
    before: string | null;
}

/** Active and idle, in order: a call or a meeting says nothing about the CRM being open. */
const inCrm = (day: readonly PulseStretch[]) => day.filter((one) => one.kind !== 'busy').sort((a, b) => a.from.localeCompare(b.from));

/** The gaps of a day along `hours`, up to `until` for a day that still runs. */
export function gapsOf(day: readonly PulseStretch[], hours: PulseHours, until: string | null): DayGap[] {
    const end = until !== null && until < hours.to ? until : hours.to;
    const gaps: DayGap[] = [];
    let after: string | null = null;
    for (const { from, to } of inCrm(day)) {
        const start = after ?? hours.from;
        if (from > start) gaps.push({ from: start, to: from, after, before: from });
        if (after === null || to > after) after = to;
    }
    if (end > (after ?? hours.from)) gaps.push({ from: after ?? hours.from, to: end, after, before: null });
    return gaps;
}

/** Seconds of a day spent idle. */
export const idleSecondsOf = (day: readonly PulseStretch[]): number => day.reduce((sum, { kind, from, to }) => (kind === 'idle' ? sum + (Date.parse(to) - Date.parse(from)) / 1000 : sum), 0);

/** When somebody was in the CRM first and last on a day; null when they weren't. */
export function seenOf(day: readonly PulseStretch[]): { first: string; last: string } | null {
    const stretches = inCrm(day);
    return stretches.length ? { first: stretches[0].from, last: stretches.reduce((last, { to }) => (to > last ? to : last), '') } : null;
}

/** They were in the CRM in somebody else's account: nothing else is recorded of that time. */
export interface DayAs {
    from: string;
    to: string;
    /** Whose account it was. */
    name: string;
}

export interface DayLine {
    stretches: readonly PulseStretch[];
    /** What was open when. */
    open: readonly PulseOpen[];
    moments: readonly PulseMoment[];
    signedInAs: readonly DayAs[];
    hours: PulseHours;
    /** The moment it is now; null for a day that is over. */
    now: string | null;
}

/** What was going on at one moment. */
export interface DayPoint {
    at: string;
    /** `out` = not in the CRM, `ahead` = still to come. */
    state: 'active' | 'idle' | 'out' | 'ahead';
    /** How long that went on. */
    from: string;
    to: string;
    /** For `out`: the ends that aren't the day's own. */
    gap: DayGap | null;
    open: PulseOpen | null;
    signedInAs: DayAs | null;
    /** The call, meeting or visit then. */
    busy: PulseMoment | null;
    /** What they did there: changes, emails, signing in. */
    did: PulseMoment[];
}

const BUSY: readonly PulseMoment['kind'][] = ['call', 'meeting', 'visit'];
const DID: readonly PulseMoment['kind'][] = ['change', 'email', 'signin'];

/**
 * What was going on at `at` (ms). Something that happened within `reach` (ms) of it is what is meant: a change is a hair
 * wide on a graph, and so are the edges of a short stretch.
 */
export function pointAt({ stretches, open, moments, signedInAs, hours, now }: DayLine, at: number, reach: number): DayPoint {
    const off = (iso: string) => Math.abs(Date.parse(iso) - at);
    const nearest = (all: readonly string[]) => all.filter((iso) => off(iso) <= reach).sort((a, b) => off(a) - off(b))[0];
    const here = inCrm(stretches);
    const within = (iso: string) => here.some(({ from, to }) => from <= iso && iso <= to);
    const asked = new Date(Math.min(Math.max(at, Date.parse(hours.from)), Date.parse(hours.to))).toISOString();
    const happened = nearest([...moments.filter((one) => one.kind !== 'open').map((one) => one.at), ...signedInAs.map(({ from }) => from)]);
    const spot = happened ?? (within(asked) ? asked : (nearest(here.flatMap(({ from, to }) => [from, to])) ?? asked));

    const didNear = (one: PulseMoment) => DID.includes(one.kind) && Math.abs(Date.parse(one.at) - Date.parse(spot)) <= reach;
    const point = {
        at: spot,
        gap: null,
        // Of two that meet there the one that begins.
        open: open.findLast(({ from, to }) => from <= spot && spot <= to) ?? null,
        signedInAs: signedInAs.find(({ from, to }) => from <= spot && spot <= to) ?? null,
        busy: moments.find((one) => BUSY.includes(one.kind) && one.at <= spot && spot <= (one.to ?? one.at)) ?? null,
        did: moments.filter(didNear).sort((a, b) => a.at.localeCompare(b.at)),
    };
    if (now !== null && spot > now) return { ...point, state: 'ahead', from: now, to: hours.to };
    const stretch = here.findLast(({ from, to }) => from <= spot && spot <= to);
    if (stretch) return { ...point, state: stretch.kind === 'idle' ? 'idle' : 'active', from: stretch.from, to: stretch.to };
    const gap = gapsOf(stretches, hours, now).find(({ from, to }) => from <= spot && spot <= to) ?? null;
    return { ...point, state: 'out', from: gap?.from ?? hours.from, to: gap?.to ?? hours.to, gap };
}
