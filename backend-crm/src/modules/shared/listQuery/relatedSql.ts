import { Prisma } from '../../../generated/prisma/client.js';
import type { ConditionOperator } from '../../conditions/core/conditions.js';
import { col, jsonValue, notSql, type SqlFilterField } from './criteriaSql.js';
import type { DateBucket } from './reportSql.js';

/**
 * Fields of a linked record in a list query (RPT-06, Jira CRM-399): a report on one module can test, group by and sort
 * by the fields of the records its own records link to (an opportunity's organization, its Billing City), one link
 * away. A link is a field that holds another record's id (`RECORD_LINK_FIELDS`, or a custom "Record link" field).
 *
 * The linked module is read through its own list engine (`RelatedSource`): its table, its live records the reader may
 * view, and its filter fields. So a linked record the reader can't view counts as no linked record at all.
 *
 * Two modules may share a table alias (opportunities and organizations are both `[o]`) and a module may link to
 * itself, so the linked table never joins the outer query by name: a condition is `<outer id> IN (SELECT id …)`, where
 * the outer id sits outside the subquery, and a value is read through a derived table (`[rel]`), whose inner alias the
 * outer id can't be confused with.
 */

export const RELATED_PREFIX = 'rel.';

/** `rel.<link>.<key>`: the field `key` of the record the field `link` points to. */
export const relatedKey = (link: string, key: string) => `${RELATED_PREFIX}${link}.${key}`;

/** The link and the linked module's own key of a related key; null for any other key. Field keys hold no dot. */
export function splitRelatedKey(key: string): { link: string; key: string } | null {
    if (!key.startsWith(RELATED_PREFIX)) return null;
    const dot = key.indexOf('.', RELATED_PREFIX.length);
    if (dot <= RELATED_PREFIX.length || dot === key.length - 1) return null;
    return { link: key.slice(RELATED_PREFIX.length, dot), key: key.slice(dot + 1) };
}

/** A module's table as the far side of a link: what a query on another module needs to read it. */
export interface RelatedSource {
    /** `[dbo].[Organization] AS [o]`. */
    from: Prisma.Sql;
    alias: string;
    /** Its live records the reader may view (written against `alias`). */
    scope: Prisma.Sql;
    /** Its filter fields, by their own keys. */
    fields: ReadonlyMap<string, SqlFilterField>;
    /** Form field key → label, for messages. */
    labels: ReadonlyMap<string, string>;
    /** A field's value as grouping text (a date field's period key), or null when it can't group. */
    groupExpr: (group: { fieldKey: string; bucket?: DateBucket }, offsetMinutes: number) => Prisma.Sql | null;
    /** A sort key's value, or null when it can't sort. */
    sortExpr: (sortBy: string) => Prisma.Sql | null;
    /** A number field's value or a built-in total (`builtin.grandTotal`), or null when it has none of that key. */
    amountExpr: (key: string) => Prisma.Sql | null;
    /** The id its records hold of the record a link field of theirs points to (`linkIdSql`), or null. */
    linkId: (link: LinkId) => Prisma.Sql | null;
    /** A plain column of its table, or null when there is none of that name. */
    column: (name: string) => Prisma.Sql | null;
}

/** Where a record keeps a linked record's id: the column `idKey`, or with `inValue` inside the custom field `key`'s `{ id, label }`. */
export interface LinkId {
    key: string;
    idKey: string;
    inValue?: boolean;
}

/** A link of a module that a query follows: `key` is the linking field's (`organizationName`), the `<link>` of the related keys. */
export interface RelatedLink extends LinkId {
    /** How the link reads in messages ("Organization"). */
    label: string;
    source: RelatedSource;
}

/** A link with the outer record's linked id as SQL. */
export interface BoundLink extends RelatedLink {
    id: Prisma.Sql;
}

/** A table as a link is read from it: its alias, its columns and the column holding the custom fields' JSON. */
export interface LinkingTable {
    alias: string;
    columns: ReadonlySet<string>;
    customDataColumn: string;
}

/**
 * The linked id a record of `table` holds: the column `idKey`, or the `id` of a custom "Record link" value. Null when
 * the table has no such column.
 */
export function linkIdSql(table: LinkingTable, link: LinkId): Prisma.Sql | null {
    if (link.inValue) {
        const value = jsonValue(col(table.alias, table.customDataColumn), link.key);
        return Prisma.sql`JSON_VALUE(CASE WHEN ISJSON(${value}) = 1 THEN ${value} END, '$.id')`;
    }
    return table.columns.has(link.idKey) ? col(table.alias, link.idKey) : null;
}

/** The link against the outer table (`linkIdSql`); null when the table has no such column. */
export function bindLink(outer: LinkingTable, link: RelatedLink): BoundLink | null {
    const id = linkIdSql(outer, link);
    return id ? { ...link, id } : null;
}

/** An id read out of JSON carries the JSON text's collation: both sides are compared in the database's. */
const collated = (link: BoundLink, expr: Prisma.Sql) => (link.inValue ? Prisma.sql`${expr} COLLATE DATABASE_DEFAULT` : expr);

/** The outer record links to a record the reader may view that `where` (written against the source's alias) keeps. */
export function linkedWhere(link: BoundLink, where: Prisma.Sql): Prisma.Sql {
    const { source } = link;
    return Prisma.sql`${collated(link, link.id)} IN (SELECT ${collated(link, col(source.alias, 'id'))} FROM ${source.from} WHERE (${source.scope}) AND (${where}))`;
}

/** `expr` (written against the source's alias) of the linked record; NULL without one the reader may view. */
export function linkedScalar(link: BoundLink, expr: Prisma.Sql): Prisma.Sql {
    const { source } = link;
    return Prisma.sql`(SELECT [rel].[v] FROM (SELECT ${col(source.alias, 'id')} AS [id], ${expr} AS [v] FROM ${source.from} WHERE (${source.scope})) AS [rel] WHERE ${collated(link, Prisma.sql`[rel].[id]`)} = ${collated(link, link.id)})`;
}

/** Negations and the test they negate: "is not X" also holds for a record with no linked record. */
const NEGATED: Partial<Record<ConditionOperator, ConditionOperator>> = { not_in: 'in', not_contains: 'contains', not_equals: 'equals', empty: 'not_empty' };

/**
 * A linked module's filter field as a field of the outer module: the outer record links to a record the field's test
 * holds for. A negation ("is none of", "does not contain", "is not", "is empty") is the opposite of its positive test,
 * so it also keeps the records that link to nothing.
 */
export function relatedFilterField(key: string, link: BoundLink, field: SqlFilterField): SqlFilterField {
    return {
        key,
        kind: field.kind,
        match: (c, ctx) => {
            const positive = NEGATED[c.op];
            const inner = field.match(positive ? { ...c, op: positive } : c, ctx);
            if (!inner) return null;
            const linked = linkedWhere(link, inner);
            return positive ? notSql(linked) : linked;
        },
    };
}
