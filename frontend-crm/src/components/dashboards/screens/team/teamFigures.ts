import type { RecordSetKey, TeamCellDto, TeamFlag, TeamRowDto, TeamScreenDto } from '@/types/dashboardScreens.types';
import { fmtShortDay } from '@/utils/formats';
import { daysText, exactFigure, plural, untilToday } from '../../kit/numbers';
import { isBehind } from '../../kit/Tiles';
import type { RecordsAsk } from '../../records/desk';

/**
 * What the Team table shows about a person: the figure of each column, what its tooltip says, and the records it opens. The
 * table and the blocks it turns into on a narrow card are both drawn from here, so a number reads the same in either.
 */

/** What the table can show about a person, in the order it is shown. */
export const TEAM_COLUMNS = ['won', 'deals', 'leads', 'activities', 'days', 'overdue', 'openDeals', 'tickets'] as const;
export type TeamColumn = (typeof TEAM_COLUMNS)[number];

export const COLUMN_FACES: Readonly<Record<TeamColumn, { label: string; tip: string }>> = {
    won: { label: 'Won', tip: 'Grand Total of the deals won, by Closed Won On' },
    deals: { label: 'Deals won', tip: 'How many deals were won, by Closed Won On' },
    leads: { label: 'New leads', tip: 'Leads, by the day they were created' },
    activities: { label: 'Done', tip: 'Completed activities, by the day they took place' },
    days: { label: 'Last 7 days', tip: 'Last 7 working days\nActivities done on each' },
    overdue: { label: 'Overdue', tip: 'Activities and follow-ups due before today' },
    openDeals: { label: 'Open deals', tip: 'Deals that are not won or lost yet' },
    tickets: { label: 'Tickets', tip: 'Tickets that are not Resolved or Closed yet' },
};

/** The team's own figures, in the order they stand over the table. */
export const TEAM_TILES = ['won', 'activities', 'overdue', 'behind'] as const;
export type TeamTile = (typeof TEAM_TILES)[number];
/** The ones of `tiles` there are: the role may not list what one counts, and one person's goals say it themselves. */
export const openTeamTiles = ({ won, activities, overdue, withGoal, people }: TeamScreenDto, tiles: readonly TeamTile[]): TeamTile[] =>
    tiles.filter((tile) => ({ won: won !== null, activities: activities !== null, overdue: overdue !== null, behind: withGoal > 0 && people.length > 1 })[tile]);

/** A figure that is one number and one list of records. Late tickets stand beside the open ones. */
export type TeamFactKey = Exclude<TeamColumn, 'days'> | 'late';

interface FactFace {
    /** What its records are called. */
    title: string;
    set: RecordSetKey;
    /** After the number: one of them, several of them. */
    words: readonly [string, string];
    /** The same where every letter counts. */
    short: readonly [string, string];
    /** How things stand now, whatever the period of the page. */
    now?: string | true;
}

const FACTS: Readonly<Record<TeamFactKey, FactFace>> = {
    won: { title: 'Won', set: 'won', words: ['won', 'won'], short: ['won', 'won'] },
    deals: { title: 'Deals won', set: 'won', words: ['deal won', 'deals won'], short: ['deal won', 'deals won'] },
    leads: { title: 'New leads', set: 'leads', words: ['new lead', 'new leads'], short: ['lead', 'leads'] },
    activities: { title: 'Activities done', set: 'activities-done', words: ['activity done', 'activities done'], short: ['done', 'done'] },
    overdue: { title: 'Overdue', set: 'overdue-work', words: ['overdue', 'overdue'], short: ['overdue', 'overdue'], now: COLUMN_FACES.overdue.tip },
    openDeals: { title: 'Open deals', set: 'open-deals', words: ['open deal', 'open deals'], short: ['deal', 'deals'], now: true },
    tickets: { title: 'Open tickets', set: 'open-tickets', words: ['open ticket', 'open tickets'], short: ['ticket', 'tickets'], now: true },
    late: { title: 'Late tickets', set: 'late-tickets', words: ['late ticket', 'late tickets'], short: ['late', 'late'], now: 'Past their SLA time or Due Date' },
};

export interface TeamGoal {
    target: number;
    /** What counts towards it: the figure of the months the goal is set for. */
    actual: number;
    /** Where the goal and an even pace lie on the figure's own scale: what the months without a goal brought comes on top of them. */
    mark: number;
    pace: number;
}

export interface TeamFact {
    value: number;
    money: boolean;
    /** Behind its goal, or too much overdue. */
    tone?: 'warn' | 'bad';
    goal: TeamGoal | null;
    /** After the number, where no heading says it: `12 done`. */
    word: string;
    /** The exact figure, then what it is measured against. */
    tip: string;
    /** For screen readers, as one line. */
    say: string;
    ask: RecordsAsk;
}

type Asked = Pick<TeamScreenDto, 'period' | 'day'>;

