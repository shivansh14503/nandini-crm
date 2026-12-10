import { Prisma } from '../../../generated/prisma/client.js';
import type { ConditionGroup } from '../../conditions/core/conditions.js';
import { compileConditionTree } from './conditionSql.js';
import { numberOf, type CriteriaContext } from './criteriaSql.js';
import type { LinkId, RelatedSource } from './relatedSql.js';
import { measureSql, type MeasureFn } from './reportSql.js';

/**
 * Totals of child records in a list query (RPT-08, Jira CRM-401): for each record of a module, the number of records
 * of another module that link to it, or the sum / average / lowest / highest of a number field of theirs (each
 * organization's open opportunities and their value; leads with no follow-up planned). It is RPT-06 the other way
 * round: there a record reads the one record it points to, here it reads the many that point to it.
 *
 * The child module is read through its own list engine (`RelatedSource`): its live records the reader may view, kept by
 * the total's own conditions over the child's filter fields. A total is one number per outer record, so it can be a
 * column, a sort key, a condition (as a number field) and a summary's total.
 *
 * As in relatedSql.ts, the child table never joins the outer query by name (two modules may share an alias, and a
 * module may link to itself): its rows are read through a derived table (`[ch]`), and the outer id sits outside it.
 */

export const CHILD_PREFIX = 'child.';

/** `child.<id>`: the total `id` of a report. */
export const childKey = (id: string) => `${CHILD_PREFIX}${id}`;

/** The total's id of a child key; null for any other key. */
export const splitChildKey = (key: string): string | null => (key.startsWith(CHILD_PREFIX) && key.length > CHILD_PREFIX.length ? key.slice(CHILD_PREFIX.length) : null);

export const CHILD_FNS = ['count', 'sum', 'avg', 'min', 'max'] as const;
export type ChildFn = 'count' | MeasureFn;

/** How a child module's records point to the outer record: a link field of theirs. */
export interface ChildLink extends LinkId {
    /**
     * The child's column naming the module its link points to (an activity's Related To can point to several): only
     * the records whose column holds `module` are this module's.
     */
    moduleKey?: string;
    module?: string;
}

/** One total of child records a query works out per outer record. */
export interface ChildTotal {
    /** The `<id>` of its key. */
    id: string;
    /** How it reads in messages ("Number of Opportunities"). */
    label: string;
    fn: ChildFn;
    /** The child's number field or built-in total; not for a count. */
    fieldKey?: string | null;
    /** Which child records count: a tree over the child's own filter fields; null = all of them. */
    conditions: ConditionGroup | null;
    link: ChildLink;
    source: RelatedSource;
}

/**
 * The total as one value per outer record whose id is `outerId` (written against the outer table). A count or a sum
 * of no records is 0; an average, lowest or highest of none is NULL. Null when the child can't be read as asked: its
 * link column or its number field is gone.
 */
export function childTotalSql(total: ChildTotal, outerId: Prisma.Sql, ctx: CriteriaContext): Prisma.Sql | null {
    const { source, link } = total;
    const parent = source.linkId(link);
    if (!parent) return null;
    const where: Prisma.Sql[] = [Prisma.sql`(${source.scope})`];
    if (link.moduleKey) {
        const column = source.column(link.moduleKey);
        if (!column || !link.module) return null;
        where.push(Prisma.sql`${column} = ${link.module}`);
    }
    const kept = compileConditionTree(total.conditions, source.fields, ctx);
    if (kept) where.push(Prisma.sql`(${kept})`);

    let value = Prisma.sql`1`;
    let result = Prisma.sql`COUNT(*)`;
    if (total.fn !== 'count') {
        const amount = total.fieldKey ? source.amountExpr(total.fieldKey) : null;
        if (!amount) return null;
        value = numberOf(amount);
        const figure = measureSql(total.fn, Prisma.raw('[ch].[v]'));
        result = total.fn === 'sum' ? Prisma.sql`ISNULL(${figure}, 0)` : figure;
    }
    // An id read out of JSON carries the JSON text's collation: both sides are compared in the database's.
    const same = link.inValue ? Prisma.sql`[ch].[k] COLLATE DATABASE_DEFAULT = ${outerId} COLLATE DATABASE_DEFAULT` : Prisma.sql`[ch].[k] = ${outerId}`;
    return Prisma.sql`(SELECT ${result} FROM (SELECT ${parent} AS [k], ${value} AS [v] FROM ${source.from} WHERE ${Prisma.join(where, ' AND ')}) AS [ch] WHERE ${same})`;
}
