import { Prisma } from '../../../generated/prisma/client.js';
import { addDays, zonedStartOfDay } from '../../../utils/zonedTime.js';
import type { ConditionOperator } from '../../conditions/core/conditions.js';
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
 *
 * The same fields test the condition engine's operators (F-02: is none of, does not contain, is / is not, more / less
 * than, between, empty / not empty, within the next / last N days, more than N days ago), which report condition
 * groups use (RPT-05, `conditionSql.ts`). A negation holds for a record without a value, as in the engine.
 */

export type FilterCondition = TableFilterCriteria['conditions'][string];
/** One test of a field: a Filter dialog condition, or a condition engine rule's operator and values. */
export type SqlCondition = Omit<FilterCondition, 'op'> & { op: ConditionOperator };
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
    /** The predicate for one complete condition; null when it lacks a value or the field can't test its operator. */
    match: (c: SqlCondition, ctx: CriteriaContext) => Prisma.Sql | null;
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

/**
 * A custom field of one record in CustomFieldValue, the indexed copy of every record's custom-data JSON that a trigger
 * keeps (code review P2, migration 20270318090000): the record's table (`entity`), its id and the field key.
 */
export interface CustomValueRef {
    entity: string;
    recordId: Prisma.Sql;
    key: string;
}

/** The copy's rows of a custom field of the record (`[cfv]` by default). */
const customRows = (ref: CustomValueRef, alias = 'cfv'): Prisma.Sql => {
    const a = (column: string) => Prisma.raw(`[${alias}].[${column}]`);
    return Prisma.sql`${a('entity')} = ${ref.entity} AND ${a('fieldKey')} = ${ref.key} AND ${a('recordId')} = ${ref.recordId}`;
};

/**
 * A custom field's value from the copy, as NVARCHAR(MAX): exactly what OPENJSON reads under its key in the record's
 * custom-data JSON (a list or an object as its JSON text), NULL without one. One index seek, where reading the JSON
 * parsed the whole document on every row.
 */
export function customValueSql(ref: CustomValueRef): Prisma.Sql {
    return Prisma.sql`(SELECT [cfv].[value] FROM [dbo].[CustomFieldValue] AS [cfv] WHERE ${customRows(ref)} AND [cfv].[seq] = -1)`;
}

/**
 * Whether any copied value of the field passes `predicate`: its own value, and with `list` also each element of a list
 * (a multi-select). `keyed` is a test of the indexed `valueKey` (the trimmed value's first 400 characters) that every
 * value passing `predicate` also passes, so the database can seek the index for it.
 */
