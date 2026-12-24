import { placeName } from '../places';
import type { PulseHours, PulseNow, PulseNowRow, PulseRecord } from '@/types/pulseScreens.types';
import { agoText, clockOf, momentText } from '../kit/time';
import { fmtShortDay } from '@/utils/formats';

/** What a row of Right now says about a person, the same in the table and in the list of a phone. */

export type NowFilter = 'attention' | PulseNowRow['state'];

export const FILTERS: readonly { key: NowFilter; label: string; short: string; tip: string }[] = [
    { key: 'attention', label: 'Needs attention', short: 'Attention', tip: 'Not signed in, idle for long, a lot late, or often not done on time' },
    { key: 'active', label: 'Active', short: 'Active', tip: 'Working in the CRM now' },
    { key: 'idle', label: 'Idle', short: 'Idle', tip: 'The CRM is open, without a click or typing' },
    { key: 'offline', label: 'Offline', short: 'Offline', tip: 'The CRM isn’t open' },
    { key: 'leave', label: 'On leave', short: 'Leave', tip: 'On leave or out of office' },
];

export const isIn = (filter: NowFilter | null) => (row: PulseNowRow) => filter === null || (filter === 'attention' ? row.flags.length > 0 : row.state === filter);

const BUSY = { call: 'In a call', meeting: 'In a meeting', visit: 'On a visit' } as const;

export interface NowWords {
    /** `missing` and `idle` are written as a warning. */
    kind: 'missing' | 'idle' | 'busy' | 'plain';
    main: string;
    /** The record they have open, in place of `main`. */
    record: PulseRecord | null;
    /** Beside it, smaller. */
    sub: string;
    /** At the right end: for how long. */
    time: string;
    tip: string;
}

/** What somebody is doing now, in a few words. */
export function nowWords(row: PulseNowRow, { asOf, day }: Pick<PulseNow, 'asOf' | 'day'>): NowWords {
    const { state, place, since, busy, flags } = row;
    const where = place ? (place.record?.name ? `${place.record.name}, ${placeName(place.module)}` : placeName(place.module)) : '';
    const seen = since ? `Last seen ${momentText(since, day)}` : '';
    const words = (over: Partial<NowWords>): NowWords => ({ kind: 'plain', main: '', record: null, sub: '', time: '', tip: '', ...over });

    if (flags.includes('missing')) return words({ kind: 'missing', main: 'Not signed in', tip: seen });
    if (busy) return words({ kind: 'busy', main: BUSY[busy.kind], sub: `until ${clockOf(busy.until)}`, tip: [busy.title, where].filter(Boolean).join('\n') });
    if (state === 'active') {
        const record = place?.record?.name ? place.record : null;
        return words({ main: place ? placeName(place.module) : '', record, sub: record && place ? placeName(place.module) : '', time: since ? (agoText(since, asOf) ?? 'just now') : '', tip: since ? `On this page since ${clockOf(since)}` : '' });
    }
    if (state === 'idle') {
        const ago = since && agoText(since, asOf);
        return words({ kind: flags.includes('idle') ? 'idle' : 'plain', main: ago ? `Idle ${ago}` : 'Idle', sub: where, tip: since ? `Idle since ${clockOf(since)}` : '' });
    }
    if (state === 'leave') return words({ main: 'On leave', sub: row.back ? `back ${fmtShortDay(row.back)}` : '', tip: seen });
    if (!row.recorded) return words({ main: 'Notice not accepted', tip: 'Nothing is recorded before they accept the notice' });
    const today = since !== null && row.day.some((one) => one.kind !== 'busy');
    return words({ main: today ? 'Offline' : 'Not signed in yet', sub: today ? `left ${clockOf(since)}` : '', tip: seen });
}

/** The strip's extras of a row. */
export const stripOf = (row: PulseNowRow, { hours, asOf }: { hours: PulseHours; asOf: string }) => ({
    day: row.day,
    hours,
    activeSeconds: row.activeSeconds,
    now: asOf,
    idleSince: row.flags.includes('idle') ? row.since : null,
    missing: row.flags.includes('missing'),
});
