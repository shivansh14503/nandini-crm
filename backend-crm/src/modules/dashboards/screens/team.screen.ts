import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { addDays } from '../../../utils/zonedTime.js';
import { activityScopeWhere } from '../../activities/activity.access.js';
import { activityAccessSql } from '../../activities/activity.listQuery.js';
import { COMPLETED_STATUS } from '../../activities/activity.schedule.js';
import { businessCalendar } from '../../business-hours/businessHours.service.js';
import { isBusinessDay, type BusinessCalendar } from '../../business-hours/businessTime.js';
import { ticketScopeWhere } from '../../helpdesk-teams/helpdeskTeam.access.js';
import { CLOSED_SALES_STAGES } from '../../opportunities/opportunity.validator.js';
import { buildAccessScopeWhere, canDo } from '../../shared/accessControl.js';
import { col } from '../../shared/listQuery/criteriaSql.js';
import { TICKET_CLOSED_STATUSES } from '../../tickets/ticket.validator.js';
import { TICKET_ROW_SELECT, ticketRow, type MyTicketRow } from '../dashboard.myDay.js';
import { askedBy, askedPeriod, assertLists, cachedScreen, dayOfSql, onDaysSql, ownersSql, screenSchema, seesWorkOf, type Asked } from './screen.context.js';
import { leadRows, wonRows } from './screen.facts.js';
import { GOAL_MODULE, goalsOf, goalStanding, isBehind, type PersonGoal } from './screen.goals.js';
import { overdueCounts } from './screen.overdue.js';
import { loadPeople } from './screen.people.js';
import { addMoney, wholeMonths, type ScreenPeriod } from './screen.period.js';
import { presentRows, withState } from './screen.rows.js';
import { findRows, type RecordSet } from './screen.sets.js';
import { partedSql, splitOwners, type Split } from './screen.tally.js';
import type { CountAmountDto, DaysDto, FigureDto, GoalDto, GoalKey, PersonDto, TeamCellDto, TeamFlag, TeamRowDto, TeamScreenDto } from './screen.types.js';

/**
 * The Team screen: who is ahead, and who needs help. One row per person with what they brought in over the period (deals
 * won, new leads, activities done, each against their goal) and what they have on their plate now (overdue work, open
 * deals, open tickets), and three problems worth a look: behind a goal, a lot overdue, nothing done lately.
 *
 * Every figure follows the rule of the screen it comes from, so a person can check their own number there. A record that
 * several people share counts for each of them, and once in the team's own totals. A part about a person is shown only
 * when the viewer sees that person's work in its module (`seesWorkOf`); the totals are everything the viewer sees.
 *
 * The database only counts. Who is listed, in which order and with which problems is worked out by `teamFigures`, a pure
 * function of those counts.
 */

/** The modules a row is made of. */
export type TeamModule = 'opportunities' | 'leads' | 'activities' | 'tickets';

const GOAL_KEYS: readonly GoalKey[] = ['won', 'leads', 'activities'];
/** What each figure adds up: a deal's value, or records. */
const MEASURE: Readonly<Record<GoalKey, keyof CountAmountDto>> = { won: 'amount', leads: 'count', activities: 'count' };
/** Overdue work is made of these three, so a person's is known only to someone who sees all of them. */
const OVERDUE_MODULES: readonly TeamModule[] = ['activities', 'leads', 'opportunities'];

/** From how many overdue items a person needs help. */
export const OVERDUE_MANY = 5;
/** On how many working days before today nothing was done, for a person to be silent. */
export const SILENT_DAYS = 2;
/** How long an activity shows that activities are part of a person's work, today included. */
export const RECENT_DAYS = 30;
/** Working days a row shows one by one. */
export const WORKDAYS = 7;
/** How far back they are looked for. After a longer closure there are fewer. */
const LOOK_BACK = 60;

/** Every date. The last day isn't today: an activity planned for next week can already be done. */
const EVER: DaysDto = { from: '2000-01-01', to: '2999-12-31' };
/** What a page without a period is counted over: nothing to compare with, and no bars. */
const ALL_TIME: ScreenPeriod = { dto: { ...EVER, previous: null, unit: 'year', buckets: [] }, before: null, reach: EVER };