function customValueExists(ref: CustomValueRef, list: boolean, predicate: (value: Prisma.Sql) => Prisma.Sql, keyed?: (valueKey: Prisma.Sql) => Prisma.Sql): Prisma.Sql {
    const parts = [customRows(ref)];
    if (!list) parts.push(Prisma.sql`[cfv].[seq] = -1`);
    if (keyed) parts.push(keyed(Prisma.raw('[cfv].[valueKey]')));
    parts.push(predicate(Prisma.raw('[cfv].[value]')));
    return Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[CustomFieldValue] AS [cfv] WHERE ${Prisma.join(parts, ' AND ')})`;
}

/**
 * `predicate` on a custom field's copied value, as an EXISTS the database answers from the copy's rows (faster than
 * testing `customValueSql` row by row). Same answer as `predicate(customValueSql(ref))` for any predicate that never
 * holds on NULL; a negation goes outside (`notSql(customValueTest(…))`).
 */
export const customValueTest = (ref: CustomValueRef, predicate: (value: Prisma.Sql) => Prisma.Sql): Prisma.Sql => customValueExists(ref, false, predicate);

/** Longest value the copy's `valueKey` holds whole. */
const VALUE_KEY_LENGTH = 400;

/** The column when it holds valid JSON, else NULL (OPENJSON / JSON_QUERY error on malformed text). */
export const safeJson = (jsonColumn: Prisma.Sql) => Prisma.sql`CASE WHEN ISJSON(${jsonColumn}) = 1 THEN ${jsonColumn} END`;

/**
 * `expr IN (<values>)` with the whole list bound as ONE JSON parameter, so a long pick list can't run into SQL
 * Server's 2,100-parameter limit. Compared in the database's collation (case-insensitive, like the browser).
 */
export function inJsonList(expr: Prisma.Sql, values: readonly string[]): Prisma.Sql {
    return Prisma.sql`${expr} COLLATE DATABASE_DEFAULT IN (SELECT [v].[v] COLLATE DATABASE_DEFAULT FROM OPENJSON(${JSON.stringify(values)}) WITH ([v] NVARCHAR(4000) '$') AS [v])`;
}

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

/** `NOT predicate`, true for a record the predicate can't decide (a NULL value): "is none of" keeps empty records. */
export const notSql = (predicate: Prisma.Sql): Prisma.Sql => Prisma.sql`(CASE WHEN ${predicate} THEN 1 ELSE 0 END = 0)`;

/** The value is there: not NULL and not blank text. */
const hasText = (value: Prisma.Sql): Prisma.Sql => Prisma.sql`NULLIF(LTRIM(RTRIM(CAST(${value} AS NVARCHAR(MAX)))), N'') IS NOT NULL`;

/** `empty` / `not_empty` of a field whose "has a value" test is `filled`; undefined for any other operator. */
function emptinessSql(op: ConditionOperator, filled: () => Prisma.Sql): Prisma.Sql | undefined {
    if (op === 'not_empty') return filled();
    if (op === 'empty') return notSql(filled());
    return undefined;
}

/** A day count of the "within the next / last N days" operators (the engine's limits: a whole number, 0 to 3650). */
const isWholeDays = (v: string | undefined): v is string => typeof v === 'string' && v.trim() !== '' && Number.isInteger(Number(v)) && Number(v) >= 0 && Number(v) <= 3650;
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
export function dateRange(c: Pick<SqlCondition, 'op' | 'value' | 'value2'>, today: string): [string, string] | undefined {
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
        case 'within_next_days':
            return isWholeDays(c.value) ? [today, addDays(today, Number(c.value))] : undefined;
        case 'within_last_days':
            return isWholeDays(c.value) ? [addDays(today, -Number(c.value)), today] : undefined;
        case 'older_than_days':
            return isWholeDays(c.value) ? ['', addDays(today, -Number(c.value) - 1)] : undefined;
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
    /** One value per record; `custom` when it is a custom field's copied value (`customValueSql`), tested in the copy. */
    | { scalar: Prisma.Sql; custom?: CustomValueRef }
    /** A JSON array column holding strings (`["Tally", "AMC"]`): matched element by element. */
    | { jsonArray: Prisma.Sql }
    /** A custom multi-select: its copied value and each element of its list. */
    | { customList: CustomValueRef }
    /** Several scalars (e.g. every phone field): matches when any of them does. */
    | { anyOf: Prisma.Sql[] }
    /** Rows of a child table: `EXISTS (SELECT 1 FROM ... WHERE <link> AND <value predicate on column>)`. */
    | { exists: (predicate: (value: Prisma.Sql) => Prisma.Sql) => Prisma.Sql };

/**
 * `predicate(value)` over every value of the source, OR-ed (EXISTS for arrays and child rows). `keyed`: the same test
 * on a custom field copy's indexed `valueKey`, implied by `predicate` (see `customValueExists`).
 */
export function anyValue(source: ValueSource, predicate: (value: Prisma.Sql) => Prisma.Sql, keyed?: (valueKey: Prisma.Sql) => Prisma.Sql): Prisma.Sql {
    // A custom value is tested in the copy: no row there means no value, as predicate(NULL) never holds.
    if ('scalar' in source) return source.custom ? customValueExists(source.custom, false, predicate, keyed) : predicate(source.scalar);
    if ('anyOf' in source) return or(source.anyOf.map(predicate)) ?? Prisma.sql`1 = 0`;
    if ('jsonArray' in source) {
        return Prisma.sql`EXISTS (SELECT 1 FROM OPENJSON(${safeJson(source.jsonArray)}) AS [j] WHERE ${predicate(Prisma.raw('[j].[value]'))})`;
    }
    // A multi-select's value is a list: any element, or the value itself (an older record may hold one string).
    if ('customList' in source) return customValueExists(source.customList, true, predicate, keyed);
    return source.exists(predicate);
}

/** The field has a value: any of the source's values is there (not NULL, not blank). */
function filledSql(source: ValueSource): Prisma.Sql {
    if (!('customList' in source)) return anyValue(source, hasText);
    // A custom multi-select: its list has a value (`[]` is empty), or the key holds one scalar (JSON types 1–3).
    const ref = source.customList;
    const element = Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[CustomFieldValue] AS [cfe] WHERE ${customRows(ref, 'cfe')} AND [cfe].[seq] >= 0 AND ${hasText(Prisma.raw('[cfe].[value]'))})`;
    return Prisma.sql`EXISTS (SELECT 1 FROM [dbo].[CustomFieldValue] AS [cfv] WHERE ${customRows(ref)} AND [cfv].[seq] = -1 AND (([cfv].[jsonType] IN (1, 2, 3) AND ${hasText(Prisma.raw('[cfv].[value]'))}) OR ([cfv].[jsonType] = 4 AND ${element})))`;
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
            const emptiness = emptinessSql(c.op, () => filledSql(source));
            if (emptiness) return emptiness;
            if (c.op !== 'in' && c.op !== 'not_in') return null;
            const wanted = new Set<string>();
            for (const v of c.values ?? []) {
                const trimmed = v.trim();
                if (!trimmed) continue;
                wanted.add(trimmed);
                for (const alias of opts.aliases?.(trimmed) ?? []) if (alias.trim()) wanted.add(alias.trim());
            }
            if (wanted.size === 0) return null;
            const list = [...wanted];
            // A custom value is one of them only if its indexed key is too (keys hold values of up to 400 characters whole).
            const keyed = list.every((v) => v.length <= VALUE_KEY_LENGTH) ? (key: Prisma.Sql) => inJsonList(key, list) : undefined;
            const any = anyValue(source, (value) => inJsonList(Prisma.sql`LTRIM(RTRIM(${value}))`, list), keyed);
            return c.op === 'not_in' ? notSql(any) : any;
        },
    };
}

