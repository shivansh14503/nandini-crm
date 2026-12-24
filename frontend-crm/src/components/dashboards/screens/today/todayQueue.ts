import type { Period } from '@/types/dashboard.types';
import { QUEUE_KINDS, type DaysDto, type QueueKind, type QueueRowDto, type TodayScreenDto } from '@/types/dashboardScreens.types';
import type { ReportModule } from '@/types/report.types';
import { businessWallClock, fmtShortDay } from '@/utils/formats';
import { daysApart, daysText } from '../../kit/numbers';

/** What the lists and tiles of the viewer's own day share: its parts, and the words for the days it is about. */

/** The parts of the day's queue: what a tile over it, or a dashlet for one kind of work, narrows it to. */
export type QueuePart = 'late' | 'overdue' | 'today' | 'tickets' | 'approvals' | 'renewals';

/** The parts that have a tile, in the order those stand in. */
export const TODAY_TILES = ['late', 'today', 'tickets', 'approvals', 'renewals'] as const satisfies readonly QueuePart[];
export type TodayTile = (typeof TODAY_TILES)[number];
/** The tiles there are: approvals can be off, and a role may list no tickets or contracts. */
export const openTodayTiles = ({ tickets, approvals, renewals }: Pick<TodayScreenDto, 'tickets' | 'approvals' | 'renewals'>, tiles: readonly TodayTile[]): TodayTile[] =>
    tiles.filter((tile) => (tile === 'tickets' ? tickets : tile === 'approvals' ? approvals : tile === 'renewals' ? renewals : tile) !== null);

interface PartFace {
    label: string;
    /** The modules of its rows. */
    of: readonly ReportModule[];
    /** Its rows today, and how many of them there are, listed or not. */
    holds: (row: QueueRowDto) => boolean;
    count: (data: TodayScreenDto) => number;
    /** While there is none. */
    none: string;
}

/** What is planned: activities, and the follow-ups of leads and deals. */
export const WORK: readonly ReportModule[] = ['activities', 'leads', 'opportunities'];

export const QUEUE_PARTS: Readonly<Record<QueuePart, PartFace>> = {
    late: { label: 'Late', of: [...WORK, 'tickets'], count: (data) => data.late, holds: (row) => row.group === 'late', none: 'Nothing is late' },
    // Without the tickets: work that was planned.
    overdue: { label: 'Overdue', of: WORK, count: (data) => data.late - (data.tickets?.late ?? 0), holds: (row) => row.group === 'late' && row.module !== 'tickets', none: 'Nothing is overdue' },
    today: { label: 'Today', of: WORK, count: (data) => data.today.total, holds: (row) => row.group === 'today', none: 'Nothing is planned for today' },
    tickets: { label: 'Tickets', of: ['tickets'], count: (data) => data.tickets?.open ?? 0, holds: (row) => row.module === 'tickets', none: 'No ticket is open for you' },
    approvals: { label: 'Approvals', of: [], count: (data) => data.approvals ?? 0, holds: (row) => row.module === 'approvals', none: 'Nothing waits for your approval' },
    renewals: { label: 'Renewals', of: ['contracts'], count: (data) => data.renewals ?? 0, holds: (row) => row.renewal, none: 'None of your contracts ends in the next 30 days' },
};

const KINDS: Readonly<Record<QueueKind, { many: string; of: readonly ReportModule[] }>> = {
    activities: { many: 'activities', of: ['activities'] },
    followups: { many: 'follow-ups', of: ['leads', 'opportunities'] },
    tickets: { many: 'tickets', of: ['tickets'] },
    approvals: { many: 'approvals', of: [] },
    renewals: { many: 'renewals', of: ['contracts'] },
};

/** The modules of the rows of a part; null = the whole queue, or the `kinds` it was asked for. */
export const modulesIn = (part: QueuePart | null, kinds: readonly QueueKind[] = QUEUE_KINDS): readonly ReportModule[] => (part ? QUEUE_PARTS[part].of : kinds.flatMap((kind) => KINDS[kind].of));