// ── What was counted ─────────────────────────────────────────────────────────

/** Records with the same Assigned To in the same month, in the period (`now`) or in the days it is compared with. */
export interface OwnerMonth extends CountAmountDto {
    /** Assigned To as stored. */
    owner: string;
    part: 'now' | 'before';
    /** `YYYY-MM`. */
    month: string;
}

/** One figure added up: for everyone, for each person, and for each of their months. */
export interface TeamFigure {
    /** Every record once. */
    all: Split;
    /** By username in lower case; a shared record counts for each of its owners. */
    people: Map<string, Split>;
    /** The period's records by person and month (`username month`): what the goal of that month is held against. */
    months: Map<string, CountAmountDto>;
}

const nothing = (): CountAmountDto => ({ count: 0, amount: 0 });
const noSplit = (): Split => ({ now: nothing(), before: nothing() });
const add = (to: CountAmountDto, { count, amount }: CountAmountDto) => {
    to.count += count;
    to.amount = addMoney(to.amount, amount);
};

/** The entry of `key`, made when it is new. */
function entryOf<T>(map: Map<string, T>, key: string, make: () => T): T {
    const entry = map.get(key) ?? make();
    map.set(key, entry);
    return entry;
}

/** Adds one figure up from its rows. Pure. */
export function countUp(rows: readonly OwnerMonth[]): TeamFigure {
    const figure: TeamFigure = { all: noSplit(), people: new Map(), months: new Map() };
    for (const row of rows) {
        add(figure.all[row.part], row);
        for (const username of splitOwners(row.owner)) {
            add(entryOf(figure.people, username, noSplit)[row.part], row);
            if (row.part === 'now') add(entryOf(figure.months, `${username} ${row.month}`, nothing), row);
        }
    }
    return figure;
}

/** Open tickets by person (username in lower case), and how many of them are late as the Support screen judges it. Pure. */
export function ticketLoad(tickets: readonly (MyTicketRow & { assignedTo: string })[], now: Date, timeZone: string): Map<string, { open: number; late: number }> {
    const load = new Map<string, { open: number; late: number }>();
    for (const ticket of tickets) {
        const { late } = ticketRow(ticket, now, timeZone);
        for (const username of splitOwners(ticket.assignedTo)) {
            const own = entryOf(load, username, () => ({ open: 0, late: 0 }));
            own.open += 1;
            if (late) own.late += 1;
        }
    }
    return load;
}

/** The last working days up to today, today included when it is one, the oldest first. Pure. */
export function lastWorkdays(calendar: BusinessCalendar, today: string): string[] {
    const days: string[] = [];
    for (let back = 0; back <= LOOK_BACK && days.length < WORKDAYS; back += 1) {
        const day = addDays(today, -back);
        if (isBusinessDay(calendar, day)) days.unshift(day);
    }
    return days;
}

// ── The team ─────────────────────────────────────────────────────────────────

/** What the screen is built from. Usernames that are keys are in lower case. */
export interface TeamFacts {
    /** The business day. */
    day: string;
    /** The period has days to compare with. */
    compared: boolean;
    /** Who may be listed. */
    people: readonly PersonDto[];
    /** They were picked on the page: listed even with nothing to show. */
    picked: boolean;
    /** Whose records of a module the viewer sees in full. */
    sees: Readonly<Record<TeamModule, (username: string) => boolean>>;
    /** Null where the viewer's role doesn't list the module. */
    figures: Readonly<Record<GoalKey, TeamFigure | null>>;
    /** The goals of the period's months; none when it isn't made of whole ones. */
    goals: readonly PersonGoal[];
    /** Who has a goal for activities this month, whatever the period. */
    activityGoals: ReadonlySet<string>;
    /** The last working days, the oldest first. */
    workdays: readonly string[];
    /** Activities done by person and day, over the working days and the recent ones; a day without any is left out. */
    done: ReadonlyMap<string, ReadonlyMap<string, number>>;
    /** Null where the viewer's role lists none of its modules. */
    overdue: { total: number; byOwner: ReadonlyMap<string, number> } | null;
    openDeals: ReadonlyMap<string, number>;
    tickets: ReadonlyMap<string, { open: number; late: number }>;
}