/** Free text: contains, or the whole value (phone fields compare digits only, as the dialog does). */
export function textField(key: string, source: ValueSource, opts: { digitsOnly?: boolean } = {}): SqlFilterField {
    return {
        key,
        kind: 'text',
        match: (c) => {
            const emptiness = emptinessSql(c.op, () => filledSql(source));
            if (emptiness) return emptiness;
            const q = (c.value ?? '').trim();
            if (!q) return null;
            const byDigits = Boolean(opts.digitsOnly && digits(q));
            const whole = c.op === 'equals' || c.op === 'not_equals';
            if (!whole && c.op !== 'contains' && c.op !== 'not_contains') return null;
            const keyed = whole && !byDigits && q.length <= VALUE_KEY_LENGTH ? (key: Prisma.Sql) => Prisma.sql`${key} = ${q}` : undefined;
            const found = anyValue(
                source,
                (value) => {
                    if (whole) return byDigits ? Prisma.sql`${digitsOf(value)} = ${digits(q)}` : Prisma.sql`LTRIM(RTRIM(${value})) = ${q}`;
                    return byDigits ? Prisma.sql`${digitsOf(value)} LIKE ${likeContains(digits(q))}` : Prisma.sql`${value} LIKE ${likeContains(q)}`;
                },
                keyed,
            );
            return c.op === 'not_equals' || c.op === 'not_contains' ? notSql(found) : found;
        },
    };
}

/** `value <op> n` for the number operators; `between` takes both ends in either order. Null for any other operator. */
function compareNumber(value: Prisma.Sql, c: SqlCondition): Prisma.Sql | null {
    const n = Number(c.value);
    if (!c.value?.trim() || !Number.isFinite(n)) return null;
    switch (c.op) {
        case 'gt':
            return Prisma.sql`${value} > ${n}`;
        case 'gte':
            return Prisma.sql`${value} >= ${n}`;
        case 'lt':
            return Prisma.sql`${value} < ${n}`;
        case 'lte':
            return Prisma.sql`${value} <= ${n}`;
        case 'equals':
            return Prisma.sql`${value} = ${n}`;
        case 'not_equals':
            return notSql(Prisma.sql`${value} = ${n}`);
        case 'between': {
            const m = Number(c.value2);
            if (!c.value2?.trim() || !Number.isFinite(m)) return null;
            return Prisma.sql`${value} >= ${Math.min(n, m)} AND ${value} <= ${Math.max(n, m)}`;
        }
        default:
            return null;
    }
}

/**
 * Numbers (amounts, percentages): at least / at most / exactly, more / less than, between. `custom`: `expr` is that
 * custom field's copied value, tested in the copy.
 */
export function numberField(key: string, expr: Prisma.Sql, custom?: CustomValueRef): SqlFilterField {
    return {
        key,
        kind: 'number',
        match: (c) => {
            if (!custom) {
                const value = numberOf(expr);
                return emptinessSql(c.op, () => Prisma.sql`${value} IS NOT NULL`) ?? compareNumber(value, c);
            }
            const emptiness = emptinessSql(c.op, () => customValueTest(custom, (v) => Prisma.sql`${numberOf(v)} IS NOT NULL`));
            if (emptiness) return emptiness;
            // "Is not" holds for a record without a number: negate the copy's "is" from outside.
            const test = c.op === 'not_equals' ? { ...c, op: 'equals' as const } : c;
            if (!compareNumber(Prisma.sql`0`, test)) return null;
            const found = customValueTest(custom, (v) => compareNumber(numberOf(v), test) as Prisma.Sql);
            return c.op === 'not_equals' ? notSql(found) : found;
        },
    };
}

