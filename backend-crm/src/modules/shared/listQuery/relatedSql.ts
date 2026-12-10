import { Prisma } from '../../../generated/prisma/client.js';
import type { ConditionOperator } from '../../conditions/core/conditions.js';
import { col, jsonValue, notSql, type SqlFilterField } from './criteriaSql.js';
import type { DateBucket } from './reportSql.js';

/**
 * Fields of related records in a list query (RPT-06, Jira CRM-399; nested in both directions since CRM-406): a report
 * on one module can show, test, group by, total and sort by the fields of the records around its own, any number of
 * links away. A link is a field that holds another record's id (`RECORD_LINK_FIELDS`, or a custom "Record link"
 * field), followed either way:
 *
 *   - to the one record a field points to (an opportunity's organization), or
 *   - to the many records whose field points here (an opportunity's quotations).
 *
 * A path of such links is a `RelatedLink`, named by its token (`organizationName`,
 * `quotations:opportunityName`, `organizationName>contacts:organizationName`); its fields are `rel.<token>.<key>`.
 *
 * Every module on a path is read through its own list engine (`RelatedSource`): its table, its live records the reader
 * may view, and its filter fields. So a related record the reader can't view counts as no record at all.
 *
 * Two modules may share a table alias (opportunities and organizations are both `[o]`) and a module may link to
 * itself, so a related table never meets the outer query by name: each is read as a derived table with an alias of its
 * own (`[j0]`, `[j1]`, …), which hands out the id, the ids its own links hold and every value asked of it as columns
 * (`linkPlan`).
 *
 * The links a query *shows* (its columns, sort, groupings and totals name them) are LEFT JOINed: a record with three
 * quotations is three rows, one with none is one row with blanks. A link only the conditions name is not joined: its
 * condition holds when some record along it passes (EXISTS), so it never multiplies the rows.
 */

export const RELATED_PREFIX = 'rel.';

/** Between the links of a path's token. */
export const PATH_SEPARATOR = '>';
/** In a link followed backwards: `<module of the records that point here>:<their field>`. */
export const CHILD_SEPARATOR = ':';
/** The most links one path follows. */
export const MAX_PATH_LINKS = 4;

/** `rel.<token>.<key>`: the field `key` of the record at the end of the path `token`. */
export const relatedKey = (link: string, key: string) => `${RELATED_PREFIX}${link}.${key}`;

/** The path's token and the far module's own key of a related key; null for any other key. Tokens hold no dot. */
export function splitRelatedKey(key: string): { link: string; key: string } | null {
    if (!key.startsWith(RELATED_PREFIX)) return null;
    const dot = key.indexOf('.', RELATED_PREFIX.length);
    if (dot <= RELATED_PREFIX.length || dot === key.length - 1) return null;
    return { link: key.slice(RELATED_PREFIX.length, dot), key: key.slice(dot + 1) };
}

/** The token of the path a path hangs from; null for a path of one link. */
export function parentPath(token: string): string | null {
    const cut = token.lastIndexOf(PATH_SEPARATOR);
    return cut < 0 ? null : token.slice(0, cut);
}