/** The part of the screen that is worked out from the facts. */
export type TeamFigures = Pick<TeamScreenDto, 'won' | 'leads' | 'activities' | 'overdue' | 'goals' | 'withGoal' | 'behind' | 'people'>;

/** Where `goals` stand, figure by figure; a figure without a goal is left out. */
function standingsOf(goals: readonly PersonGoal[], { figures, day }: TeamFacts): Partial<Record<GoalKey, GoalDto>> {
    const standings: Partial<Record<GoalKey, GoalDto>> = {};
    for (const key of GOAL_KEYS) {
        const reached = (username: string, month: string) => figures[key]?.months.get(`${username} ${month}`)?.[MEASURE[key]] ?? 0;
        const standing = goalStanding(goals.filter((goal) => goal.key === key), reached, day);
        if (standing) standings[key] = standing;
    }
    return standings;
}

const figureOf = (split: Split | undefined, key: GoalKey, compared: boolean): FigureDto => ({
    value: split?.now[MEASURE[key]] ?? 0,
    previous: compared ? (split?.before[MEASURE[key]] ?? 0) : null,
});

/**
 * Nothing done on the last working days before today, by someone whose work it is: they have a goal for activities, an
 * open deal, or did something lately. Nobody is silent while they are away.
 */
function isSilent({ away }: PersonDto, username: string, openDeals: number | null, facts: TeamFacts): boolean {
    const before = facts.workdays.filter((day) => day < facts.day).slice(-SILENT_DAYS);
    const done = facts.done.get(username);
    if (away || before.length < SILENT_DAYS || before.some((day) => done?.get(day))) return false;
    const recent = addDays(facts.day, 1 - RECENT_DAYS);
    return facts.activityGoals.has(username) || (openDeals ?? 0) > 0 || [...(done?.keys() ?? [])].some((day) => day >= recent);
}

/** One person's row. A part in a module where the viewer doesn't see their work is null, and raises no problem. */
function rowOf(person: PersonDto, facts: TeamFacts): TeamRowDto {
    const username = person.username.trim().toLowerCase();
    const sees = (module: TeamModule) => facts.sees[module](username);
    const goals = standingsOf(
        facts.goals.filter((goal) => goal.username === username && sees(GOAL_MODULE[goal.key] as TeamModule)),
        facts,
    );
    const cellOf = (key: GoalKey): TeamCellDto => ({
        ...figureOf(facts.figures[key]?.people.get(username), key, facts.compared),
        target: goals[key]?.target ?? null,
        expected: goals[key]?.expected ?? null,
    });
    const overdue = OVERDUE_MODULES.every(sees) ? (facts.overdue?.byOwner.get(username) ?? 0) : null;
    const openDeals = sees('opportunities') ? (facts.openDeals.get(username) ?? 0) : null;

    const flags: TeamFlag[] = [];
    if (Object.values(goals).some(isBehind)) flags.push('behind');
    if (overdue !== null && overdue >= OVERDUE_MANY) flags.push('overdue');
    if (sees('activities') && isSilent(person, username, openDeals, facts)) flags.push('silent');

    return {
        person,
        won: sees('opportunities') ? { ...cellOf('won'), deals: facts.figures.won?.people.get(username)?.now.count ?? 0 } : null,
        leads: sees('leads') ? cellOf('leads') : null,
        activities: sees('activities') ? cellOf('activities') : null,
        days: sees('activities') ? facts.workdays.map((day) => facts.done.get(username)?.get(day) ?? 0) : null,
        overdue,
        openDeals,
        tickets: sees('tickets') ? (facts.tickets.get(username) ?? { open: 0, late: 0 }) : null,
        flags,
    };
}