/** Yes / no. `truthy` is the SQL condition for "yes"; "no" is its negation (NULL counts as no). */
export function booleanField(key: string, truthy: Prisma.Sql): SqlFilterField {
    return {
        key,
        kind: 'boolean',
        match: (c) => (c.op !== 'is' ? null : c.value === 'yes' ? truthy : Prisma.sql`NOT (${truthy})`),
    };
}

/** "Yes" for a custom checkbox's JSON value (true / 'true' / 'Yes' / 1). */
export const jsonTruthy = (expr: Prisma.Sql) => Prisma.sql`ISNULL(${expr}, '') IN ('true', 'True', 'TRUE', 'Yes', 'yes', '1')`;

/**
 * Calendar-day filters. `timestamp`: a UTC datetime column (createdAt …), compared against the business-timezone
 * day boundaries. `day`: a DATE column. `text`: a stored `YYYY-MM-DD…` string (custom date fields), compared on
 * its first 10 characters.
 */
export function dateField(key: string, expr: Prisma.Sql, storage: 'timestamp' | 'day' | 'text', custom?: CustomValueRef): SqlFilterField {
    // A custom date (text) is tested in its copy (`custom`); every test below is false on NULL, so EXISTS gives the same answer.
    const test = (predicate: (value: Prisma.Sql) => Prisma.Sql) => (custom ? customValueTest(custom, predicate) : predicate(expr));
    return {
        key,
        kind: 'date',
        match: (c, ctx) => {
            const emptiness = emptinessSql(c.op, () => test((value) => (storage === 'text' ? hasText(value) : Prisma.sql`${value} IS NOT NULL`)));
            if (emptiness) return emptiness;
            const range = dateRange(c, ctx.today);
            if (!range) return null;
            const [from, to] = range;
            return test((expr) => dateRangeSql(expr, storage, from, to, ctx.timeZone));
        },
    };
}

/** `expr` falls in the inclusive days [from, to] ('' = open end), by its storage. */
function dateRangeSql(expr: Prisma.Sql, storage: 'timestamp' | 'day' | 'text', from: string, to: string, timeZone: string): Prisma.Sql {
    const parts: Prisma.Sql[] = [];
    if (storage === 'timestamp') {
        if (from) parts.push(Prisma.sql`${expr} >= ${zonedStartOfDay(from, timeZone)}`);
        if (to) parts.push(Prisma.sql`${expr} < ${zonedStartOfDay(addDays(to, 1), timeZone)}`);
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
            const emptiness = emptinessSql(c.op, () => Prisma.sql`${expr} IS NOT NULL`);
            if (emptiness) return emptiness;
            const raw = Number(c.value);
            if (!c.value?.trim() || !Number.isFinite(raw)) return null;
            const startOf = (day: string) => zonedStartOfDay(day, ctx.timeZone);
            // Ages are whole days: "at least 2.5" is 3+, "at most 2.5" is 2 or less, "exactly 2.5" is none.
            /** `days >= n`: on or before day today − n. */
            const atLeast = (n: number) => Prisma.sql`${expr} < ${startOf(addDays(ctx.today, 1 - Math.ceil(n)))}`;
            /** `days <= n`: on or after day today − n. */
            const atMost = (n: number) => Prisma.sql`${expr} >= ${startOf(addDays(ctx.today, -Math.floor(n)))}`;
            switch (c.op) {
                case 'gte':
                    return atLeast(raw);
                case 'gt':
                    return atLeast(Math.floor(raw) + 1);
                case 'lte':
                    return atMost(raw);
                case 'lt':
                    return atMost(Math.ceil(raw) - 1);
                case 'equals':
                    return Number.isInteger(raw) ? Prisma.sql`${atMost(raw)} AND ${atLeast(raw)}` : Prisma.sql`1 = 0`;
                case 'between': {
                    const other = Number(c.value2);
                    if (!c.value2?.trim() || !Number.isFinite(other)) return null;
                    return Prisma.sql`${atLeast(Math.min(raw, other))} AND ${atMost(Math.max(raw, other))}`;
                }
                default:
                    return null;
            }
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
