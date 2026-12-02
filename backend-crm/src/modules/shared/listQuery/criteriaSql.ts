import { Prisma } from '../../../generated/prisma/client.js';
import { addDays, zonedStartOfDay } from '../../../utils/zonedTime.js';
import type { TableFilterCriteria } from '../../table-filters/tableFilter.validator.js';

/**
 * Server-side twin of the list Filter dialog's engine (frontend-crm/src/components/common/TableFilter/applyFilter.ts):
 * compiles saved / applied filter criteria into SQL predicates, so a list can filter, count and page in the
 * database instead of downloading every record first. Each module describes its filterable fields as
 * `SqlFilterField`s (column expressions); this file owns the operator semantics, which must match the browser's.
 *
 * - `options`: any of the record's values is one of the picked values (case-insensitive by collation).
 * - `text`: contains, case-insensitive; phone fields compare digits only.
 * - `number` / `days`: at least / at most / exactly.
 * - `boolean`: yes / no.
 * - `date`: calendar days on the business timezone's clock (timestamps are converted; DATE columns compared as is).
 */

export type FilterCondition = TableFilterCriteria['conditions'][string];
export type FilterKind = 'options' | 'text' | 'number' | 'days' | 'boolean' | 'date';

/** Per-request facts the predicates need (today, aliases preloaded from the database). */
export interface CriteriaContext {
    /** Today, `YYYY-MM-DD`, in the business timezone. */
    today: string;
    timeZone: string;
}

export interface SqlFilterField {
    key: string;
    kind: FilterKind;
    /** The predicate for one complete condition, or null to ignore it. */
    match: (c: FilterCondition, ctx: CriteriaContext) => Prisma.Sql | null;
}

/** A bracket-quoted column of the list's main table alias (`[l].[status]`). Names come from code, never input. */
export const col = (alias: string, column: string): Prisma.Sql => Prisma.raw(`[${alias}].[${column.replace(/]/g, ']]')}]`);

/**
 * A custom field's scalar value from the custom-data JSON, as NVARCHAR(MAX). Read through OPENJSON rather than
 * JSON_VALUE, which returns NULL for values over 4,000 characters (long text has no limit) and errors on a
 * malformed document (guarded with ISJSON here).
 */
export function jsonValue(jsonColumn: Prisma.Sql, key: string): Prisma.Sql {
    return Prisma.sql`(SELECT TOP 1 [cf].[value] FROM OPENJSON(${safeJson(jsonColumn)}) AS [cf] WHERE [cf].[key] = ${key})`;
}

/** The column when it holds valid JSON, else NULL (OPENJSON / JSON_QUERY error on malformed text). */
export const safeJson = (jsonColumn: Prisma.Sql) => Prisma.sql`CASE WHEN ISJSON(${jsonColumn}) = 1 THEN ${jsonColumn} END`;

/**
 * `expr IN (<values>)` with the whole list bound as ONE JSON parameter, so a long pick list can't run into SQL
 * Server's 2,100-parameter limit. Compared in the database's collation (case-insensitive, like the browser).
 */
export function inJsonList(expr: Prisma.Sql, values: readonly string[]): Prisma.Sql {
    return Prisma.sql`${expr} COLLATE DATABASE_DEFAULT IN (SELECT [v].[v] COLLATE DATABASE_DEFAULT FROM OPENJSON(${JSON.stringify(values)}) WITH ([v] NVARCHAR(4000) '$') AS [v])`;
}

