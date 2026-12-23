import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { col, safeJson } from '../../shared/listQuery/criteriaSql.js';
import { addMoney, type ScreenPeriod } from './screen.period.js';
import type { CountAmountDto, PersonDto, RankRowDto } from './screen.types.js';

/**
 * Counting a set of records for a screen. A set is a SELECT with one row per record and the columns `[id]`, `[at]` (the
 * moment it goes by), `[day]` (its business day), `[amount]`, `[owner]` and whatever it can be broken down by. The tiles,
 * bars and breakdowns of a figure are all counted from that one SELECT, and the records panel lists it (screen.sets.ts),
 * so a number and the records behind it are the same records.
 */

export interface Split {
    /** In the period. */
    now: CountAmountDto;
    /** In the days it is compared with (`period.dto.previous`). */
    before: CountAmountDto;
}

/** What the records of a set hold in one field, by stored value ('' = nothing). */
export type Groups = Map<string, Split>;

export interface Tally<F extends string = string> {
    /** By business day, over the period and the whole one before it. */
    counts: Map<string, number>;
    amounts: Map<string, number>;
    groups: Record<F, Groups>;
}

const none = (): CountAmountDto => ({ count: 0, amount: 0 });
const add = (to: CountAmountDto, count: number, amount: number) => {
    to.count += count;
    to.amount = addMoney(to.amount, amount);
};

/** Which part of the screen a day belongs to: the period, the days it is compared with, or the rest of the period before. */
const partSql = (day: Prisma.Sql, { dto }: ScreenPeriod): Prisma.Sql =>
    dto.previous
        ? Prisma.sql`CASE WHEN ${day} >= ${dto.from} THEN 'now' WHEN ${day} BETWEEN ${dto.previous.from} AND ${dto.previous.to} THEN 'before' ELSE 'rest' END`
        : Prisma.sql`CASE WHEN ${day} >= ${dto.from} THEN 'now' ELSE 'rest' END`;

/** The rows of a set, each with its `[part]`. */
export const partedSql = (rows: Prisma.Sql, period: ScreenPeriod): Prisma.Sql => Prisma.sql`(SELECT [r].*, ${partSql(col('r', 'day'), period)} AS [part] FROM (${rows}) AS [r])`;

function fold(rows: readonly { part: string | null; key: string | null; count: number; amount: Prisma.Decimal | null }[]): Groups {
    const groups: Groups = new Map();
    for (const row of rows) {
        if (row.part !== 'now' && row.part !== 'before') continue;
        const key = (row.key ?? '').trim();
        const split = groups.get(key) ?? { now: none(), before: none() };
        add(split[row.part], row.count, Number(row.amount ?? 0));
        groups.set(key, split);
    }
    return groups;
}

/**
 * A set per day and by each of `fields` (columns of the set), in one pass over it. The days reach over the whole period
 * before (the pale bars); the fields count the period and the days it is compared with.
 */
export async function tally<F extends string>(rows: Prisma.Sql, period: ScreenPeriod, fields: readonly F[]): Promise<Tally<F>> {
    const field = (name: string) => col('s', name);
    const listed = fields.length ? Prisma.sql`, ${Prisma.join(fields.map(field))}` : Prisma.empty;
    const picked = fields.map((name) => Prisma.sql`ISNULL(LTRIM(RTRIM(${col('p', name)})), '') AS ${Prisma.raw(`[${name}]`)}`);
    const sets = [Prisma.sql`(${field('day')})`, ...fields.map((name) => Prisma.sql`(${field('part')}, ${field(name)})`)];
    const found = await prisma.$queryRaw<({ bits: number; part: string | null; day: string | null; count: number; amount: Prisma.Decimal | null } & Record<F, string | null>)[]>(Prisma.sql`
        SELECT GROUPING_ID(${field('day')}${listed}) AS [bits], ${field('part')} AS [part], ${field('day')} AS [day]${listed}, COUNT(*) AS [count], SUM(${field('amount')}) AS [amount]
        FROM (
            SELECT ${Prisma.join([Prisma.sql`${col('p', 'day')} AS [day]`, Prisma.sql`${col('p', 'part')} AS [part]`, Prisma.sql`${col('p', 'amount')} AS [amount]`, ...picked])}
            FROM ${partedSql(rows, period)} AS [p]
        ) AS [s]
        GROUP BY GROUPING SETS (${Prisma.join(sets)})`);

    // GROUPING_ID has one bit per column, the first one highest; a bit is 0 for the column the row is grouped by.
    const all = 2 ** (fields.length + 1) - 1;
    const bitsOf = (index: number) => all - 2 ** (fields.length - index);
    const days = found.filter((row) => row.bits === bitsOf(0) && row.day !== null);
    return {
        counts: new Map(days.map((row) => [row.day!, row.count])),
        amounts: new Map(days.map((row) => [row.day!, Number(row.amount ?? 0)])),
        groups: Object.fromEntries(fields.map((name, i) => [name, fold(found.filter((row) => row.bits === bitsOf(i + 1)).map((row) => ({ ...row, key: row[name] })))])) as Record<F, Groups>,
    };
}

