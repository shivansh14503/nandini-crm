import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { addDays, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { CONTRACT_EXPIRED_STATUS } from '../../activities/activity.calendar.js';
import { CLOSED_WON_STAGE } from '../../opportunities/opportunity.closedWon.js';
import { canDo } from '../../shared/accessControl.js';
import { col } from '../../shared/listQuery/criteriaSql.js';
import { BILLABLE_SALES_STAGES, CLOSED_WON } from '../../sub-opportunities/subOpportunity.billing.js';
import { splitOwners } from '../dashboard.filters.js';
import { askedBy, assertLists, cachedScreen, dayOfSql, daysOfOwn, lookedUp, mostRows, nowScreenSchema, seenSql, seesWorkOf, unnarrowed, type Asked } from './screen.context.js';
import { loadPeople, type People } from './screen.people.js';
import { addMoney, cutDays } from './screen.period.js';
import { presentRows, withState } from './screen.rows.js';
import { findRows, type FoundRow, type RecordSet, type SetAsked } from './screen.sets.js';
import type { CountAmountDto, DaysDto, RecordListDto, RecordRowDto, RenewalsScreenDto, RenewalWindowDto, RenewalWindowKey, UnbilledAge } from './screen.types.js';

/**
 * The Renewals screen: what money is about to slip, as things stand now. Contracts that ended in the last 90 days or
 * end in the next 90, what ends in each month of the year ahead, and the deals that can be billed and aren't, by how
 * long ago they were won.
 *
 * Contracts and deals to bill are one set each (`endingRows`, `unbilledRows`; screen.tally.ts says what a set is). The
 * tiles, the bars, the people and the lists are all read from them, and the records panel lists them (`RENEWALS_SETS`).
 *
 * A dashlet that asks for the contracts whose End Date falls in a time of its own gets all of those, also the ones further off
 * than 90 days: its time takes the place of the windows, and is the only one (`own`).
 */

/** The modules the screen counts. */
const MODULES = ['contracts', 'opportunities'] as const;

// ── Which days ───────────────────────────────────────────────────────────────

/** How many days after its End Date a contract is still worth asking about. */
const ENDED_DAYS = 90;
/** The last day of each window ahead, counted from today. */
const WINDOW_ENDS = [30, 60, 90] as const;

type Window = DaysDto & { key: RenewalWindowKey };

/** The windows in time order (pure): the days just behind, the next 30 days, the 30 after and the 30 after those. */
export function renewalDays(today: string): Window[] {
    const ahead = WINDOW_ENDS.map((last, i) => ({ key: `d${last}` as const, from: addDays(today, i === 0 ? 0 : WINDOW_ENDS[i - 1] + 1), to: addDays(today, last) }));
    return [{ key: 'ended', from: addDays(today, -ENDED_DAYS), to: addDays(today, -1) }, ...ahead];
}

/** The windows of an answer (pure): the days a dashlet asks for, else the usual ones. */
export function windowsFor(asked: Pick<Asked, 'records' | 'clock'>): Window[] {
    const own = daysOfOwn(asked, 'contracts', 'endDate');
    return own ? [{ key: 'own', ...own }] : renewalDays(asked.clock.day);
}

/** The days all of `windows` cover together. */
const reachOf = (windows: readonly Window[]): DaysDto => ({ from: windows[0].from, to: windows.at(-1)!.to });

/** Twelve months (pure): what is left of this one, then whole ones. */
export const monthsAhead = (today: string): DaysDto[] => cutDays({ from: today, to: addDays(`${Number(today.slice(0, 4)) + 1}-${today.slice(5, 7)}-01`, -1) }, 'month');

/** The first day that still belongs to an age (pure): won up to 7 days ago, up to 30. A deal won before both is `older`. */
export const agesFrom = (today: string): Record<'week' | 'month', string> => ({ week: addDays(today, -7), month: addDays(today, -30) });

const UNBILLED_AGES: readonly UnbilledAge[] = ['open', 'week', 'month', 'older'];

// ── The two sets ─────────────────────────────────────────────────────────────

/** Contracts whose End Date is one of `days`, the Expired ones left out, worth their Contract Value. A date has no time, so `[at]` is only there to sort by. */
export const endingRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [c].[id], CAST([c].[endDate] AS DATETIME2) AS [at], CONVERT(NVARCHAR(10), [c].[endDate], 23) AS [day], [c].[contractValue] AS [amount], [c].[assignedTo] AS [owner]
    FROM [dbo].[Contract] AS [c]
    WHERE [c].[isDeleted] = 0 AND [c].[status] <> ${CONTRACT_EXPIRED_STATUS} AND [c].[endDate] BETWEEN CAST(${days.from} AS DATE) AND CAST(${days.to} AS DATE)
        AND ${seenSql(asked, 'contracts', 'c')}`;

/** Sales Stages whose deals can be billed: won ones, and the stages that take sub-opportunities. */
const BILLED_STAGES = [...BILLABLE_SALES_STAGES, CLOSED_WON_STAGE];

/**
 * Deals that can be billed and aren't billed in full, each worth what is left of it. Billed follows the opportunity's own
 * Billing summary (subOpportunity.billing.ts): a deal with its own Invoice No is billed in full, so it is never in here;
 * any other is billed by the Grand Total of its Closed Won sub-opportunities, so one still In Process counts as not
 * billed. `[age]` counts business days from the day it was won.
 */
function unbilledRows(asked: Asked): Prisma.Sql {
    const { week, month } = agesFrom(asked.clock.day);
    const start = (day: string) => zonedStartOfDay(day, asked.clock.timeZone);
    return Prisma.sql`
        SELECT [o].[id], [o].[closedWonAt] AS [at], ${dayOfSql(col('o', 'closedWonAt'), asked.clock)} AS [day], [o].[grandTotal] - [billed].[amount] AS [amount], [o].[assignedTo] AS [owner],
            CASE WHEN [o].[salesStage] <> ${CLOSED_WON_STAGE} THEN 'open'
                WHEN [o].[closedWonAt] >= ${start(week)} THEN 'week'
                WHEN [o].[closedWonAt] >= ${start(month)} THEN 'month'
                ELSE 'older' END AS [age]
        FROM [dbo].[Opportunity] AS [o]
        CROSS APPLY (
            SELECT ISNULL(SUM([s].[grandTotal]), 0) AS [amount]
            FROM [dbo].[SubOpportunity] AS [s]
            WHERE [s].[opportunityId] = [o].[id] AND [s].[isDeleted] = 0 AND [s].[status] = ${CLOSED_WON}
        ) AS [billed]
        WHERE [o].[isDeleted] = 0 AND [o].[salesStage] IN (${Prisma.join(BILLED_STAGES)}) AND LTRIM(RTRIM(ISNULL([o].[invoiceNo], ''))) = ''
            AND [o].[grandTotal] > [billed].[amount] AND ${seenSql(asked, 'opportunities', 'o')}`;
}

// ── Adding up ────────────────────────────────────────────────────────────────

/** Records counted together: they have the same owner (Assigned To as stored) and the same End Date or age. */
interface OwnedGroup extends CountAmountDto {
    owner: string;
}
export interface EndingGroup extends OwnedGroup {
    /** Their End Date. */
    day: string;
    /** How many of them have no Contract Value. */
    unvalued: number;
}
export interface UnbilledGroup extends OwnedGroup {
    age: UnbilledAge;
}

const NOTHING: CountAmountDto = { count: 0, amount: 0 };
const totalOf = (groups: readonly CountAmountDto[]): CountAmountDto => ({
    count: groups.reduce((sum, group) => sum + group.count, 0),
    amount: groups.reduce((sum, group) => addMoney(sum, group.amount), 0),
});

const endingOn = (groups: readonly EndingGroup[], { from, to }: DaysDto): EndingGroup[] => groups.filter(({ day }) => day >= from && day <= to);

/** What ended and what ends in each of `windows` (pure). */
export const windowsOf = (groups: readonly EndingGroup[], windows: readonly Window[]): RenewalWindowDto[] =>
    windows.map((window) => {
        const held = endingOn(groups, window);
        return { ...window, ...totalOf(held), unvalued: held.reduce((sum, group) => sum + group.unvalued, 0) };
    });

/** What ends in each of the next twelve months (pure). */
export const monthsOf = (groups: readonly EndingGroup[], today: string): (DaysDto & CountAmountDto)[] => monthsAhead(today).map((month) => ({ ...month, ...totalOf(endingOn(groups, month)) }));

/** What is left to bill by age, an age without a deal too (pure). */
export const agesOf = (groups: readonly UnbilledGroup[]): (CountAmountDto & { key: UnbilledAge })[] =>
    UNBILLED_AGES.map((key) => ({ key, ...totalOf(groups.filter(({ age }) => age === key)) }));

/** By username in lower case, a shared record counted for each of its owners; '' = nobody's. Of anyone `inFull` leaves out nothing is counted. */
function perOwner(groups: readonly OwnedGroup[], inFull: (username: string) => boolean): Map<string, CountAmountDto> {
    const owners = new Map<string, CountAmountDto>();
    for (const group of groups) {
        const names = splitOwners(group.owner);
        for (const name of names.length ? names.filter(inFull) : ['']) owners.set(name, totalOf([owners.get(name) ?? NOTHING, group]));
    }
    return owners;
}

type PersonRow = RenewalsScreenDto['people'][number];

/**
 * Whose the contracts and the amounts to bill are (pure): the most money first, what nobody has last. `inFull` tells whose
 * work the viewer sees in full: of a colleague they may see a contract or two, which would read as all that colleague has.
 */
export function peopleOf(ending: readonly OwnedGroup[], unbilled: readonly OwnedGroup[], get: People['get'], inFull: Record<(typeof MODULES)[number], (username: string) => boolean>): PersonRow[] {
    const [endingBy, unbilledBy] = [perOwner(ending, inFull.contracts), perOwner(unbilled, inFull.opportunities)];
    const worth = (row: PersonRow) => addMoney(row.ending.amount, row.unbilled.amount);
    const text = ({ person }: PersonRow) => (person ? `${person.name} ${person.username}` : '');
    return [...new Set([...endingBy.keys(), ...unbilledBy.keys()])]
        .map((name): PersonRow => ({ person: name ? get(name) : null, ending: endingBy.get(name) ?? NOTHING, unbilled: unbilledBy.get(name) ?? NOTHING }))
        .sort((a, b) => Number(a.person === null) - Number(b.person === null) || worth(b) - worth(a) || text(a).localeCompare(text(b)));
}

// ── Rows ─────────────────────────────────────────────────────────────────────

type Found = Pick<FoundRow, 'day' | 'amount'>;
type Standing = Pick<RecordRowDto, 'state' | 'tone' | 'day' | 'amount'>;

/** A contract by its End Date (pure): over, close while it is in the first window, or still some way off. */
export function contractStands({ day, amount }: Found, today: string): Standing {
    if (day && day < today) return { state: 'ended', tone: 'bad', day, amount };
    return { state: 'ends', tone: day && day <= addDays(today, WINDOW_ENDS[0]) ? 'warn' : 'plain', day, amount };
}

/** A deal to bill by the day it was won (pure): a problem once that is over 30 days ago. No day = not closed yet. */
export const dealStands = ({ day, amount }: Found, today: string): Standing => ({ state: 'unbilled', tone: day && day < agesFrom(today).month ? 'warn' : 'plain', day, amount });

/** Records of a set as rows, in the set's order. */
async function present(module: (typeof MODULES)[number], found: readonly FoundRow[], asked: Asked): Promise<RecordRowDto[]> {
    const stands = module === 'contracts' ? contractStands : dealStands;
    const byId = new Map(found.map((row) => [row.id, stands(row, asked.clock.day)]));
    return (await presentRows(module, [...byId.keys()], asked)).map((row) => withState(row, byId.get(row.id)!));
}

/** Rows a list holds of each window and of each age, so it can be filtered to any of them, until a dashlet asks for more; the records panel has the rest. */
const ROWS_OF_EACH = 8;
/** As `findRows` orders the panel: `oldest` and `largest`. */
const BY_END_DATE = Prisma.sql`[r].[at], [r].[id]`;
const LARGEST_FIRST = Prisma.sql`[r].[amount] DESC, [r].[id]`;

/** The first `most` rows of each part of a set, all of them in the set's order. */
async function firstOfEach(rows: Prisma.Sql, part: Prisma.Sql, order: Prisma.Sql, most: number): Promise<FoundRow[]> {
    const found = await prisma.$queryRaw<(Omit<FoundRow, 'amount'> & { amount: Prisma.Decimal | null })[]>(Prisma.sql`
        SELECT [r].[id], [r].[at], [r].[day], [r].[amount]
        FROM (SELECT [r].*, ROW_NUMBER() OVER (PARTITION BY ${part} ORDER BY ${order}) AS [place] FROM (${rows}) AS [r]) AS [r]
        WHERE [r].[place] <= ${most}
        ORDER BY ${order}`);
    return found.map((row) => ({ ...row, amount: row.amount === null ? null : Number(row.amount) }));
}

// ── The screen ───────────────────────────────────────────────────────────────

/** The contracts of the windows and of the year ahead by End Date and owner, and the first of each window. */
async function readContracts(asked: Asked, windows: readonly Window[], most: number): Promise<{ groups: EndingGroup[]; rows: RecordRowDto[] }> {
    const reach = reachOf(windows);
    const year = reachOf(monthsAhead(asked.clock.day).map((month) => ({ key: 'own', ...month })));
    const window = Prisma.sql`CASE ${Prisma.join(
        windows.map(({ key, to }) => Prisma.sql`WHEN [r].[day] <= ${to} THEN ${key}`),
        ' ',
    )} END`;
    const [counted, first] = await Promise.all([
        prisma.$queryRaw<{ day: string; owner: string; count: number; valued: number; amount: Prisma.Decimal | null }[]>(Prisma.sql`
            SELECT [r].[day], [r].[owner], COUNT(*) AS [count], COUNT([r].[amount]) AS [valued], SUM([r].[amount]) AS [amount]
            FROM (${endingRows(asked, { from: reach.from < year.from ? reach.from : year.from, to: reach.to > year.to ? reach.to : year.to })}) AS [r]
            GROUP BY [r].[day], [r].[owner]`),
        firstOfEach(endingRows(asked, reach), window, BY_END_DATE, most),
    ]);
    return {
        groups: counted.map(({ day, owner, count, valued, amount }) => ({ day, owner, count, unvalued: count - valued, amount: Number(amount ?? 0) })),
        rows: await present('contracts', first, asked),
    };
}

/** The deals to bill by age and owner, and the largest of each age. */
async function readUnbilled(asked: Asked, most: number): Promise<{ groups: UnbilledGroup[]; rows: RecordRowDto[] }> {
    const [counted, first] = await Promise.all([
        prisma.$queryRaw<{ age: UnbilledAge; owner: string; count: number; amount: Prisma.Decimal }[]>(Prisma.sql`
            SELECT [r].[age], [r].[owner], COUNT(*) AS [count], SUM([r].[amount]) AS [amount]
            FROM (${unbilledRows(asked)}) AS [r]
            GROUP BY [r].[age], [r].[owner]`),
        firstOfEach(unbilledRows(asked), col('r', 'age'), LARGEST_FIRST, most),
    ]);
    return { groups: counted.map((group) => ({ ...group, amount: Number(group.amount) })), rows: await present('opportunities', first, asked) };
}

/** The viewer lists a contract or a deal at all, whoever's it is and however it stands. */
async function listsAny(asked: Asked): Promise<boolean> {
    const everyone = unnarrowed(asked);
    const [{ found }] = await prisma.$queryRaw<{ found: number }[]>(Prisma.sql`
        SELECT CASE WHEN EXISTS (SELECT 1 FROM [dbo].[Contract] AS [c] WHERE [c].[isDeleted] = 0 AND ${seenSql(everyone, 'contracts', 'c')})
            OR EXISTS (SELECT 1 FROM [dbo].[Opportunity] AS [o] WHERE [o].[isDeleted] = 0 AND ${seenSql(everyone, 'opportunities', 'o')}) THEN 1 ELSE 0 END AS [found]`);
    return found === 1;
}

async function readRenewals(asked: Asked, most: number): Promise<RenewalsScreenDto> {
    const { user, clock, owners } = asked;
    const windows = windowsFor(asked);
    const [contracts, deals] = await Promise.all([canDo(user, 'contracts', 'list') ? readContracts(asked, windows, most) : null, canDo(user, 'opportunities', 'list') ? readUnbilled(asked, most) : null]);
    const ending = endingOn(contracts?.groups ?? [], reachOf(windows));
    const unbilled = deals?.groups ?? [];
    const { get } = await loadPeople(
        [...ending, ...unbilled].map(({ owner }) => owner),
        clock.day,
    );
    return {
        asOf: clock.now.toISOString(),
        day: clock.day,
        empty: !contracts?.groups.length && !unbilled.length && !(await listsAny(asked)),
        narrowed: owners !== null,
        contracts: contracts && { windows: windowsOf(contracts.groups, windows), rows: contracts.rows, months: monthsOf(contracts.groups, clock.day) },
        unbilled: deals && { ...totalOf(unbilled), ages: agesOf(unbilled), rows: deals.rows },
        people: peopleOf(ending, unbilled, get, { contracts: seesWorkOf(user, 'contracts'), opportunities: seesWorkOf(user, 'opportunities') }),
    };
}

/** What is about to slip among the page's people, as the user may see it. 403 for a role that lists neither contracts nor opportunities, or a person the user may not pick. */
export async function loadRenewals(body: unknown, user: AuthUser, now = new Date()): Promise<RenewalsScreenDto> {
    const { people, rows, ...rest } = nowScreenSchema.parse(body ?? {});
    assertLists(user, ...MODULES);
    const asked = await askedBy(user, people, now, { ...rest, modules: MODULES });
    const most = mostRows(ROWS_OF_EACH, rows);
    return cachedScreen('renewals', asked, most, async () => readRenewals(await lookedUp(asked), most));
}

// ── The records behind the numbers ───────────────────────────────────────────

async function listContracts(asked: SetAsked, days: DaysDto): Promise<RecordListDto> {
    const { count, amount, found } = await findRows(endingRows(asked, days), asked, 'oldest');
    return { count, amount, rows: await present('contracts', found, asked) };
}

/** `ending-contracts` lists any days pressed, not only those of the windows: a month of the year chart, or all four windows of one person. Without any it lists those still to end, or a dashlet's own days. */
export const RENEWALS_SETS: Record<'ended-contracts' | 'ending-contracts' | 'unbilled-deals', RecordSet> = {
    'ended-contracts': { modules: ['contracts'], money: true, fields: ['owner'], list: (asked) => listContracts(asked, renewalDays(asked.clock.day)[0]) },
    'ending-contracts': { modules: ['contracts'], money: true, fields: ['owner'], list: (asked) => listContracts(asked, asked.days ?? daysOfOwn(asked, 'contracts', 'endDate') ?? { from: asked.clock.day, to: reachOf(renewalDays(asked.clock.day)).to }) },
    'unbilled-deals': {
        modules: ['opportunities'],
        money: true,
        fields: ['owner', 'age'],
        async list(asked) {
            const { count, amount, found } = await findRows(unbilledRows(asked), asked, 'largest');
            return { count, amount, rows: await present('opportunities', found, asked) };
        },
    },
};