/** The days a part (null = the whole queue) is about until others are asked for; undefined = no days: all that is late, open or waiting. */
export const usualDays = (part: QueuePart | null): Period | undefined => (part === null || part === 'today' ? { preset: 'today' } : undefined);

/** The next thing with a time of its own today, at the moment `now` (ms); null when the day holds nothing more. */
export const nextUp = ({ queue }: Pick<TodayScreenDto, 'queue'>, now: number): QueueRowDto | null => queue.find((row) => row.group === 'today' && row.state === 'due' && row.at !== null && Date.parse(row.at) > now) ?? null;

// ── Days ─────────────────────────────────────────────────────────────────────

const NEAR: Readonly<Partial<Record<number, string>>> = { [-1]: 'Yesterday', 0: 'Today', 1: 'Tomorrow' };
/** `Today`, `Tomorrow`, `Yesterday`, `Fri 25 Dec`. */
const dayName = (day: string, today: string): string => NEAR[daysApart(today, day)] ?? fmtShortDay(day, { weekday: true });

/** Whether a list is about today alone, as it is until somebody asks for other days. */
export const isToday = ({ from, to }: DaysDto, today: string) => from === today && to === today;

/** The business day a row goes by. */
const dayOf = ({ at, day }: Pick<QueueRowDto, 'at' | 'day'>): string | null => businessWallClock(at)?.slice(0, 10) ?? day;

/** What stands over a row: late work, the day it is planned for, what only waits. */
export const groupOf = (row: QueueRowDto, today: string): string => (row.group === 'late' ? 'Late' : row.group === 'waiting' ? 'Waiting' : dayName(dayOf(row) ?? today, today));

/** The rows of a part (null = all of them), and how many there are, listed or not. */
export function rowsIn(part: QueuePart | null, data: TodayScreenDto): { rows: QueueRowDto[]; count: number } {
    const { queue, more, days, day } = data;
    if (part && isToday(days, day)) return { rows: queue.filter(QUEUE_PARTS[part].holds), count: QUEUE_PARTS[part].count(data) };
    // A dashlet for one part asks for its other days alone. Of what is overdue, only what was planned for those days belongs to them.
    const rows = part === 'today' ? queue.filter((row) => row.group !== 'late' || (dayOf(row) ?? day) >= days.from) : queue;
    return { rows, count: rows.length + (rows.length === queue.length ? more : 0) };
}

/** What isn't there on other days than today: ahead of it, and behind. */
const NOTHING: Readonly<Partial<Record<QueuePart, readonly [string, string]>>> = {
    tickets: ['No ticket is due', 'No open ticket was due'],
    renewals: ['None of your contracts ends', 'None of your contracts ended'],
};

/** `No tickets`, `No activities, follow-ups or tickets`. */
const noneOf = (kinds: readonly QueueKind[]): string => `No ${kinds.map((kind) => KINDS[kind].many).join(', ').replace(/, ([^,]*)$/, ' or $1')}`;

/** What a list says while there is nothing in it. `kinds`: it holds only these; the others may have something left. */
export function nothingIn(part: QueuePart | null, { days, day }: Pick<TodayScreenDto, 'days' | 'day'>, kinds?: readonly QueueKind[]): string {
    if (isToday(days, day)) return part ? QUEUE_PARTS[part].none : kinds ? `${noneOf(kinds)} for today` : 'Nothing left for today';
    // "tomorrow" inside the sentence; a day of the week keeps its capital.
    const said = days.from === days.to ? (NEAR[daysApart(day, days.from)]?.toLowerCase() ?? dayName(days.from, day)) : daysText(days, day);
    if (!part && kinds) return `${noneOf(kinds)} for ${said}`;
    const [ahead, behind] = (part && NOTHING[part]) ?? ['Nothing planned for', 'Nothing was planned for'];
    return `${days.to < day ? behind : ahead} ${said}`;
}