const hasGoal = (row: TeamRowDto): boolean => [row.won, row.leads, row.activities].some((cell) => cell !== null && cell.target !== null);

/** Whether the row has a number above zero, now or in the period. What only the days before hold doesn't count. */
const hasWork = (row: TeamRowDto): boolean =>
    [row.won?.value, row.won?.deals, row.leads?.value, row.activities?.value, ...(row.days ?? []), row.overdue, row.openDeals, row.tickets?.open].some((value) => (value ?? 0) > 0);

/** Whether the viewer sees the person's work in any module at all. */
const isKnown = (row: TeamRowDto): boolean => [row.won, row.leads, row.activities, row.overdue, row.openDeals, row.tickets].some((part) => part !== null);

/** The most won first, then deals, leads and activities, then by name. */
const byMost = (a: TeamRowDto, b: TeamRowDto): number =>
    (b.won?.value ?? 0) - (a.won?.value ?? 0) ||
    (b.won?.deals ?? 0) - (a.won?.deals ?? 0) ||
    (b.leads?.value ?? 0) - (a.leads?.value ?? 0) ||
    (b.activities?.value ?? 0) - (a.activities?.value ?? 0) ||
    a.person.name.localeCompare(b.person.name) ||
    a.person.username.localeCompare(b.person.username);

/** The team from what was counted. Picked people are all listed; of everyone, those with a number above zero or a goal. Pure. */
export function teamFigures(facts: TeamFacts): TeamFigures {
    const { figures, compared, picked, overdue } = facts;
    const totalOf = (key: GoalKey): FigureDto | null => figures[key] && figureOf(figures[key].all, key, compared);
    const people = facts.people
        .map((person) => rowOf(person, facts))
        .filter((row) => isKnown(row) && (picked || hasWork(row) || hasGoal(row)))
        .sort(byMost);
    return {
        won: totalOf('won'),
        leads: totalOf('leads'),
        activities: totalOf('activities'),
        overdue: overdue?.total ?? null,
        goals: standingsOf(facts.goals, facts),
        withGoal: people.filter(hasGoal).length,
        behind: people.filter((row) => row.flags.includes('behind')).length,
        people,
    };
}

// ── Reading ──────────────────────────────────────────────────────────────────

