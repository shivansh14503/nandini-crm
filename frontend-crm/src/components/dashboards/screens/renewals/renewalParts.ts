import type { CountAmountDto, DaysDto, PersonDto, RecordRowDto, RenewalsScreenDto, RenewalWindowDto, RenewalWindowKey, UnbilledAge } from '@/types/dashboardScreens.types';
import { dash, hatch, tint } from '../../kit/dash';
import { daysApart, daysText, plural } from '../../kit/numbers';
import type { RecordsAsk } from '../../records/desk';
import type { MoneyPart } from './MoneySplit';

/** What the renewal dashlets share: the figures over the lists, the parts of their bars, what those are worth, and the records behind them. */

type Contracts = NonNullable<RenewalsScreenDto['contracts']>;
type Unbilled = NonNullable<RenewalsScreenDto['unbilled']>;

/** The amounts that can slip, in the order they stand. */
export const SLIP_TILES = ['ended', 'd30', 'unbilled'] as const satisfies readonly (RenewalWindowKey | 'unbilled')[];
export type SlipTile = (typeof SLIP_TILES)[number];
/** The ones of `tiles` the viewer's role shows. */
export const openSlipTiles = ({ contracts, unbilled }: Pick<RenewalsScreenDto, 'contracts' | 'unbilled'>, tiles: readonly SlipTile[]): SlipTile[] => tiles.filter((tile) => (tile === 'unbilled' ? unbilled : contracts) !== null);

/** Rows of the two lists while nobody said how many: as many in both, so that side by side their cards end together, and few when one of them is short. */
export function rowsBeside({ contracts, unbilled }: Pick<RenewalsScreenDto, 'contracts' | 'unbilled'>): number | undefined {
    return contracts && unbilled ? Math.min(7, Math.max(4, Math.min(allWindows(contracts.windows).count, unbilled.count))) : undefined;
}

/** Records counted together, and what they come to. Null = none of them has a value: that is not ₹0. */
export interface Worth {
    count: number;
    amount: number | null;
}

/** Without `unvalued` nobody told how many have no value: nothing at all for all of them then means that none has. */
export const worthOf = ({ count, amount, unvalued = amount > 0 ? 0 : count }: CountAmountDto & { unvalued?: number }): Worth => ({ count, amount: count > 0 && unvalued === count ? null : amount });

/** Rupees are added as paise, so a long sum doesn't drift. */
export const totalOf = (parts: readonly CountAmountDto[]): CountAmountDto => ({
    count: parts.reduce((sum, part) => sum + part.count, 0),
    amount: parts.reduce((sum, part) => sum + Math.round(part.amount * 100), 0) / 100,
});

const holds = ({ from, to }: DaysDto, day: string | null) => day !== null && day >= from && day <= to;

// ── Contracts ────────────────────────────────────────────────────────────────

const WINDOWS: Readonly<Record<RenewalWindowKey, { label: string; fill: string; none: string }>> = {
    ended: { label: 'Ended', fill: hatch(dash.bad), none: 'Nothing ended in the last 90 days' },
    d30: { label: '30 days', fill: dash.warn, none: 'Nothing ends in the next 30 days' },
    d60: { label: '60 days', fill: dash.accent, none: 'Nothing ends 31 to 60 days from now' },
    d90: { label: '90 days', fill: tint(dash.accent, 45), none: 'Nothing ends 61 to 90 days from now' },
    own: { label: 'All', fill: dash.accent, none: 'Nothing ends on these days' },
};

/** `2 without a value`: they are counted, but not in the amount. */
export const unvaluedText = (unvalued: number) => (unvalued > 0 ? `${unvalued} without a value` : '');

/** All the windows as one. */
export const allWindows = (windows: readonly RenewalWindowDto[]): Omit<RenewalWindowDto, 'key'> => ({
    ...totalOf(windows),
    unvalued: windows.reduce((sum, window) => sum + window.unvalued, 0),
    from: windows[0].from,
    to: windows[windows.length - 1].to,
});

export const windowParts = (windows: readonly RenewalWindowDto[], today: string): MoneyPart<RenewalWindowKey>[] =>
    windows.map((window) => {
        const face = WINDOWS[window.key];
        return { key: window.key, ...face, ...worthOf(window), notes: [`${face.label} · ${daysText(window, today)}`, unvaluedText(window.unvalued)].filter(Boolean) };
    });

export const windowOf = (row: RecordRowDto, windows: readonly RenewalWindowDto[]): RenewalWindowKey | null => windows.find((window) => holds(window, row.day))?.key ?? null;