/** The days the period has covered so far, as text. */
export const spanOf = ({ period, day }: Asked) => (period ? daysText(untilToday(period, day), day) : 'All time');
/** The period has ended: what is short of a goal now stays short. */
export const isOver = ({ period, day }: Asked): boolean => period !== null && period.to < day;
/** The days it is compared with; undefined = nothing to compare with. */
export const againstOf = ({ period, day }: Asked) => (period?.previous ? daysText(period.previous, day) : undefined);

const pick = (count: number, [one, many]: readonly [string, string]) => (count === 1 ? one : many);

/** A person's goal for a figure; null = none. */
export function goalOf({ value, target, actual, expected }: TeamCellDto): TeamGoal | null {
    if (!target) return null;
    const counted = actual ?? value;
    const besides = value - counted;
    return { target, actual: counted, mark: target + besides, pace: (expected ?? 0) + besides };
}

/** How far under an even pace, as a part of the goal; 0 while it is no problem. */
export function gapOf(cell: TeamCellDto | null): number {
    const goal = cell && goalOf(cell);
    if (!goal) return 0;
    const expected = cell.expected ?? 0;
    return isBehind({ ...goal, expected }) ? (expected - goal.actual) / goal.target : 0;
}

/** The figures a person can have a goal for. */
const GOALS = ['won', 'leads', 'activities'] as const;

/** A person's number in a column (the days added up); null where it isn't open to the viewer. */
export function numberOf({ won, leads, activities, days, overdue, openDeals, tickets }: TeamRowDto, column: TeamColumn): number | null {
    switch (column) {
        case 'won':
            return won?.value ?? null;
        case 'deals':
            return won?.deals ?? null;
        case 'leads':
            return leads?.value ?? null;
        case 'activities':
            return activities?.value ?? null;
        case 'days':
            return days?.reduce((sum, count) => sum + count, 0) ?? null;
        case 'overdue':
            return overdue;
        case 'openDeals':
            return openDeals;
        case 'tickets':
            return tickets?.open ?? null;
    }
}

/** One number of a person with everything it says and opens; null where it isn't open to the viewer. */
export function factOf(row: TeamRowDto, key: TeamFactKey, data: Asked): TeamFact | null {
    const value = key === 'late' ? (row.tickets?.late ?? null) : numberOf(row, key);
    if (value === null) return null;
    const { title, set, words, short, now } = FACTS[key];
    const { username, name } = row.person;
    const money = key === 'won';
    const cell = key === 'won' || key === 'leads' || key === 'activities' ? row[key] : null;
    const goal = cell && goalOf(cell);
    const write = (figure: number) => exactFigure(figure, money);
    const said = `${write(value)} ${pick(value, words)}`;
    const span = now ? undefined : spanOf(data);
    const before = cell && cell.previous !== null && againstOf(data);
    return {
        value,
        money,
        tone: (key === 'late' && value > 0) || (key === 'overdue' && row.flags.includes('overdue')) ? 'bad' : gapOf(cell) > 0 ? 'warn' : undefined,
        goal,
        word: pick(value, short),
        tip: [
            money ? write(value) : said,
            now ? (now === true ? '' : now) : money && row.won ? `${plural(row.won.deals, 'deal')} won · ${span}` : span,
            ...(cell && goal ? [`Goal ${write(goal.target)}${goal.actual === value ? '' : ` for some of the months: ${write(goal.actual)}${isOver(data) ? '' : ' so far'}`}`, isOver(data) ? '' : `Even pace by today: ${write(Math.round(cell.expected ?? 0))}`] : []),
            before ? `${before}: ${write(cell.previous ?? 0)}` : '',
        ]
            .filter(Boolean)
            .join('\n'),
        say: `${name}: ${said}${goal ? (goal.actual === value ? ` of a goal of ${write(goal.target)}` : `, ${write(goal.actual)} of it towards a goal of ${write(goal.target)}`) : ''}`,
        ask: { title, set, span, where: [{ field: 'owner', value: username, label: name }] },
    };
}

// ── The last working days ────────────────────────────────────────────────────

export interface TeamDay {
    day: string;
    count: number;
    /** It isn't over yet. */
    today: boolean;
    /** One of the empty days that make the person silent. */
    silent: boolean;
    tip: string;
    say: string;
    ask: RecordsAsk;
}

/** On how many finished working days nothing was done, for a person to be silent: the server's rule (team.screen.ts). */
const SILENT_DAYS = 2;
const silentDays = ({ workdays, day }: Pick<TeamScreenDto, 'workdays' | 'day'>) => workdays.filter((other) => other < day).slice(-SILENT_DAYS);

/** What a person did on each of the last working days; null where it isn't open to the viewer. */
export function daysOf({ person: { username, name }, days, flags }: TeamRowDto, data: Pick<TeamScreenDto, 'workdays' | 'day'>): TeamDay[] | null {
    if (!days) return null;
    const silent = flags.includes('silent') ? silentDays(data) : [];
    return data.workdays.map((day, i) => {
        const count = days[i] ?? 0;
        const today = day === data.day;
        const label = fmtShortDay(day, { weekday: true });
        const when = `${label}${today ? ' so far' : ''}`;
        const done = count ? plural(count, 'activity', 'activities') : 'Nothing';
        return {
            day,
            count,
            today,
            silent: silent.includes(day),
            tip: `${done} done\n${when}`,
            say: `${when}: ${done.toLowerCase()} done`,
            ask: { title: FACTS.activities.title, set: FACTS.activities.set, days: { from: day, to: day, label }, where: [{ field: 'owner', value: username, label: name }] },
        };
    });
}

