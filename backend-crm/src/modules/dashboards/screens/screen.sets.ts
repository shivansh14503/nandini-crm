import { z } from 'zod';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { col, safeJson } from '../../shared/listQuery/criteriaSql.js';
import { daySchema, peopleSchema, periodSchema } from '../dashboard.filters.js';
import { DEFAULT_PERIOD, recordsAsksSchema, type Asked, type CountedModule } from './screen.context.js';
import type { ScreenPeriod } from './screen.period.js';
import { RECORD_FIELDS, RECORD_SETS, type DaysDto, type RecordField, type RecordListDto } from './screen.types.js';

/**
 * The records behind a number (`POST /records`): every figure, bar and row of a screen names a set, and the panel lists
 * that set, narrowed to what was pressed. A set that a screen counts in SQL is one SELECT (screen.tally.ts) listed here
 * by `findRows`; one it works out in code (the tickets by their deadline) lists itself.
 */

export const RECORDS_PAGE = 25;

export const recordsSchema = z.object({
    set: z.enum(RECORD_SETS, { error: 'Unknown set of records.' }),
    people: peopleSchema.default({ kind: 'everyone' }),
    period: periodSchema.default(DEFAULT_PERIOD),
    /** What the dashlet with the number asks of the records besides. */
    records: recordsAsksSchema,
    /** Only these days of the set: a bar of a chart, a window of the renewals. */
    from: daySchema.nullish(),
    to: daySchema.nullish(),
    /** Only the records that hold this value: a row of a breakdown, a stage. '' = nothing set. */
    where: z
        .array(z.object({ field: z.enum(RECORD_FIELDS), value: z.string().max(200) }))
        .max(3)
        .default([]),
    page: z.number().int().min(1).default(1),
    limit: z.number().int().min(1).max(100).default(RECORDS_PAGE),
});
export type RecordsInput = z.infer<typeof recordsSchema>;

/** What a set is asked for. */
export interface SetAsked extends Asked {
    /** The page's period; sets that show how things stand now don't read it. */
    period: ScreenPeriod;
    /** The days pressed; null = all the set covers. */
    days: DaysDto | null;
    where: RecordsInput['where'];
    page: number;
    limit: number;
}

export interface RecordSet {
    /** The modules of its records. The View of any of them opens the set. */
    modules: readonly CountedModule[];
    /** Its records carry amounts. */
    money: boolean;
    /** What it can be narrowed by: the fields its records have. */
    fields: readonly RecordField[];
    list: (asked: SetAsked) => Promise<RecordListDto>;
}

export type SetOrder = 'newest' | 'oldest' | 'largest';

const ORDER: Readonly<Record<SetOrder, Prisma.Sql>> = {
    newest: Prisma.sql`[r].[at] DESC, [r].[id]`,
    oldest: Prisma.sql`[r].[at], [r].[id]`,
    largest: Prisma.sql`[r].[amount] DESC, [r].[id]`,
};

/** Whether a row of a set holds `value` in `field`, as its breakdown counted it. Pure. */
export function holdsSql(field: RecordField, value: string): Prisma.Sql {
    if (field === 'owner') {
        const owner = col('r', 'owner');
        if (!value) return Prisma.sql`ISNULL(LTRIM(RTRIM(${owner})), '') = ''`;
        return Prisma.sql`EXISTS (SELECT 1 FROM STRING_SPLIT(${owner}, ',') AS [o] WHERE LTRIM(RTRIM([o].[value])) = ${value})`;
    }
    if (field === 'category') {
        const list = safeJson(col('r', 'categories'));
        if (!value) return Prisma.sql`NOT EXISTS (SELECT 1 FROM OPENJSON(${list}) AS [c])`;
        return Prisma.sql`EXISTS (SELECT 1 FROM OPENJSON(${list}) AS [c] WHERE [c].[value] COLLATE DATABASE_DEFAULT = ${value})`;
    }
    return Prisma.sql`ISNULL(LTRIM(RTRIM(${col('r', field)})), '') = ${value}`;
}

/** One record of a set as it was found. */
export interface FoundRow {
    id: string;
    at: Date | null;
    /** Its business day. */
    day: string | null;
    amount: number | null;
}

/**
 * One page of a set given as a SELECT (screen.tally.ts), narrowed to the pressed days and values, with the count and
 * amount of all of it.
 */
export async function findRows(rows: Prisma.Sql, asked: Pick<SetAsked, 'days' | 'where' | 'page' | 'limit'>, order: SetOrder): Promise<{ count: number; amount: number; found: FoundRow[] }> {
    const { days, where, page, limit } = asked;
    const tests = [
        ...(days ? [Prisma.sql`[r].[day] BETWEEN ${days.from} AND ${days.to}`] : []),
        ...where.map(({ field, value }) => holdsSql(field, value.trim())),
    ];
    const found = await prisma.$queryRaw<{ id: string; at: Date | null; day: string | null; amount: Prisma.Decimal | null; total: number; totalAmount: Prisma.Decimal | null }[]>(Prisma.sql`
        SELECT [r].[id], [r].[at], [r].[day], [r].[amount], COUNT(*) OVER () AS [total], SUM([r].[amount]) OVER () AS [totalAmount]
        FROM (${rows}) AS [r]
        WHERE ${tests.length ? Prisma.join(tests, ' AND ') : Prisma.sql`1 = 1`}
        ORDER BY ${ORDER[order]}
        OFFSET ${(page - 1) * limit} ROWS FETCH NEXT ${limit} ROWS ONLY`);
    return {
        count: found[0]?.total ?? 0,
        amount: Number(found[0]?.totalAmount ?? 0),
        found: found.map((row) => ({ id: row.id, at: row.at, day: row.day, amount: row.amount === null ? null : Number(row.amount) })),
    };
}