/** A set by its categories (`[categories]`, a JSON list): a record counts once in each of them, '' = none. */
export async function tallyCategories(rows: Prisma.Sql, period: ScreenPeriod): Promise<Groups> {
    return fold(
        await prisma.$queryRaw<{ part: string | null; key: string | null; count: number; amount: Prisma.Decimal | null }[]>(Prisma.sql`
            SELECT [p].[part], [c].[value] AS [key], COUNT(*) AS [count], SUM([p].[amount]) AS [amount]
            FROM ${partedSql(rows, period)} AS [p]
            OUTER APPLY (SELECT [j].[value] FROM OPENJSON(${safeJson(Prisma.raw('[p].[categories]'))}) AS [j]) AS [c]
            WHERE [p].[part] <> 'rest'
            GROUP BY [p].[part], [c].[value]`),
    );
}

/** The first business day a set has a record on; null without one ("all time" starts there). */
export async function firstDayOf(rows: Prisma.Sql): Promise<string | null> {
    const [found] = await prisma.$queryRaw<{ day: string | null }[]>(Prisma.sql`SELECT MIN([r].[day]) AS [day] FROM (${rows}) AS [r]`);
    return found?.day ?? null;
}

// ── Breakdowns ───────────────────────────────────────────────────────────────

/** An Assigned To can hold several usernames (older records): each of them owns the record. */
export const splitOwners = (owner: string | null | undefined): string[] => [...new Set((owner ?? '').split(',').map((name) => name.trim().toLowerCase()).filter(Boolean))];

/** `groups` by username in lower case, a shared record counted for each of its owners; '' = nobody. Pure. */
export function byOwner(groups: Groups): Groups {
    const owners: Groups = new Map();
    for (const [key, split] of groups) {
        const names = splitOwners(key);
        for (const name of names.length ? names : ['']) {
            const own = owners.get(name) ?? { now: none(), before: none() };
            add(own.now, split.now.count, split.now.amount);
            add(own.before, split.before.count, split.before.amount);
            owners.set(name, own);
        }
    }
    return owners;
}

/**
 * A breakdown as rows (pure), the largest first and "Not set" last. Values that differ only in case are one row, as in
 * the database. `compared`: the period has days to compare with. A row only the period before has isn't listed.
 */
export function rankRows(groups: Groups, measure: keyof CountAmountDto, compared: boolean, name: (key: string) => { label: string; person?: PersonDto | null }): RankRowDto[] {
    const merged = new Map<string, { key: string; split: Split }>();
    for (const [key, split] of groups) {
        const held = merged.get(key.toLowerCase());
        if (!held) merged.set(key.toLowerCase(), { key, split: { now: { ...split.now }, before: { ...split.before } } });
        else {
            add(held.split.now, split.now.count, split.now.amount);
            add(held.split.before, split.before.count, split.before.amount);
        }
    }
    return [...merged.values()]
        .filter(({ split }) => split.now.count > 0 || split.now.amount > 0)
        .map(({ key, split }): RankRowDto => {
            const { label, person = null } = key ? name(key) : { label: 'Not set' };
            return { key, label: label || key, person, value: split.now[measure], previous: compared ? split.before[measure] : null };
        })
        .sort((a, b) => Number(a.key === '') - Number(b.key === '') || b.value - a.value || a.label.localeCompare(b.label));
}
