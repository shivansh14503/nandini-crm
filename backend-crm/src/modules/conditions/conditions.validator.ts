import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { HttpError } from '../../utils/httpError.js';
import { businessNow } from '../../validators/notInPast.js';
import {
    CONDITION_OPERATORS,
    MAX_DEPTH,
    MAX_RULES,
    validateConditions,
    type ConditionContext,
    type ConditionField,
    type ConditionGroup,
    type ConditionNode,
} from './core/conditions.js';

/**
 * Server side of the condition engine (admin plan F-02): the stored shape of a condition tree, the check a rule save
 * runs against its module's fields, and the business-calendar context rules evaluate with. The engine itself is the
 * shared core (./core/conditions.ts).
 */

const ruleSchema = z.object({
    field: z.string().trim().min(1).max(100),
    op: z.enum(CONDITION_OPERATORS),
    values: z.array(z.string().max(200)).max(200).optional(),
    value: z.string().max(200).optional(),
    value2: z.string().max(200).optional(),
});

/** A condition tree as stored with a rule (shape only; `assertValidConditions` checks it against the fields). */
export const conditionGroupSchema: z.ZodType<ConditionGroup> = z.lazy(() =>
    z.object({
        match: z.enum(['all', 'any']),
        conditions: z.array(z.union([conditionGroupSchema, ruleSchema]) as z.ZodType<ConditionNode>).max(MAX_RULES),
    }),
);

/**
 * 400 VALIDATION_ERROR listing every problem of the tree for these fields, each with its path under `basePath`
 * (e.g. `['conditions', 'conditions', '1', 'conditions', '0']`), so the rule builder can mark the condition.
 */
export function assertValidConditions(group: ConditionGroup, fields: readonly ConditionField[], basePath: string[] = ['conditions']): void {
    const problems = validateConditions(group, fields);
    if (problems.length === 0) return;
    const errors = problems.map((p) => ({ message: p.message, path: [...basePath, ...p.path.flatMap((i) => ['conditions', String(i)])] }));
    throw new HttpError(problems[0].message, 400, { code: 'VALIDATION_ERROR', errors });
}

/** Evaluation context on the business calendar (today and time zone from the server's BUSINESS_TIMEZONE). */
export function businessConditionContext(getValue: ConditionContext['getValue'], previous?: unknown): ConditionContext {
    return { today: businessNow().slice(0, 10), timeZone: ENV.BUSINESS_TIMEZONE, getValue, previous };
}

export { MAX_DEPTH, MAX_RULES };
