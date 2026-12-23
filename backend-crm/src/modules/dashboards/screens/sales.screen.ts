import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import type { AuthUser } from '../../../types/user.types.js';
import { HttpError } from '../../../utils/httpError.js';
import { parseStringArray } from '../../../utils/mappers.js';
import { addDays } from '../../../utils/zonedTime.js';
import { NOTE_TYPE, PLANNED_STATUS } from '../../activities/activity.schedule.js';
import { CLOSED_SALES_STAGES } from '../../opportunities/opportunity.validator.js';
import { rupeeFactorSql } from '../../quotations/quotation.listQuery.js';
import { closedQuoteStages, loadQuoteStageConfig } from '../../quotations/quotation.stageRules.js';
import { canDo } from '../../shared/accessControl.js';
import { col } from '../../shared/listQuery/criteriaSql.js';
import { accessScopeSql } from '../../shared/listQuery/listQuery.js';
import { dayTextSql, utcOffsetMinutes } from '../../shared/listQuery/reportSql.js';
import { QUIET_DAYS } from '../dashboard.attention.js';
import { askedBy, askedPeriod, assertLists, cachedScreen, labelsOf, loadConfigs, onDaysSql, optionsOf, screenSchema, seenSql, seesWorkOf, type Asked, type Clock } from './screen.context.js';
import * as facts from './screen.facts.js';
import { goalsOf, goalStanding, type ActualOf } from './screen.goals.js';
import { loadPeople } from './screen.people.js';
import { addMoney, figureOf, seriesOf, wholeMonths, type ScreenPeriod } from './screen.period.js';
import { presentRows, withState } from './screen.rows.js';
import { findRows, holdsSql, type FoundRow, type RecordSet, type SetAsked, type SetOrder } from './screen.sets.js';
import { byOwner, firstDayOf, rankRows, splitOwners, tally, tallyCategories, type Groups, type Split, type Tally } from './screen.tally.js';
import type {
    CountAmountDto,
    DaysDto,
    GoalDto,
    PersonDto,
    PipelineStageDto,
    RecordField,
    RecordListDto,
    RecordRowDto,
    SalesMetricDto,
    SalesMetricKey,
    SalesScreenDto,
} from './screen.types.js';

/**
 * The Sales screen: are we on track, and what is driving it? What was won in the page's period and which leads,
 * opportunities and quotations came in, day by day and by source, person and category; the open pipeline stage by stage;
 * and what needs a push now: the deals that went quiet and the quotations about to expire.
 *
 * Every number is counted from one of the sets below (screen.tally.ts says what a set is), and the records panel lists
 * those same sets (`SALES_SETS`).
 */

/** Rows of a breakdown at most, and of the two lists of what needs a push; the records panel has the rest. */
const MOST_ROWS = 50;
const FIRST_ROWS = 8;
/** How many days ahead a quotation's Valid Until is close, and how many days behind it is still worth a call. */
const EXPIRING_DAYS = 7;
/** Where "all time" starts looking. The records panel starts it here too (screen.records.ts), so both know the same records. */
const EVER = '2000-01-01';

// ── The sets ─────────────────────────────────────────────────────────────────

/**
 * The business day of a moment, in place of `dayOfSql` (screen.context.ts). That one asks for the zone's offset at the
 * second it runs, and `utcOffsetMinutes` answers a minute too few in the second half of every minute: whatever happened at
 * midnight then falls on the day before. Deals created as won are such: they were won at the start of their Invoice Date.
 * Asked at a whole minute the offset is right. Once `dayOfSql` does that too, this and `redated` can go.
 */
const dayOf = (moment: Prisma.Sql, { now, timeZone }: Clock): Prisma.Sql => dayTextSql(moment, 'timestamp', utcOffsetMinutes(timeZone, new Date(Math.floor(now.getTime() / 60_000) * 60_000)));

/** A set of screen.facts.ts with its days from `dayOf`. */
const redated = (rows: Prisma.Sql, { clock }: Asked): Prisma.Sql => Prisma.sql`
    SELECT [f].[id], [f].[at], ${dayOf(col('f', 'at'), clock)} AS [day], [f].[amount], [f].[owner], [f].[source], [f].[categories] FROM (${rows}) AS [f]`;