/** `$."key"` with quotes escaped for a JSON path. */
export const jsonPath = (key: string) => `$."${key.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;

/** `%text%` for LIKE, with LIKE's wildcards escaped (SQL Server bracket syntax). */
export const likeContains = (text: string) => `%${escapeLike(text)}%`;
export const escapeLike = (text: string) => text.replace(/\[/g, '[[]').replace(/%/g, '[%]').replace(/_/g, '[_]');

/** Digits of a phone-like value in SQL (spaces, dashes, dots, brackets and + removed). */
export function digitsOf(expr: Prisma.Sql): Prisma.Sql {
    let out = expr;
    // Constant characters written here, inlined as literals (not parameters).
    for (const ch of [' ', '-', '+', '(', ')', '.', '/']) out = Prisma.sql`REPLACE(${out}, ${Prisma.raw(`'${ch}'`)}, '')`;
    return out;
}

/** A numeric value of a text column ("12,500.00", "18%") or NULL; never errors. */
export function numberOf(expr: Prisma.Sql): Prisma.Sql {
    return Prisma.sql`TRY_CONVERT(DECIMAL(19, 4), REPLACE(REPLACE(REPLACE(CAST(${expr} AS NVARCHAR(100)), ',', ''), '%', ''), ' ', ''))`;
}

const digits = (s: string) => s.replace(/\D/g, '');
const or = (parts: Prisma.Sql[]): Prisma.Sql | null => (parts.length === 0 ? null : parts.length === 1 ? parts[0] : Prisma.sql`(${Prisma.join(parts, ' OR ')})`);

// ── Dates ────────────────────────────────────────────────────────────────────

/** Monday of `day`'s week (Monday-to-Sunday weeks, as the dialog shows). */
function mondayOf(day: string): string {
    const weekday = new Date(`${day}T00:00:00.000Z`).getUTCDay();
    return addDays(day, -((weekday + 6) % 7));
}

const lastDayOfMonth = (day: string) => {
    const [y, m] = day.split('-').map(Number);
    return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

const isDay = (v: string | undefined): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v);

/** Inclusive [from, to] days of a date operator ('' = open end); undefined when its inputs are missing. Mirrors `dateRange`. */
export function dateRange(c: FilterCondition, today: string): [string, string] | undefined {
    switch (c.op) {
        case 'equals':
            return isDay(c.value) ? [c.value, c.value] : undefined;
        case 'before':
            return isDay(c.value) ? ['', addDays(c.value, -1)] : undefined;
        case 'after':
            return isDay(c.value) ? [addDays(c.value, 1), ''] : undefined;
        case 'between': {
            const a = isDay(c.value) ? c.value : '';
            const b = isDay(c.value2) ? c.value2 : '';
            if (!a && !b) return undefined;
            return a && b && a > b ? [b, a] : [a, b];
        }
        case 'today':
            return [today, today];
        case 'yesterday':
            return [addDays(today, -1), addDays(today, -1)];
        case 'tomorrow':
            return [addDays(today, 1), addDays(today, 1)];
        case 'this_week': {
            const monday = mondayOf(today);
            return [monday, addDays(monday, 6)];
        }
        case 'this_month':
            return [`${today.slice(0, 7)}-01`, lastDayOfMonth(today)];
        case 'last_7_days':
            return [addDays(today, -6), today];
        case 'last_30_days':
            return [addDays(today, -29), today];
        case 'next_7_days':
            return [today, addDays(today, 6)];
        default:
            return undefined;
    }
}

/** Whether a condition has everything it needs (incomplete ones are ignored, as in the browser). */
export function isConditionComplete(kind: FilterKind, c: FilterCondition, today: string): boolean {
    switch (kind) {
        case 'options':
            return c.op === 'in' && Boolean(c.values?.length);
        case 'text':
            return c.op === 'contains' && Boolean(c.value?.trim());
        case 'days':
        case 'number':
            return Boolean(c.value?.trim()) && Number.isFinite(Number(c.value)) && ['gte', 'lte', 'equals'].includes(c.op);
        case 'boolean':
            return c.op === 'is' && (c.value === 'yes' || c.value === 'no');
        case 'date':
            return dateRange(c, today) !== undefined;
    }
}

// ── Field builders ───────────────────────────────────────────────────────────

/** Where a field's values live: one scalar per record, a JSON array of strings, or a list of SQL expressions. */
export type ValueSource =
    | { scalar: Prisma.Sql }
    /** A JSON array column holding strings (`["Tally", "AMC"]`): matched element by element. */
    | { jsonArray: Prisma.Sql }
    /** A custom multi-select stored inside a JSON object column, under `key`. */
    | { jsonObjectArray: Prisma.Sql; key: string }
    /** Several scalars (e.g. every phone field): matches when any of them does. */
    | { anyOf: Prisma.Sql[] }
    /** Rows of a child table: `EXISTS (SELECT 1 FROM ... WHERE <link> AND <value predicate on column>)`. */
    | { exists: (predicate: (value: Prisma.Sql) => Prisma.Sql) => Prisma.Sql };

/** `predicate(value)` over every value of the source, OR-ed (EXISTS for arrays and child rows). */
export function anyValue(source: ValueSource, predicate: (value: Prisma.Sql) => Prisma.Sql): Prisma.Sql {
    if ('scalar' in source) return predicate(source.scalar);
    if ('anyOf' in source) return or(source.anyOf.map(predicate)) ?? Prisma.sql`1 = 0`;
    if ('jsonArray' in source) {
        return Prisma.sql`EXISTS (SELECT 1 FROM OPENJSON(${safeJson(source.jsonArray)}) AS [j] WHERE ${predicate(Prisma.raw('[j].[value]'))})`;
    }
    if ('jsonObjectArray' in source) {
        // A multi-select's value is an array; JSON_QUERY reads it (a scalar under the key falls back to JSON_VALUE).
        const path = jsonPath(source.key);
        const doc = safeJson(source.jsonObjectArray);
        return Prisma.sql`(EXISTS (SELECT 1 FROM OPENJSON(JSON_QUERY(${doc}, ${path})) AS [j] WHERE ${predicate(Prisma.raw('[j].[value]'))}) OR ${predicate(jsonValue(source.jsonObjectArray, source.key))})`;
    }
    return source.exists(predicate);
}

export interface OptionsFieldOptions {
    /** Extra stored spellings for a picked value (a username's full name, a country code's name). */
    aliases?: (value: string) => string[];
}

/** Dropdown / user / country fields: `in` the picked values (any of a list's values). */
export function optionsField(key: string, source: ValueSource, opts: OptionsFieldOptions = {}): SqlFilterField {
    return {
        key,
        kind: 'options',
        match: (c) => {
            const wanted = new Set<string>();
            for (const v of c.values ?? []) {
                const trimmed = v.trim();
                if (!trimmed) continue;
                wanted.add(trimmed);
                for (const alias of opts.aliases?.(trimmed) ?? []) if (alias.trim()) wanted.add(alias.trim());
            }
            if (wanted.size === 0) return null;
            const list = [...wanted];
            return anyValue(source, (value) => inJsonList(Prisma.sql`LTRIM(RTRIM(${value}))`, list));
        },
    };
}

/** Free text: contains (phone fields compare digits only, as the dialog does). */
export function textField(key: string, source: ValueSource, opts: { digitsOnly?: boolean } = {}): SqlFilterField {
    return {
        key,
        kind: 'text',
        match: (c) => {
            const q = (c.value ?? '').trim();
            if (!q) return null;
            if (opts.digitsOnly && digits(q)) return anyValue(source, (value) => Prisma.sql`${digitsOf(value)} LIKE ${likeContains(digits(q))}`);
            return anyValue(source, (value) => Prisma.sql`${value} LIKE ${likeContains(q)}`);
        },
    };
}

/** Numbers (amounts, percentages): at least / at most / exactly. */
export function numberField(key: string, expr: Prisma.Sql): SqlFilterField {
    return {
        key,
        kind: 'number',
        match: (c) => {
            const n = Number(c.value);
            if (!Number.isFinite(n)) return null;
            const value = numberOf(expr);
            if (c.op === 'gte') return Prisma.sql`${value} >= ${n}`;
            if (c.op === 'lte') return Prisma.sql`${value} <= ${n}`;
            return Prisma.sql`${value} = ${n}`;
        },
    };
}

/** Yes / no. `truthy` is the SQL condition for "yes"; "no" is its negation (NULL counts as no). */
export function booleanField(key: string, truthy: Prisma.Sql): SqlFilterField {
    return {
        key,
        kind: 'boolean',
        match: (c) => (c.value === 'yes' ? truthy : Prisma.sql`NOT (${truthy})`),
    };
}

/** "Yes" for a custom checkbox's JSON value (true / 'true' / 'Yes' / 1). */
export const jsonTruthy = (expr: Prisma.Sql) => Prisma.sql`ISNULL(${expr}, '') IN ('true', 'True', 'TRUE', 'Yes', 'yes', '1')`;

/**
 * Calendar-day filters. `timestamp`: a UTC datetime column (createdAt …), compared against the business-timezone
 * day boundaries. `day`: a DATE column. `text`: a stored `YYYY-MM-DD…` string (custom date fields), compared on
 * its first 10 characters.
 */
export function dateField(key: string, expr: Prisma.Sql, storage: 'timestamp' | 'day' | 'text'): SqlFilterField {
    return {
        key,
        kind: 'date',
        match: (c, ctx) => {
            const range = dateRange(c, ctx.today);
            if (!range) return null;
            const [from, to] = range;
            const parts: Prisma.Sql[] = [];
            if (storage === 'timestamp') {
                if (from) parts.push(Prisma.sql`${expr} >= ${zonedStartOfDay(from, ctx.timeZone)}`);
                if (to) parts.push(Prisma.sql`${expr} < ${zonedStartOfDay(addDays(to, 1), ctx.timeZone)}`);
            } else if (storage === 'day') {
                if (from) parts.push(Prisma.sql`${expr} >= CAST(${from} AS DATE)`);
                if (to) parts.push(Prisma.sql`${expr} <= CAST(${to} AS DATE)`);
            } else {
                const day = Prisma.sql`LEFT(${expr}, 10)`;
                parts.push(Prisma.sql`${day} LIKE '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'`);
                if (from) parts.push(Prisma.sql`${day} >= ${from}`);
                if (to) parts.push(Prisma.sql`${day} <= ${to}`);
            }
            return Prisma.join(parts, ' AND ');
        },
    };
}

/**
 * Whole days since a UTC timestamp, by business-timezone calendar day (Age, Unmodified Since). `days >= n` is
 * "on or before day today − n", so the comparison stays on the indexed column.
 */
export function daysSinceField(key: string, expr: Prisma.Sql): SqlFilterField {
    return {
        key,
        kind: 'days',
        match: (c, ctx) => {
            const raw = Number(c.value);
            if (!Number.isFinite(raw)) return null;
            // Ages are whole days: "at least 2.5" is 3+, "at most 2.5" is 2 or less, "exactly 2.5" is none.
            if (c.op === 'equals' && !Number.isInteger(raw)) return Prisma.sql`1 = 0`;
            const n = c.op === 'gte' ? Math.ceil(raw) : c.op === 'lte' ? Math.floor(raw) : raw;
            const startOf = (day: string) => zonedStartOfDay(day, ctx.timeZone);
            const notAfterDay = (day: string) => Prisma.sql`${expr} < ${startOf(addDays(day, 1))}`;
            const notBeforeDay = (day: string) => Prisma.sql`${expr} >= ${startOf(day)}`;
            const target = addDays(ctx.today, -n);
            if (c.op === 'gte') return notAfterDay(target);
            if (c.op === 'lte') return notBeforeDay(target);
            return Prisma.sql`${notBeforeDay(target)} AND ${notAfterDay(target)}`;
        },
    };
}

// ── Compile ──────────────────────────────────────────────────────────────────

/** Predicates of every complete condition on a known field (AND-ed by the caller). Unknown keys are ignored. */
export function compileCriteria(
    criteria: Pick<TableFilterCriteria, 'conditions'> | null | undefined,
    fields: ReadonlyMap<string, SqlFilterField>,
    ctx: CriteriaContext,
): Prisma.Sql[] {
    if (!criteria) return [];
    const out: Prisma.Sql[] = [];
    for (const [key, c] of Object.entries(criteria.conditions)) {
        const field = fields.get(key);
        if (!field || !isConditionComplete(field.kind, c, ctx.today)) continue;
        const sql = field.match(c, ctx);
        if (sql) out.push(Prisma.sql`(${sql})`);
    }
    return out;
}

/** A condition `compileCriteria` would skip: its field is unknown, or it lacks what its operator needs. */
export interface CriteriaProblem {
    key: string;
    reason: 'unknown' | 'incomplete';
}

/**
 * The conditions `compileCriteria` would silently skip (unknown keys, incomplete conditions). A list just shows more
 * records then; a mass update (DAT-03) must refuse them instead, since a dropped condition widens what it changes.
 */
export function criteriaProblems(
    criteria: Pick<TableFilterCriteria, 'conditions'> | null | undefined,
    fields: ReadonlyMap<string, SqlFilterField>,
    ctx: CriteriaContext,
): CriteriaProblem[] {
    if (!criteria) return [];
    const out: CriteriaProblem[] = [];
    for (const [key, c] of Object.entries(criteria.conditions)) {
        const field = fields.get(key);
        if (!field) out.push({ key, reason: 'unknown' });
        else if (!isConditionComplete(field.kind, c, ctx.today) || !field.match(c, ctx)) out.push({ key, reason: 'incomplete' });
    }
    return out;
}

/** `a AND b AND …` (`1 = 1` when empty). */
export const andAll = (parts: Prisma.Sql[]): Prisma.Sql => (parts.length === 0 ? Prisma.sql`1 = 1` : Prisma.join(parts, ' AND '));
