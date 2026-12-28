import { joined, MODULE_WORD, oursText } from '@/components/customer-360/words';
import { monthTitle, plural } from '@/components/dashboards/kit/numbers';
import { clockOf } from '@/components/pulse/kit/time';
import type { DaysAway, Employee360Dto, LoadLevel, LoadReason, StaysReason, Suggested, WorkKind, WorkRow } from '@/types/employee360.types';
import { fmtShortDay } from '@/utils/formats';

/** What the pages of Employee 360 say about what the server found. */

export const LOAD_WORD: Readonly<Record<LoadLevel, string>> = { heavy: 'Heavy', normal: 'Normal', light: 'Light' };

/** What is late, as a kind of work. */
export const KIND_WORD: Readonly<Record<WorkKind, string>> = {
    activity: 'Activities',
    followup: 'Follow-ups',
    ticket: 'Tickets',
    renewal: 'Renewals to quote',
    quote: 'Quotations to send',
    project: 'Development projects',
    testing: 'Projects to test',
};

/** `Aarav` of `Aarav Mehta`. */
export const firstName = (name: string) => name.trim().split(/\s+/)[0];
/** `Aarav’s`; for the user themselves `Your`. */
export const whose = (name: string, self: boolean) => (self ? 'Your' : `${firstName(name)}’s`);

/** `December` of `2026-12`. */
export const monthWord = (month: string) => monthTitle(`${month}-01`).split(' ')[0];

/** `4 to 9 Jan`, `30 Dec to 2 Jan`, `4 Jan`. */
export function awayText({ from, to }: DaysAway): string {
    if (from === to) return fmtShortDay(to);
    // "4 to 9 Jan" only where the company writes the day first.
    const sameMonth = from.slice(0, 7) === to.slice(0, 7) && /^\d/.test(fmtShortDay(to));
    return `${sameMonth ? Number(from.slice(8)) : fmtShortDay(from)} to ${fmtShortDay(to)}`;
}

/** Why somebody may need help. `name`: their first name, null for the user themselves. */
export function reasonText({ kind, count }: LoadReason, name: string | null): string {
    switch (kind) {
        case 'late':
            return `${plural(count, 'thing')} late`;
        case 'risk':
            return `${plural(count, 'customer')} at risk`;
        case 'alone':
            return `${plural(count, 'customer')} only ${name ? `${name} knows` : 'you know'}`;
        case 'onTime':
            return `${count}% done on time`;
        case 'away':
            return `${plural(count, 'thing')} due while away`;
    }
}

/** What somebody has to do, and for whom. Of a record without words, which the user may not open, only what it is. */
export function workText(row: Pick<WorkRow, 'module' | 'kind' | 'open' | 'title' | 'organization' | 'contact' | 'type'> & { amount?: number | null }): { title: string; about: string } {
    if (!row.open && !row.title && !row.organization) return { title: `${/^[AEIOU]/.test(MODULE_WORD[row.module]) ? 'An' : 'A'} ${MODULE_WORD[row.module].toLowerCase()} you can’t open`, about: '' };
    const { title, about } = oursText({ amount: null, ...row, count: null });
    return { title, about: joined(row.organization?.name, row.kind === 'followup' && row.title) || about };
}

// ── While they are away ──────────────────────────────────────────────────────

/** What the card about somebody's days away is called. */
export function awayTitle({ name, away, onLeave }: Pick<Employee360Dto['person'], 'name' | 'away' | 'onLeave'>, self: boolean): string {
    if (away) return `${self ? 'While you are away' : 'While away'}, ${awayText(away)}`;
    if (onLeave) return self ? 'While you are on leave' : 'While on leave';
    return self ? 'If you are away' : `If ${firstName(name)} is away`;
}

/** When something is due on the days away: `Mon, 4 Jan, 11:45 AM`; a renewal has to be quoted by its day. */
export function onDayText({ kind, day, at }: Pick<WorkRow, 'kind' | 'at'> & { day: string }, today: string): string {
    const on = day === today ? null : fmtShortDay(day, { weekday: true });
    if (kind === 'renewal') return `By ${on ?? 'today'}`;
    return [on ?? 'Today', at && clockOf(at)].filter(Boolean).join(', ');
}

/** Why somebody is suggested. `at`: when the thing is, if it has a time. */
export function whyText({ why, count, label }: Suggested, at: string | null): string {
    switch (why) {
        case 'talked':
            return 'Talked to them last';
        case 'solved':
            return `Solved ${plural(count ?? 0, 'ticket')} like this`;
        case 'fastest':
            return 'Solves these fastest';
        case 'won':
            return `Won ${count} ${label} deals`;
        case 'same':
            return 'Has this customer already';
        case 'free':
            return at ? `Free at ${clockOf(at)}` : 'Free then';
        case 'room':
            return 'Has room';
        case 'least':
            return 'Has the least open work';
    }
}

/** Why something can't be handed over. `name`: whose it is, null for the user themselves. */
export function staysText(reason: StaysReason, name: string | null): string {
    switch (reason) {
        case 'shared':
            return 'Has other owners too';
        case 'testing':
            return `Only ${name ?? 'you'} can test it`;
        case 'rights':
            return 'Your role can’t change it';
    }
}