const wonRows = (asked: Asked, days: DaysDto): Prisma.Sql => redated(facts.wonRows(asked, days), asked);
const leadRows = (asked: Asked, days: DaysDto): Prisma.Sql => redated(facts.leadRows(asked, days), asked);

/** What an opportunity is worth in a set, and what it can be broken down by. */
const DEAL = Prisma.sql`[o].[grandTotal] AS [amount], [o].[assignedTo] AS [owner], [o].[leadSource] AS [source], [o].[productCategoryJson] AS [categories], LTRIM(RTRIM([o].[salesStage])) AS [stage]`;
const OPEN = Prisma.sql`[o].[isDeleted] = 0 AND [o].[salesStage] NOT IN (${Prisma.join([...CLOSED_SALES_STAGES])})`;

/** Opportunities created on `days`. */
const dealRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [o].[id], [o].[createdAt] AS [at], ${dayOf(col('o', 'createdAt'), asked.clock)} AS [day], ${DEAL}
    FROM [dbo].[Opportunity] AS [o]
    WHERE [o].[isDeleted] = 0 AND ${onDaysSql(col('o', 'createdAt'), days, asked.clock)} AND ${seenSql(asked, 'opportunities', 'o')}`;

/** The deals open now, whatever the period: they go by no day. */
const openRows = (asked: Asked): Prisma.Sql => Prisma.sql`
    SELECT [o].[id], CAST(NULL AS DATETIME2) AS [at], CAST(NULL AS NVARCHAR(10)) AS [day], ${DEAL}
    FROM [dbo].[Opportunity] AS [o]
    WHERE ${OPEN} AND ${seenSql(asked, 'opportunities', 'o')}`;

/**
 * The open deals that went quiet, `[at]` the moment they were last touched. The rule is `quietDealsSql` of
 * dashboard.attention.ts word for word (that query reads only its own first rows, so it can't be counted by stage): no
 * change, activity or email for `QUIET_DAYS`, and nothing planned. One with a follow-up date isn't quiet: once the date
 * passes it is a missed follow-up.
 */
function quietRows(asked: Asked): Prisma.Sql {
    const cutoff = new Date(asked.clock.now.getTime() - QUIET_DAYS * 86_400_000);
    const ofDeal = (alias: string, module: string, id: string) => Prisma.sql`${col(alias, module)} = ${'opportunities'} AND ${col(alias, id)} = [o].[id]`;
    return Prisma.sql`
        SELECT [o].[id], [t].[touchedAt] AS [at], ${dayOf(col('t', 'touchedAt'), asked.clock)} AS [day], ${DEAL}
        FROM [dbo].[Opportunity] AS [o]
        CROSS APPLY (
            SELECT MAX([v].[at]) AS [touchedAt]
            FROM (VALUES
                ([o].[updatedAt]),
                ((SELECT MAX([a].[updatedAt]) FROM [dbo].[Activity] AS [a] WHERE ${ofDeal('a', 'relatedModule', 'relatedId')} AND [a].[isDeleted] = 0)),
                ((SELECT MAX([e].[createdAt]) FROM [dbo].[RecordEmail] AS [e] WHERE ${ofDeal('e', 'module', 'recordId')}))
            ) AS [v]([at])
        ) AS [t]
        WHERE ${OPEN} AND [o].[updatedAt] < ${cutoff} AND [o].[nextFollowupDate] IS NULL AND [t].[touchedAt] < ${cutoff}
            AND ${seenSql(asked, 'opportunities', 'o')}
            AND NOT EXISTS (
                SELECT 1 FROM [dbo].[Activity] AS [p]
                WHERE ${ofDeal('p', 'relatedModule', 'relatedId')} AND [p].[isDeleted] = 0 AND [p].[status] = ${PLANNED_STATUS} AND [p].[followupType] <> ${NOTE_TYPE}
            )`;
}

/** A quotation's Grand Total in rupees, as `rupeesOf` gives it on a row: nothing for another currency saved without a rate. */
const QUOTE_RUPEES = Prisma.sql`ISNULL(CAST([q].[grandTotal] * ${rupeeFactorSql} AS DECIMAL(18, 2)), 0)`;

/**
 * Quotations made on `days`. A revision is the same offer once more, so only the first version counts. The source is its
 * opportunity's: not set without one, and when the viewer doesn't list that opportunity.
 */
const quoteRows = (asked: Asked, days: DaysDto): Prisma.Sql => Prisma.sql`
    SELECT [q].[id], [q].[createdAt] AS [at], ${dayOf(col('q', 'createdAt'), asked.clock)} AS [day], ${QUOTE_RUPEES} AS [amount],
        [q].[assignedTo] AS [owner], [d].[leadSource] AS [source], [q].[productCategoryJson] AS [categories]
    FROM [dbo].[Quotation] AS [q]
    LEFT JOIN [dbo].[Opportunity] AS [d] ON [d].[id] = [q].[opportunityId] AND [d].[isDeleted] = 0 AND ${accessScopeSql(asked.user, 'opportunities', 'd', 'list')}
    WHERE [q].[isDeleted] = 0 AND [q].[revisionOfId] IS NULL AND ${onDaysSql(col('q', 'createdAt'), days, asked.clock)} AND ${seenSql(asked, 'quotations', 'q')}`;

/**
 * Open quotations whose Valid Until is close or just behind, unless their deal is closed already. Which stages end a
 * quotation is the admin's (their rule, not their name). Revisions count here: the version a customer holds is one of
 * them, and the one it replaced isn't open any more. A date has no time, so `[at]` is only there to sort by.
 */
async function expiringRows(asked: Asked): Promise<Prisma.Sql> {
    const closed = closedQuoteStages(await loadQuoteStageConfig(prisma));
    const { day } = asked.clock;
    return Prisma.sql`
        SELECT [q].[id], CAST([q].[validUntil] AS DATETIME2) AS [at], CONVERT(NVARCHAR(10), [q].[validUntil], 23) AS [day], ${QUOTE_RUPEES} AS [amount],
            [q].[assignedTo] AS [owner], [q].[productCategoryJson] AS [categories]
        FROM [dbo].[Quotation] AS [q]
        WHERE [q].[isDeleted] = 0 AND ${closed.length ? Prisma.sql`[q].[quoteStage] NOT IN (${Prisma.join(closed)})` : Prisma.sql`1 = 1`}
            AND [q].[validUntil] BETWEEN CAST(${addDays(day, -EXPIRING_DAYS)} AS DATE) AND CAST(${addDays(day, EXPIRING_DAYS)} AS DATE)
            AND NOT EXISTS (
                SELECT 1 FROM [dbo].[Opportunity] AS [d]
                WHERE [d].[id] = [q].[opportunityId] AND [d].[isDeleted] = 0 AND [d].[salesStage] IN (${Prisma.join([...CLOSED_SALES_STAGES])})
            )
            AND ${seenSql(asked, 'quotations', 'q')}`;
}

// ── A won deal's categories ──────────────────────────────────────────────────

/** One category of a won deal ('' = not set), and how much of the deal's value belongs to it. */
export interface CategoryPart {
    category: string;
    /** Null when the deal names the category and has no line item in it. */
    amount: number | null;
}

/** One line item: its product's category, none for a typed product. */
export interface CategoryLine {
    category: string | null;
    taxable: number;
}

/**
 * A deal's value split over the categories of its line items by their taxable amounts, the largest part first (pure). A
 * line without a category isn't set, lines that add up to nothing share equally, and a deal without lines isn't set at
 * all. The parts are whole paise and add up to the value: the largest takes what the rounding leaves.
 */
export function splitValue(value: number, lines: readonly CategoryLine[]): { category: string; amount: number }[] {
    if (lines.length === 0) return [{ category: '', amount: value }];
    const equally = lines.reduce((sum, line) => addMoney(sum, line.taxable), 0) <= 0;
    const weights = new Map<string, { category: string; weight: number }>();
    for (const line of lines) {
        const category = (line.category ?? '').trim();
        const held = weights.get(category.toLowerCase()) ?? { category, weight: 0 };
        held.weight = addMoney(held.weight, equally ? 1 : line.taxable);
        weights.set(category.toLowerCase(), held);
    }
    const total = [...weights.values()].reduce((sum, { weight }) => addMoney(sum, weight), 0);
    const parts = [...weights.values()]
        .sort((a, b) => b.weight - a.weight || (a.category < b.category ? -1 : 1))
        .map(({ category, weight }) => ({ category, amount: Math.round((value * 100 * weight) / total) / 100 }));
    const given = parts.reduce((sum, { amount }) => addMoney(sum, amount), 0);
    parts[0].amount = addMoney(parts[0].amount, addMoney(value, -given));
    return parts;
}

/** The categories a won deal counts in (pure): those its value is split over, then those it only names (`named`). */
export function categoriesOf(value: number, lines: readonly CategoryLine[], named: readonly string[]): CategoryPart[] {
    const parts: CategoryPart[] = splitValue(value, lines);
    for (const name of named) {
        const category = name.trim();
        if (category && !parts.some((part) => part.category.toLowerCase() === category.toLowerCase())) parts.push({ category, amount: null });
    }
    return parts;
}

interface WonDeal {
    id: string;
    at: Date;
    parts: CategoryPart[];
}

/** A won deal with one of its line items; a deal without any has one row, with no `line`. */
interface LineRow {
    id: string;
    at: Date;
    amount: Prisma.Decimal;
    categories: string | null;
    line: string | null;
    category: string | null;
    taxable: Prisma.Decimal | null;
}

/** The won deals of a set with their categories. */
async function dealsWithCategories(rows: Prisma.Sql): Promise<WonDeal[]> {
    const found = await prisma.$queryRaw<LineRow[]>(Prisma.sql`
        SELECT [r].[id], [r].[at], [r].[amount], [r].[categories], [i].[id] AS [line], [p].[productCategory] AS [category], [i].[taxableAmount] AS [taxable]
        FROM (${rows}) AS [r]
        LEFT JOIN [dbo].[OpportunityLineItem] AS [i] ON [i].[opportunityId] = [r].[id]
        LEFT JOIN [dbo].[Product] AS [p] ON [p].[id] = [i].[productId]
        ORDER BY [r].[id], [i].[sortOrder], [i].[id]`);
    const deals = new Map<string, { row: LineRow; lines: CategoryLine[] }>();
    for (const row of found) {
        const deal = deals.get(row.id) ?? { row, lines: [] };
        if (row.line) deal.lines.push({ category: row.category, taxable: Number(row.taxable ?? 0) });
        deals.set(row.id, deal);
    }
    return [...deals.values()].map(({ row, lines }) => ({ id: row.id, at: row.at, parts: categoriesOf(Number(row.amount), lines, parseStringArray(row.categories)) }));
}

/**
 * Won deals added up by category (pure), a deal once in each of its own. `named` counts the categories a deal only names
 * too: they are part of how many deals were won, and none of what they brought in.
 */
export function groupByCategory(deals: Readonly<Record<keyof Split, readonly Pick<WonDeal, 'parts'>[]>>, named: boolean): Groups {
    const groups: Groups = new Map();
    for (const side of ['now', 'before'] as const) {
        for (const { category, amount } of deals[side].flatMap((deal) => deal.parts)) {
            if (amount === null && !named) continue;
            const split = groups.get(category) ?? { now: { count: 0, amount: 0 }, before: { count: 0, amount: 0 } };
            split[side].count += 1;
            split[side].amount = addMoney(split[side].amount, amount ?? 0);
            groups.set(category, split);
        }
    }
    return groups;
}

// ── The figures ──────────────────────────────────────────────────────────────

/** A set counted for its tile and the breakdowns below it. */
interface Counted {
    tally: Tally<'owner' | 'source'>;
    categories: Groups;
}

const FIELDS = ['owner', 'source'] as const;

async function count(rows: Prisma.Sql, period: ScreenPeriod): Promise<Counted> {
    const [counted, categories] = await Promise.all([tally(rows, period, FIELDS), tallyCategories(rows, period)]);
    return { tally: counted, categories };
}

/**
 * The deals won, for two tiles: what they brought in (`won`) and how many they are (`deals`). Both take their categories
 * from one reading of the deals. A row of either opens the same records, so it has to mean the same deals: a deal with
 * value outside any category is in "Not set" by number too, though it may name a category for the rest.
 */
async function countWon(asked: Asked, period: ScreenPeriod): Promise<{ won: Counted; deals: Counted }> {
    const { previous } = period.dto;
    const [counted, now, before] = await Promise.all([
        tally(wonRows(asked, period.reach), period, FIELDS),
        dealsWithCategories(wonRows(asked, period.dto)),
        previous ? dealsWithCategories(wonRows(asked, previous)) : [],
    ]);
    return { won: { tally: counted, categories: groupByCategory({ now, before }, false) }, deals: { tally: counted, categories: groupByCategory({ now, before }, true) } };
}

/**
 * A figure's people (pure): those whose work the viewer sees in full, and '' for nobody. Of any other colleague the viewer
 * sees a record or two, such as one they created, and that would read as the colleague's whole work. The tile still
 * counts those records.
 */
export const peopleInFull = (groups: Groups, inFull: (username: string) => boolean): Groups => new Map([...byOwner(groups)].filter(([username]) => username === '' || inFull(username)));

// ── The goal ─────────────────────────────────────────────────────────────────

/** What each person won in each month (pure). A deal several people share counts for each of them, as goals always count. */
export function actualsOf(rows: readonly { owner: string | null; month: string; amount: number }[]): ActualOf {
    const won = new Map<string, number>();
    const keyOf = (username: string, month: string) => `${username.trim().toLowerCase()}|${month}`;
    for (const { owner, month, amount } of rows) {
        for (const name of splitOwners(owner)) won.set(keyOf(name, month), addMoney(won.get(keyOf(name, month)) ?? 0, amount));
    }
    return (username, month) => won.get(keyOf(username, month)) ?? 0;
}

/** The people's won goals for `months` together; null when nobody in view has one. */
async function readGoal(asked: Asked, period: ScreenPeriod, months: readonly string[]): Promise<GoalDto | null> {
    const goals = (await goalsOf(asked.user, asked.owners, months)).filter((goal) => goal.key === 'won');
    if (goals.length === 0) return null;
    const rows = await prisma.$queryRaw<{ owner: string | null; month: string; amount: Prisma.Decimal }[]>(Prisma.sql`
        SELECT [s].[owner], [s].[month], SUM([s].[amount]) AS [amount]
        FROM (SELECT [r].[owner], LEFT([r].[day], 7) AS [month], [r].[amount] FROM (${wonRows(asked, period.dto)}) AS [r]) AS [s]
        GROUP BY [s].[owner], [s].[month]`);
    return goalStanding(goals, actualsOf(rows.map((row) => ({ ...row, amount: Number(row.amount) }))), asked.clock.day);
}

// ── The pipeline ─────────────────────────────────────────────────────────────

export interface StageCount extends CountAmountDto {
    stage: string;
}

interface StageOption {
    value: string;
    label: string;
    sortOrder: number;
    isActive: boolean;
}

const stageKey = (stage: string) => stage.trim().toLowerCase();
const CLOSED: ReadonlySet<string> = new Set(CLOSED_SALES_STAGES.map(stageKey));

/**
 * The open deals stage by stage (pure): every active stage of the dropdown that doesn't close a deal, in the admin's order
 * and with none too, then the stages deals still hold though the dropdown lost them, by name. So the stages always add up
 * to all open deals. `quiet` are the deals of `open` that went quiet.
 */
export function stagesOf(options: readonly StageOption[], open: readonly StageCount[], quiet: readonly StageCount[], labelOf: (stage: string) => string): PipelineStageDto[] {
    const figureIn = (rows: readonly StageCount[]) => {
        const byStage = new Map(rows.map((row) => [stageKey(row.stage), row]));
        return (stage: string): CountAmountDto => ({ count: byStage.get(stageKey(stage))?.count ?? 0, amount: byStage.get(stageKey(stage))?.amount ?? 0 });
    };
    const [openIn, quietIn] = [figureIn(open), figureIn(quiet)];
    const offered = options.filter((option) => option.isActive && !CLOSED.has(stageKey(option.value))).sort((a, b) => a.sortOrder - b.sortOrder);
    const listed = new Set(offered.map((option) => stageKey(option.value)));
    const lost = open
        .filter(({ stage }) => !listed.has(stageKey(stage)))
        .map(({ stage }) => ({ value: stage.trim(), label: labelOf(stage) || 'Not set' }))
        .sort((a, b) => a.label.localeCompare(b.label) || (a.value < b.value ? -1 : 1));
    return [...offered, ...lost].map(({ value, label }) => ({ key: value, label, ...openIn(value), quiet: quietIn(value) }));
}

/** A set of open deals by Sales Stage. */
async function countStages(rows: Prisma.Sql): Promise<StageCount[]> {
    const found = await prisma.$queryRaw<{ stage: string; count: number; amount: Prisma.Decimal | null }[]>(Prisma.sql`
        SELECT [r].[stage], COUNT(*) AS [count], SUM([r].[amount]) AS [amount] FROM (${rows}) AS [r] GROUP BY [r].[stage]`);
    return found.map((row) => ({ ...row, amount: Number(row.amount ?? 0) }));
}

// ── The records behind the numbers ───────────────────────────────────────────

type Found = Awaited<ReturnType<typeof findRows>>;
type Standing = Parameters<typeof withState>[1];
type SalesModule = 'leads' | 'opportunities' | 'quotations';

/** A record that only shows when it came in or was won, and one that shows no date at all. */
const atItsMoment = ({ at }: FoundRow): Standing => ({ state: null, tone: 'plain', at: at?.toISOString() ?? null });
const asItIs = (): Standing => ({ state: null, tone: 'plain' });
const untouched = ({ day }: FoundRow): Standing => ({ state: 'quiet', tone: 'warn', day });

/** A quotation by its Valid Until (pure): about to expire up to the day itself, lapsed after it. */
export const quoteStands = ({ day }: Pick<FoundRow, 'day'>, today: string): Standing => (day !== null && day < today ? { state: 'lapsed', tone: 'bad', day } : { state: 'expires', tone: 'warn', day });

/** What was found as rows, each worth what it was counted with: the rows of a list add up to its own total. */
async function present(module: SalesModule, { count, amount, found }: Found, { user, clock }: Asked, stands: (row: FoundRow, today: string) => Standing): Promise<RecordListDto> {
    const byId = new Map(found.map((row) => [row.id, row]));
    const rows = await presentRows(module, [...byId.keys()], user, clock);
    return { count, amount, rows: rows.map((row): RecordRowDto => withState(row, { ...stands(byId.get(row.id)!, clock.day), amount: byId.get(row.id)!.amount })) };
}

/** Refuses a field the records of a set don't have: the database would only call it an invalid column. */
function assertFields(where: SetAsked['where'], fields: readonly RecordField[]): void {
    const other = where.find(({ field }) => !fields.includes(field));
    if (other) throw HttpError.badRequest(`These records can’t be narrowed by ${other.field}.`);
}

/** A set listed from its SELECT. */
const listed = (
    module: SalesModule,
    fields: readonly RecordField[],
    order: SetOrder,
    rowsOf: (asked: SetAsked) => Prisma.Sql | Promise<Prisma.Sql>,
    stands: (row: FoundRow, today: string) => Standing,
): RecordSet => ({
    modules: [module],
    money: module !== 'leads',
    async list(asked) {
        assertFields(asked.where, fields);
        return present(module, await findRows(await rowsOf(asked), asked, order), asked, stands);
    },
});

const BROKEN_DOWN_BY: readonly RecordField[] = ['owner', 'source', 'category'];
/** The page's period, or only the days that were pressed. */
const daysOf = ({ days, period }: SetAsked): DaysDto => days ?? period.dto;

/**
 * The deals won. By a category they are each worth their part in it, so the list adds up to the category's bar; the split
 * is worked out in code, and so is this list. A deal that only names the category comes last, without an amount.
 */
async function listWon(asked: SetAsked): Promise<RecordListDto> {
    assertFields(asked.where, BROKEN_DOWN_BY);
    const rows = wonRows(asked, daysOf(asked));
    const category = asked.where.find(({ field }) => field === 'category');
    if (!category) return present('opportunities', await findRows(rows, asked, 'largest'), asked, atItsMoment);
    const others = asked.where.filter((test) => test !== category).map(({ field, value }) => holdsSql(field, value.trim()));
    const deals = await dealsWithCategories(others.length ? Prisma.sql`SELECT [r].* FROM (${rows}) AS [r] WHERE ${Prisma.join(others, ' AND ')}` : rows);
    const held = deals
        .flatMap(({ id, at, parts }): FoundRow[] => parts.filter((part) => part.category.toLowerCase() === category.value.trim().toLowerCase()).map(({ amount }) => ({ id, at, day: null, amount })))
        .sort((a, b) => (b.amount ?? -1) - (a.amount ?? -1) || (a.id < b.id ? -1 : 1));
    const first = (asked.page - 1) * asked.limit;
    return present('opportunities', { count: held.length, amount: held.reduce((sum, row) => addMoney(sum, row.amount ?? 0), 0), found: held.slice(first, first + asked.limit) }, asked, atItsMoment);
}

export const SALES_SETS: Record<'won' | 'leads' | 'opportunities' | 'quotations' | 'open-deals' | 'quiet-deals' | 'expiring-quotes', RecordSet> = {
    won: { modules: ['opportunities'], money: true, list: listWon },
    leads: listed('leads', BROKEN_DOWN_BY, 'newest', (asked) => leadRows(asked, daysOf(asked)), atItsMoment),
    opportunities: listed('opportunities', BROKEN_DOWN_BY, 'newest', (asked) => dealRows(asked, daysOf(asked)), atItsMoment),
    quotations: listed('quotations', BROKEN_DOWN_BY, 'newest', (asked) => quoteRows(asked, daysOf(asked)), atItsMoment),
    'open-deals': listed('opportunities', [...BROKEN_DOWN_BY, 'stage'], 'largest', openRows, asItIs),
    'quiet-deals': listed('opportunities', [...BROKEN_DOWN_BY, 'stage'], 'largest', quietRows, untouched),
    'expiring-quotes': listed('quotations', ['owner', 'category'], 'oldest', expiringRows, quoteStands),
};

// ── The screen ───────────────────────────────────────────────────────────────

/** Whether the viewer lists a lead, an opportunity or a quotation at all, whoever's it is and whenever it was made. */
async function listsAny(asked: Asked): Promise<boolean> {
    const everyone = { ...asked, owners: null };
    const [{ found }] = await prisma.$queryRaw<{ found: number }[]>(Prisma.sql`
        SELECT CASE WHEN EXISTS (SELECT 1 FROM [dbo].[Lead] AS [l] WHERE [l].[isDeleted] = 0 AND ${seenSql(everyone, 'leads', 'l')})
            OR EXISTS (SELECT 1 FROM [dbo].[Opportunity] AS [o] WHERE [o].[isDeleted] = 0 AND ${seenSql(everyone, 'opportunities', 'o')})
            OR EXISTS (SELECT 1 FROM [dbo].[Quotation] AS [q] WHERE [q].[isDeleted] = 0 AND ${seenSql(everyone, 'quotations', 'q')}) THEN 1 ELSE 0 END AS [found]`);
    return found === 1;
}

/** The parts of the screen that come from the opportunities. */
async function readDeals(asked: Asked, period: ScreenPeriod, months: readonly string[] | null) {
    const [{ won, deals }, created, open, quiet, goal] = await Promise.all([
        countWon(asked, period),
        count(dealRows(asked, period.reach), period),
        countStages(openRows(asked)),
        countStages(quietRows(asked)),
        months && readGoal(asked, period, months),
    ]);
    return { won, deals, created, open, quiet, goal };
}

async function readSales(asked: Asked, period: ScreenPeriod, months: readonly string[] | null): Promise<SalesScreenDto> {
    const { user, clock, owners } = asked;
    const first: SetAsked = { ...asked, period, days: null, where: [], page: 1, limit: FIRST_ROWS };
    const [hasDeals, hasLeads, hasQuotes] = (['opportunities', 'leads', 'quotations'] as const).map((module) => canDo(user, module, 'list'));
    const [configs, deals, leads, quotes, quiet, expiring] = await Promise.all([
        loadConfigs(),
        hasDeals ? readDeals(asked, period, months) : null,
        hasLeads ? count(leadRows(asked, period.reach), period) : null,
        hasQuotes ? count(quoteRows(asked, period.reach), period) : null,
        hasDeals ? SALES_SETS['quiet-deals'].list(first) : null,
        hasQuotes ? SALES_SETS['expiring-quotes'].list(first) : null,
    ]);
    const people = await loadPeople(
        [deals?.won, deals?.created, leads, quotes].flatMap((counted) => (counted ? [...counted.tally.groups.owner.keys()] : [])),
        clock.day,
    );

    const metricOf = (key: SalesMetricKey, module: SalesModule, { tally: { counts, amounts, groups }, categories }: Counted): SalesMetricDto => {
        const money = key === 'won';
        const daily = money ? amounts : counts;
        const rank = (by: Groups, name: (value: string) => { label: string; person?: PersonDto }) => rankRows(by, money ? 'amount' : 'count', period.dto.previous !== null, name).slice(0, MOST_ROWS);
        // A quotation has no Lead Source of its own.
        const [sourceOf, categoryOf] = [labelsOf(configs, module === 'quotations' ? 'opportunities' : module, 'leadSource'), labelsOf(configs, module, 'productCategory')];
        return {
            key,
            money,
            ...figureOf(period, daily),
            series: seriesOf(period, daily),
            sources: rank(groups.source, (value) => ({ label: sourceOf(value) })),
            people: rank(peopleInFull(groups.owner, seesWorkOf(user, module)), (username) => ({ label: people.get(username).name, person: people.get(username) })),
            categories: rank(categories, (value) => ({ label: categoryOf(value) })),
        };
    };
    const metrics = [
        ...(deals ? [metricOf('won', 'opportunities', deals.won)] : []),
        ...(leads ? [metricOf('leads', 'leads', leads)] : []),
        ...(deals ? [metricOf('opportunities', 'opportunities', deals.created)] : []),
        ...(quotes ? [metricOf('quotations', 'quotations', quotes)] : []),
        ...(deals ? [metricOf('deals', 'opportunities', deals.deals)] : []),
    ];
    const stages = deals && stagesOf(optionsOf(configs, 'opportunities', 'salesStage'), deals.open, deals.quiet, labelsOf(configs, 'opportunities', 'salesStage'));
    const pipeline = stages && { count: stages.reduce((sum, stage) => sum + stage.count, 0), amount: stages.reduce((sum, stage) => addMoney(sum, stage.amount), 0), stages };
    return {
        asOf: clock.now.toISOString(),
        day: clock.day,
        empty: metrics.every((metric) => metric.value === 0) && !pipeline?.count && !expiring?.count && !(await listsAny(asked)),
        period: period.dto,
        narrowed: owners !== null,
        metrics,
        goal: deals?.goal ?? null,
        pipeline,
        quiet,
        expiring,
    };
}

/** Where "all time" starts: the day of the first lead, opportunity, quotation or win the page counts; null without any. */
function firstDay(asked: Asked): Promise<string | null> {
    const days: DaysDto = { from: EVER, to: asked.clock.day };
    const sets = [leadRows(asked, days), dealRows(asked, days), wonRows(asked, days), quoteRows(asked, days)].map((rows) => Prisma.sql`SELECT [s].[day] FROM (${rows}) AS [s]`);
    return cachedScreen('sales', asked, 'first day', () => firstDayOf(Prisma.join(sets, ' UNION ALL ')));
}

/** The sales of the page's people in its period, as the user may see them. 403 for a role that lists none of the three modules, or a person the user may not pick. */
export async function loadSales(body: unknown, user: AuthUser, now = new Date()): Promise<SalesScreenDto> {
    const { people, period: picked } = screenSchema.parse(body ?? {});
    assertLists(user, 'opportunities', 'leads', 'quotations');
    const asked = askedBy(user, people, now);
    const all = picked.preset === 'all';
    const period = await askedPeriod(picked, asked.clock, all ? await firstDay(asked) : null);
    // Goals are monthly. "All time" has none, even on a day when it happens to be made of whole months.
    const months = all ? null : wholeMonths(period.dto);
    // The days before belong to the key: last month and the same days picked by hand are held against different ones.
    return cachedScreen('sales', asked, [period.dto.from, period.dto.to, period.before], () => readSales(asked, period, months));
}