// ── Problems ─────────────────────────────────────────────────────────────────

/** The columns a problem is marked in. */
const FLAG_COLUMNS: Readonly<Record<TeamFlag, readonly TeamColumn[]>> = { behind: GOALS, overdue: ['overdue'], silent: ['days'] };

/** The problems to name beside a person: those whose figure stands in the same row. */
export const flagsIn = ({ flags }: TeamRowDto, columns: readonly TeamColumn[]) => flags.filter((flag) => FLAG_COLUMNS[flag].some((column) => columns.includes(column)));

/** What exactly is wrong with a person's work: the tooltip of a problem. */
export function problemTip(flag: TeamFlag, row: TeamRowDto, data: Pick<TeamScreenDto, 'workdays' | 'day' | 'period'>): string {
    if (flag === 'overdue') return `${plural(row.overdue ?? 0, 'overdue', 'overdue')}\n${COLUMN_FACES.overdue.tip}`;
    if (flag === 'silent')
        return `Nothing done\n${silentDays(data)
            .map((day) => fmtShortDay(day, { weekday: true }))
            .join(', ')}`;
    const over = isOver(data);
    const goals = GOALS.flatMap((key) => {
        const cell = row[key];
        const goal = cell && goalOf(cell);
        if (!goal || !gapOf(cell)) return [];
        const write = (figure: number) => exactFigure(Math.round(figure), key === 'won');
        return [`${FACTS[key].title}: ${write(goal.actual)} of ${write(goal.target)}${over ? '' : `, even pace ${write(cell.expected ?? 0)}`}`];
    });
    return [over ? 'More than a tenth short' : 'Behind an even pace', ...goals].join('\n');
}

// ── Order ────────────────────────────────────────────────────────────────────

export interface TeamSort {
    by: TeamColumn | 'name';
    /** The smallest (or A) first. */
    up: boolean;
}

/** The people with a problem (null = all of them) in the picked order. What isn't open to the viewer comes last either way; people who are level keep the server's order. */
function arrange(people: readonly TeamRowDto[], flag: TeamFlag | null, { by, up }: TeamSort): TeamRowDto[] {
    const rows = people.filter((row) => flag === null || row.flags.includes(flag));
    const turn = up ? 1 : -1;
    if (by === 'name') return rows.sort((a, b) => turn * a.person.name.localeCompare(b.person.name));
    return rows.sort((a, b) => {
        const x = numberOf(a, by);
        const y = numberOf(b, by);
        return x === null || y === null ? Number(x === null) - Number(y === null) : turn * (x - y);
    });
}

/**
 * The rows to show. `held` is the answer as it was when the pointer came onto them: when the same question is read again
 * they stay in its order, with the new figures, and who is new comes last.
 */
export function rowsOf(data: TeamScreenDto, held: TeamScreenDto | null, flag: TeamFlag | null, sort: TeamSort): TeamRowDto[] {
    const fresh = new Map(data.people.map((row) => [row.person.username, row]));
    const again = held && held.asOf !== data.asOf && held.period?.from === data.period?.from && held.period?.to === data.period?.to && held.people.every(({ person }) => fresh.has(person.username));
    if (!again) return arrange(data.people, flag, sort);
    const known = new Set(held.people.map(({ person }) => person.username));
    const joined = data.people.filter(({ person }) => !known.has(person.username));
    return [...arrange(held.people, flag, sort).flatMap(({ person }) => fresh.get(person.username) ?? []), ...arrange(joined, flag, sort)];
}

// ── Room ─────────────────────────────────────────────────────────────────────

/** What each column takes, in px: as close together as it still reads well, and at ease (Won with its bullet beside the amount). */
const ROOM: Readonly<Record<TeamColumn | 'person', readonly [number, number]>> = {
    person: [190, 230],
    won: [96, 218],
    deals: [48, 84],
    leads: [48, 84],
    activities: [46, 58],
    days: [250, 266],
    overdue: [64, 76],
    openDeals: [50, 90],
    tickets: [96, 110],
};
/** A problem's chip with its word instead of only its icon, twice, and the bullet that grows along. */
const WORDS = 116;
/** The bullet's share of the room to spare. */
export const BULLET_SHARE = 0.5;

/** From how wide a card on the columns stand in a table, stand at ease, and problems are written out. Below the first the table is a list of blocks. */
export function roomFor(columns: readonly TeamColumn[]): { table: number; ease: number; words: number } {
    const [table, ease] = [0, 1].map((i) => (['person', ...columns] as const).reduce((sum, column) => sum + ROOM[column][i], 0));
    return { table, ease, words: ease + Math.ceil(columns.includes('won') ? WORDS / (1 - BULLET_SHARE) : WORDS) };
}