/** Activities done on `days`: Completed ones, by their start, as goals count them. A note has no start and never counts. */
const doneRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [a].[id], [a].[startAt] AS [at], ${dayOfSql(col('a', 'startAt'), asked.clock)} AS [day], CAST(NULL AS DECIMAL(18, 2)) AS [amount], [a].[assignedTo] AS [owner]
    FROM [dbo].[Activity] AS [a]
    WHERE [a].[isDeleted] = 0 AND [a].[status] = ${COMPLETED_STATUS} AND ${onDaysSql(col('a', 'startAt'), days, asked.clock)}
        AND ${activityAccessSql(asked.user, 'list')} AND ${ownersSql(asked.owners, 'a')}`;

/** A set by owner and month, in one pass: the totals, the people and the months of their goals are the same records. */
async function countSet(rows: Prisma.Sql, period: ScreenPeriod): Promise<TeamFigure> {
    const found = await prisma.$queryRaw<(Omit<OwnerMonth, 'amount'> & { amount: Prisma.Decimal | null })[]>(Prisma.sql`
        SELECT [s].[owner], [s].[part], [s].[month], COUNT(*) AS [count], SUM([s].[amount]) AS [amount]
        FROM (
            SELECT ISNULL(LTRIM(RTRIM([p].[owner])), '') AS [owner], [p].[part], LEFT([p].[day], 7) AS [month], [p].[amount]
            FROM ${partedSql(rows, period)} AS [p]
            WHERE [p].[part] <> 'rest'
        ) AS [s]
        GROUP BY [s].[owner], [s].[part], [s].[month]`);
    return countUp(found.map((row) => ({ ...row, amount: Number(row.amount ?? 0) })));
}

/** The last working days, and what each person did on them and on the recent days. */
async function recentWork(asked: Asked): Promise<Pick<TeamFacts, 'workdays' | 'done'>> {
    const { now, day } = asked.clock;
    // The calendar holds the holidays from its start on, and the working days are behind today.
    const workdays = lastWorkdays(await businessCalendar(new Date(now.getTime() - LOOK_BACK * 86_400_000)), day);
    const done = new Map<string, Map<string, number>>();
    if (!canDo(asked.user, 'activities', 'list')) return { workdays, done };
    const from = [addDays(day, 1 - RECENT_DAYS), ...workdays].sort()[0];
    const found = await prisma.$queryRaw<{ owner: string; day: string; count: number }[]>(Prisma.sql`
        SELECT [r].[owner], [r].[day], COUNT(*) AS [count] FROM (${doneRows(asked, { from, to: day })}) AS [r] GROUP BY [r].[owner], [r].[day]`);
    for (const row of found) {
        for (const username of splitOwners(row.owner)) {
            const days = entryOf(done, username, () => new Map<string, number>());
            days.set(row.day, (days.get(row.day) ?? 0) + row.count);
        }
    }
    return { workdays, done };
}

/** Deals that are still open, by person. */
async function countOpenDeals({ user, owners }: Asked): Promise<Map<string, number>> {
    const groups = await prisma.opportunity.groupBy({
        by: ['assignedTo'],
        where: {
            isDeleted: false,
            salesStage: { notIn: [...CLOSED_SALES_STAGES] },
            AND: [buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'list'), owners ? { assignedTo: { in: owners } } : {}],
        },
        _count: { _all: true },
    });
    const deals = new Map<string, number>();
    for (const group of groups) for (const username of splitOwners(group.assignedTo)) deals.set(username, (deals.get(username) ?? 0) + group._count._all);
    return deals;
}

/** Tickets that are still open, by person. */
async function countTickets({ user, clock, owners }: Asked): Promise<Map<string, { open: number; late: number }>> {
    const tickets = await prisma.ticket.findMany({
        where: {
            isDeleted: false,
            ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] },
            AND: [ticketScopeWhere(user, 'list'), owners ? { assignedTo: { in: owners } } : {}],
        },
        select: { ...TICKET_ROW_SELECT, assignedTo: true },
    });
    return ticketLoad(tickets, clock.now, clock.timeZone);
}

/** Who may be listed: the picked people, else everyone but the group logins. Only active ones whose work the viewer sees in some module. */
async function loadTeamPeople({ owners, clock }: Asked, sees: TeamFacts['sees']): Promise<PersonDto[]> {
    const users = await prisma.user.findMany({ where: { isActive: true, ...(owners ? { username: { in: owners } } : { isGroupUser: false }) }, select: { username: true } });
    const usernames = users.map((user) => user.username).filter((username) => Object.values(sees).some((seesWork) => seesWork(username)));
    const { get } = await loadPeople(usernames, clock.day);
    return usernames.map(get);
}

/** Whether there is any record of the screen's modules that the viewer sees, whoever it belongs to. */
async function hasRecords(user: AuthUser): Promise<boolean> {
    const lists = (module: TeamModule) => canDo(user, module, 'list');
    const select = { id: true } as const;
    const found = await Promise.all([
        lists('opportunities') ? prisma.opportunity.findFirst({ where: { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'opportunities', 'list')] }, select }) : null,
        lists('leads') ? prisma.lead.findFirst({ where: { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'leads', 'list')] }, select }) : null,
        lists('activities') ? prisma.activity.findFirst({ where: { isDeleted: false, AND: [activityScopeWhere(user, 'list')] }, select }) : null,
        lists('tickets') ? prisma.ticket.findFirst({ where: { isDeleted: false, AND: [ticketScopeWhere(user, 'list')] }, select }) : null,
    ]);
    return found.some((record) => record !== null);
}

async function readTeam(asked: Asked, picked: ScreenPeriod | null): Promise<TeamScreenDto> {
    const { user, clock, owners } = asked;
    const period = picked ?? ALL_TIME;
    const lists = (module: TeamModule) => canDo(user, module, 'list');
    const sees = { opportunities: seesWorkOf(user, 'opportunities'), leads: seesWorkOf(user, 'leads'), activities: seesWorkOf(user, 'activities'), tickets: seesWorkOf(user, 'tickets') };
    const months = new Set(picked ? wholeMonths(picked.dto) : null);
    const thisMonth = clock.day.slice(0, 7);

    const [won, leads, activities, recent, overdue, openDeals, tickets, goals, people] = await Promise.all([
        lists('opportunities') ? countSet(wonRows(asked, period.reach), period) : null,
        lists('leads') ? countSet(leadRows(asked, period.reach), period) : null,
        lists('activities') ? countSet(doneRows(asked, period.reach), period) : null,
        recentWork(asked),
        OVERDUE_MODULES.some(lists) ? overdueCounts(asked) : null,
        lists('opportunities') ? countOpenDeals(asked) : new Map<string, number>(),
        lists('tickets') ? countTickets(asked) : new Map<string, { open: number; late: number }>(),
        // This month's too: whether activities are somebody's work now doesn't depend on the period.
        goalsOf(user, owners, [...new Set([...months, thisMonth])]),
        loadTeamPeople(asked, sees),
    ]);
    const team = teamFigures({
        day: clock.day,
        compared: period.dto.previous !== null,
        people,
        picked: owners !== null,
        sees,
        figures: { won, leads, activities },
        goals: goals.filter((goal) => months.has(goal.month)),
        activityGoals: new Set(goals.filter((goal) => goal.key === 'activities' && goal.month === thisMonth).map((goal) => goal.username)),
        ...recent,
        overdue,
        openDeals,
        tickets,
    });

    const counted = [team.won, team.leads, team.activities].some((figure) => figure !== null && (figure.value > 0 || (figure.previous ?? 0) > 0));
    return {
        asOf: clock.now.toISOString(),
        day: clock.day,
        empty: !counted && !team.overdue && !team.people.some(hasWork) && !(await hasRecords(user)),
        period: picked?.dto ?? null,
        narrowed: owners !== null,
        workdays: [...recent.workdays],
        ...team,
    };
}

/** The team over the picked period, as the viewer may see it. 403 for a role that lists none of its modules, or a person the viewer may not pick. */
export async function loadTeam(body: unknown, user: AuthUser, now = new Date()): Promise<TeamScreenDto> {
    const { people, period: picked } = screenSchema.parse(body ?? {});
    assertLists(user, 'opportunities', 'leads', 'activities', 'tickets');
    const asked = askedBy(user, people, now);
    const period = picked.preset === 'all' ? null : await askedPeriod(picked, asked.clock);
    // The same days can be compared with others: "Last month" with the month before, the viewer's own dates with as many days before them.
    return cachedScreen('team', asked, period ? [period.dto.from, period.dto.to, period.dto.previous] : 'all', () => readTeam(asked, period));
}

// ── The records behind the numbers ───────────────────────────────────────────

export const TEAM_SETS: Readonly<Record<'activities-done', RecordSet>> = {
    'activities-done': {
        modules: ['activities'],
        money: false,
        async list(asked) {
            // An owner is all these records are counted by. The database would only call another field an invalid column.
            const other = asked.where.find(({ field }) => field !== 'owner');
            if (other) throw HttpError.badRequest(`These records can’t be narrowed by ${other.field}.`);
            const { dto } = asked.period;
            // Only "all time" has begun and is compared with nothing.
            const covered = dto.previous === null && dto.from <= asked.clock.day ? EVER : dto;
            // A pressed working day may lie outside the period.
            const { count, amount, found } = await findRows(doneRows(asked, asked.days ?? covered), asked, 'newest');
            const rows = await presentRows(
                'activities',
                found.map((row) => row.id),
                asked.user,
                asked.clock,
            );
            return { count, amount, rows: rows.map((row) => withState(row, { state: 'done', tone: 'plain' })) };
        },
    },
};
