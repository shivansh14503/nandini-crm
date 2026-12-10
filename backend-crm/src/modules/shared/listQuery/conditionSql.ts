import { Prisma } from '../../../generated/prisma/client.js';
import {
    isConditionGroup,
    MAX_DEPTH,
    MAX_RULES,
    OPERATOR_LABELS,
    ruleProblem,
    type ConditionField,
    type ConditionGroup,
    type ConditionOperator,
    type ConditionProblem,
    type ConditionRule,
} from '../../conditions/core/conditions.js';
import type { CriteriaContext, SqlFilterField } from './criteriaSql.js';

/**
 * Condition groups in SQL (RPT-05, Jira CRM-398): compiles a condition engine tree (F-02: Match all / any groups,
 * nested up to MAX_DEPTH) into one predicate over a module's filter fields, so a report can filter with AND / OR in
 * the database. The fields and their operator semantics are the list engine's (`criteriaSql.ts`).
 *
 * As in the engine, a condition that can't be tested (unknown field, missing value, an operator the field doesn't
 * take) holds for no record, and an empty group holds for every record. `conditionTreeProblems` names those
 * conditions, for a save to refuse them.
 */

/** The "changed" tests compare a record with its previous version: a query has no previous version. */
const CHANGE_OPS: ReadonlySet<ConditionOperator> = new Set(['changed', 'changed_to', 'changed_from']);

const NEVER = Prisma.sql`1 = 0`;

/** The fields as the condition engine names them in its messages (`labels`: field key → label; default the key). */
const asConditionField = (field: SqlFilterField, labels?: ReadonlyMap<string, string>): ConditionField => ({
    key: field.key,
    label: labels?.get(field.key) ?? field.key,
    kind: field.kind,
});

/** What stops a rule from being tested in SQL, or undefined; with its predicate when nothing does. */
function compileRule(
    rule: ConditionRule,
    fields: ReadonlyMap<string, SqlFilterField>,
    ctx: CriteriaContext,
    labels?: ReadonlyMap<string, string>,
): { sql: Prisma.Sql; problem?: undefined } | { sql?: undefined; problem: string } {
    const field = fields.get(rule.field);
    const described = field ? asConditionField(field, labels) : undefined;
    const problem = ruleProblem(rule, described);
    if (problem || !field || !described) return { problem: problem ?? `"${rule.field}" is not a field reports can filter by.` };
    const cantTest = `${described.label} can't use "${OPERATOR_LABELS[rule.op] ?? rule.op}" in a report.`;
    if (CHANGE_OPS.has(rule.op)) return { problem: cantTest };
    const sql = field.match(rule, ctx);
    return sql ? { sql } : { problem: cantTest };
}

/** The tree as one predicate (null = no conditions: every record). Conditions that can't be tested match nothing. */
export function compileConditionTree(root: ConditionGroup | null | undefined, fields: ReadonlyMap<string, SqlFilterField>, ctx: CriteriaContext): Prisma.Sql | null {
    if (!root) return null;
    const walk = (group: ConditionGroup, depth: number): Prisma.Sql | null => {
        if (depth > MAX_DEPTH) return NEVER;
        const parts: Prisma.Sql[] = [];
        for (const node of group.conditions) {
            const sql = isConditionGroup(node) ? walk(node, depth + 1) : (compileRule(node, fields, ctx).sql ?? NEVER);
            if (sql) parts.push(Prisma.sql`(${sql})`);
            // An empty group inside "any" holds for every record, so the whole group does.
            else if (group.match === 'any') return null;
        }
        if (parts.length === 0) return null;
        return parts.length === 1 ? parts[0] : Prisma.join(parts, group.match === 'any' ? ' OR ' : ' AND ');
    };
    return walk(root, 1);
}

/** Everything that keeps the tree from running as written, in tree order (paths as `validateConditions`); empty = fine. */
export function conditionTreeProblems(
    root: ConditionGroup | null | undefined,
    fields: ReadonlyMap<string, SqlFilterField>,
    ctx: CriteriaContext,
    labels?: ReadonlyMap<string, string>,
): ConditionProblem[] {
    if (!root) return [];
    const problems: ConditionProblem[] = [];
    let rules = 0;
    const walk = (group: ConditionGroup, path: number[], depth: number) => {
        if (depth > MAX_DEPTH) {
            problems.push({ path, message: `Groups can be nested at most ${MAX_DEPTH} levels deep.` });
            return;
        }
        group.conditions.forEach((node, i) => {
            const here = [...path, i];
            if (isConditionGroup(node)) {
                walk(node, here, depth + 1);
                return;
            }
            rules++;
            const { problem } = compileRule(node, fields, ctx, labels);
            if (problem) problems.push({ path: here, message: problem });
        });
    };
    walk(root, [], 1);
    if (rules > MAX_RULES) problems.push({ path: [], message: `A report can have at most ${MAX_RULES} conditions.` });
    return problems;
}