/** The contracts of some days. The heading names the date those days are of. */
export const contractsOn = (days: DaysDto, label: string): RecordsAsk => ({ title: 'Contracts by End Date', set: 'ending-contracts', days: { from: days.from, to: days.to, label } });

/** The contracts of a window, or of all of them. */
export function contractsBehind(windows: Contracts['windows'], key: RenewalWindowKey | null, today: string): RecordsAsk {
    const days = windows.find((window) => window.key === key) ?? allWindows(windows);
    return key === 'ended' ? { title: 'Ended contracts', set: 'ended-contracts', span: daysText(days, today) } : contractsOn(days, daysText(days, today));
}

// ── Not billed ───────────────────────────────────────────────────────────────

/** Longest waiting first: that is the money most likely to be forgotten. */
const AGES: readonly { key: UnbilledAge; label: string; fill: string; note: string; none: string }[] = [
    { key: 'older', label: 'Over 30 days', fill: hatch(dash.warn), note: 'Won over 30 days ago', none: 'Nothing won over 30 days ago is left to bill' },
    { key: 'month', label: '8–30 days', fill: dash.money, note: 'Won 8 to 30 days ago', none: 'Nothing won 8 to 30 days ago is left to bill' },
    { key: 'week', label: '0–7 days', fill: tint(dash.money, 45), note: 'Won in the last 7 days', none: 'Nothing won in the last 7 days is left to bill' },
    { key: 'open', label: 'Not closed', fill: dash.prev, note: 'At PO or Advance Received: can be billed already', none: 'No deal at PO or Advance Received is left to bill' },
];

export const ageParts = (ages: Unbilled['ages']): MoneyPart<UnbilledAge>[] =>
    AGES.flatMap(({ note, ...face }) => {
        const age = ages.find(({ key }) => key === face.key);
        return age ? [{ ...face, count: age.count, amount: age.amount, notes: [note] }] : [];
    });

/** By the day a deal was won, which only a closed one has: the server's rule (`agesFrom`, renewals.screen.ts). */
export function ageOf({ day }: Pick<RecordRowDto, 'day'>, today: string): UnbilledAge {
    if (!day) return 'open';
    const days = daysApart(day, today);
    return days <= 7 ? 'week' : days <= 30 ? 'month' : 'older';
}

export const unbilledBehind = (age?: Pick<MoneyPart<UnbilledAge>, 'key' | 'label'>): RecordsAsk => ({
    title: 'Not billed',
    set: 'unbilled-deals',
    ...(age ? { where: [{ field: 'age', value: age.key, label: age.label }] } : {}),
});

// ── Whose they are ───────────────────────────────────────────────────────────

export type PeopleKey = 'contracts' | 'unbilled';
/** What one person has. Null = nobody's. */
export interface PersonWorth extends CountAmountDto {
    person: PersonDto | null;
}
export interface PeopleList {
    key: PeopleKey;
    rows: PersonWorth[];
}

type Owned = Pick<RenewalsScreenDto, 'contracts' | 'unbilled' | 'people' | 'narrowed'>;

/** Whether there is somebody to compare in it. Not when one person was picked: the others who show up then only share some of theirs. */
export function compares({ key, rows }: PeopleList, { contracts, unbilled, narrowed }: Owned): boolean {
    const all = key === 'contracts' ? contracts && allWindows(contracts.windows).count : unbilled?.count;
    return rows.filter(({ person }) => person).length > 1 && !(narrowed && rows.some(({ count }) => count === all));
}

/** Who has how much of each list: the most first, what nobody has last. A list with nobody to compare only stands where neither has. */
export function peopleLists(data: Owned): PeopleList[] {
    const { contracts, unbilled, people } = data;
    const list = (key: PeopleKey, part: 'ending' | 'unbilled'): PeopleList => ({
        key,
        rows: people
            .map((row): PersonWorth => ({ person: row.person, ...row[part] }))
            .filter(({ count }) => count > 0)
            .sort((a, b) => Number(!a.person) - Number(!b.person) || b.amount - a.amount || b.count - a.count),
    });
    const lists = [...(contracts ? [list('contracts', 'ending')] : []), ...(unbilled ? [list('unbilled', 'unbilled')] : [])].filter(({ rows }) => rows.length > 0);
    const several = lists.filter((one) => compares(one, data));
    return several.length ? several : lists;
}

/** `12 contracts`, `1 deal`. */
export const countText = (key: PeopleKey, count: number) => plural(count, key === 'contracts' ? 'contract' : 'deal');
