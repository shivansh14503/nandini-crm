import { joined, MODULE_WORD, oursText } from '@/components/customer-360/words';
import { monthTitle, plural } from '@/components/dashboards/kit/numbers';
import type { DaysAway, LoadLevel, LoadReason, WorkKind, WorkRow } from '@/types/employee360.types';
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
    }
}

/** What somebody has to do, and for whom. Of a record the user may not open only what it is. */
export function workText(row: WorkRow): { title: string; about: string } {
    if (!row.open) return { title: `${/^[AEIOU]/.test(MODULE_WORD[row.module]) ? 'An' : 'A'} ${MODULE_WORD[row.module].toLowerCase()} you can’t open`, about: '' };
    const { title, about } = oursText({ ...row, count: null });
    return { title, about: joined(row.organization?.name, row.kind === 'followup' && row.title) || about };
}