/** A path and every path it hangs from, the shortest first. */
export function pathAndAncestors(token: string): string[] {
    const parent = parentPath(token);
    return parent === null ? [token] : [...pathAndAncestors(parent), token];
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

/** A link field that may point to several modules (an activity's Related To). */
export interface ChildLink extends LinkId {
    /**
     * The linking record's column naming the module its link points to: only the records whose column holds `module`
     * point to that module's records.
     */
    moduleKey?: string;
    module?: string;
}

/** One path of links a query follows, as the engine reads it. Paths are listed parents first. */
export interface RelatedLink {
    /** The path's token: the `<token>` of its related keys. */
    key: string;
    /** The path it hangs from; null when it starts at the query's own records. */
    parent: string | null;
    /** How the path reads in messages ("Organization › Contacts"). */
    label: string;
    /**
     * Which way its last link is followed. False: the parent's field `link` points to this one record. True: this
     * module's field `link` points to the parent, so there may be many records.
     */
    many: boolean;
    link: ChildLink;
    source: RelatedSource;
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

/** On a report's row: the id of its record (or null) of each path the report shows, by token. */
export const LINKED_IDS = Symbol('linkedIds');
export type LinkedIds = Record<string, string | null>;

/** A related table being read: its alias in the query and the values asked of it so far. */
interface Slot {
    link: RelatedLink;
    alias: string;
    values: Prisma.Sql[];
}

/** How a query reads its related records: built once per query, before its WHERE, ORDER BY and FROM. */
export interface LinkPlan {
    /** The paths the query can follow (those whose link columns exist), by token. */
    links: ReadonlyMap<string, RelatedLink>;
    /**
     * `expr` (written against the path's source alias) of the row's record at the end of a shown path; NULL in a row
     * without one. Null for a path the query doesn't show.
     */
    value(key: string, expr: Prisma.Sql): Prisma.Sql | null;
    /**
     * Whether the record at the end of the path passes `where` (written against the path's source alias): the row's
     * own record of a shown path, else some record along the path. Null for an unknown path.
     */
    test(key: string, where: Prisma.Sql): Prisma.Sql | null;
    /** The shown paths, parents first: each row holds one record (or none) of each. */
    shown: readonly string[];
    /** The id of the row's record of each shown path, in `shown` order. */
    ids(): Prisma.Sql[];
    /** The LEFT JOINs of the shown paths, to follow the query's own FROM. Call it last: it holds every value asked for. */
    joins(): Prisma.Sql;
}

const raw = (alias: string, column: string) => Prisma.raw(`[${alias}].[${column}]`);

/**
 * Plans how a query on `outer` reads `links`; `shown` are the tokens of the paths its rows list (each with the paths
 * it hangs from). A path whose link column is gone is left out, with every path that hangs from it.
 */
export function linkPlan(outer: LinkingTable, links: readonly RelatedLink[], shown: Iterable<string> = []): LinkPlan {
    const known = new Map<string, RelatedLink>();
    for (const link of links) {
        const parent = link.parent === null ? null : known.get(link.parent);
        if (parent === undefined) continue;
        const reachable = link.many
            ? link.source.linkId(link.link) && (!link.link.moduleKey || (link.link.module && link.source.column(link.link.moduleKey)))
            : parent
              ? parent.source.linkId(link.link)
              : linkIdSql(outer, link.link);
        if (reachable) known.set(link.key, link);
    }

    const wanted = new Set([...shown].flatMap(pathAndAncestors));
    const joined = new Map<string, Slot>();
    for (const link of known.values()) {
        if (wanted.has(link.key) && (link.parent === null || joined.has(link.parent))) joined.set(link.key, { link, alias: `j${joined.size}`, values: [] });
    }

    /** A value of a slot's records, handed out of its derived table as a column. */
    const column = (slot: Slot, expr: Prisma.Sql) => {
        slot.values.push(expr);
        return raw(slot.alias, `v${slot.values.length - 1}`);
    };

    /** An id read out of JSON carries the JSON text's collation: both sides are compared in the database's. */
    const same = (link: RelatedLink, a: Prisma.Sql, b: Prisma.Sql) => (link.link.inValue ? Prisma.sql`${a} COLLATE DATABASE_DEFAULT = ${b} COLLATE DATABASE_DEFAULT` : Prisma.sql`${a} = ${b}`);

    /** How a slot's records meet the records they hang from: `parent` is that slot, null for the query's own table. */
    function meets(slot: Slot, parent: Slot | null): Prisma.Sql {
        const { link } = slot;
        if (link.many) return same(link, raw(slot.alias, 'k'), parent ? raw(parent.alias, 'id') : col(outer.alias, 'id'));
        // Reachable (checked above), so the linking id is there.
        const held = parent ? column(parent, parent.link.source.linkId(link.link)!) : linkIdSql(outer, link.link)!;
        return same(link, raw(slot.alias, 'id'), held);
    }

    /** A slot's module as a derived table: its viewable records with their id, the id they point to, and the values asked of it. */
    function table(slot: Slot): Prisma.Sql {
        const { link } = slot;
        const { source } = link;
        const columns = [Prisma.sql`${col(source.alias, 'id')} AS [id]`];
        const where = [Prisma.sql`(${source.scope})`];
        if (link.many) {
            columns.push(Prisma.sql`${source.linkId(link.link)!} AS [k]`);
            if (link.link.moduleKey) where.push(Prisma.sql`${source.column(link.link.moduleKey)!} = ${link.link.module}`);
        }
        slot.values.forEach((value, i) => columns.push(Prisma.sql`${value} AS ${Prisma.raw(`[v${i}]`)}`));
        return Prisma.sql`(SELECT ${Prisma.join(columns, ', ')} FROM ${source.from} WHERE ${Prisma.join(where, ' AND ')}) AS ${Prisma.raw(`[${slot.alias}]`)}`;
    }

    // Aliases of the tables read inside conditions, unique across the query.
    let inner = 0;

    return {
        links: known,
        shown: [...joined.keys()],
        value(key, expr) {
            const slot = joined.get(key);
            return slot ? column(slot, expr) : null;
        },
        test(key, where) {
            const shownSlot = joined.get(key);
            // ISNULL: a row without a record of the path fails the test, so its negation keeps the row.
            if (shownSlot) return Prisma.sql`ISNULL(${column(shownSlot, Prisma.sql`CASE WHEN ${where} THEN 1 ELSE 0 END`)}, 0) = 1`;
            const link = known.get(key);
            if (!link) return null;
            // The paths from the nearest shown one (or the query's own records) down to this one, each a table of its own.
            const chain: Slot[] = [];
            let from: Slot | null = null;
            for (let at: RelatedLink | undefined = link; at; at = at.parent === null ? undefined : known.get(at.parent)) {
                const slot = joined.get(at.key);
                if (slot) {
                    from = slot;
                    break;
                }
                chain.unshift({ link: at, alias: `x${inner++}`, values: [] });
            }
            const last = chain[chain.length - 1];
            const passes = Prisma.sql`${column(last, Prisma.sql`CASE WHEN ${where} THEN 1 ELSE 0 END`)} = 1`;
            const ons = chain.map((slot, i) => meets(slot, i === 0 ? from : chain[i - 1]));
            const tables = chain.map((slot, i) => (i === 0 ? table(slot) : Prisma.sql`INNER JOIN ${table(slot)} ON ${ons[i]}`));
            return Prisma.sql`EXISTS (SELECT 1 FROM ${Prisma.join(tables, ' ')} WHERE ${ons[0]} AND ${passes})`;
        },
        ids: () => [...joined.values()].map((slot) => raw(slot.alias, 'id')),
        joins() {
            const slots = [...joined.values()];
            if (slots.length === 0) return Prisma.empty;
            // Every ON first: it may ask the parent's table for the id its link holds.
            const ons = slots.map((slot) => meets(slot, slot.link.parent === null ? null : joined.get(slot.link.parent)!));
            return Prisma.sql` ${Prisma.join(
                slots.map((slot, i) => Prisma.sql`LEFT JOIN ${table(slot)} ON ${ons[i]}`),
                ' ',
            )}`;
        },
    };
}

/** Negations and the test they negate: "is not X" also holds for a record with no related record. */
const NEGATED: Partial<Record<ConditionOperator, ConditionOperator>> = { not_in: 'in', not_contains: 'contains', not_equals: 'equals', empty: 'not_empty' };

/**
 * A related module's filter field as a field of the outer module: the record at the end of the path passes the
 * field's test. A negation ("is none of", "does not contain", "is not", "is empty") is the opposite of its positive
 * test, so it also keeps the rows with no related record.
 */
export function relatedFilterField(key: string, plan: LinkPlan, link: string, field: SqlFilterField): SqlFilterField {
    return {
        key,
        kind: field.kind,
        match: (c, ctx) => {
            const positive = NEGATED[c.op];
            const inner = field.match(positive ? { ...c, op: positive } : c, ctx);
            if (!inner) return null;
            const passes = plan.test(link, inner);
            if (!passes) return null;
            return positive ? notSql(passes) : passes;
        },
    };
}
