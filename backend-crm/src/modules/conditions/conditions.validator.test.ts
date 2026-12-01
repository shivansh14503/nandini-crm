import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ZodError } from 'zod';
import { HttpError } from '../../utils/httpError.js';
import { assertValidConditions, businessConditionContext, conditionGroupSchema } from './conditions.validator.js';
import { FILTER_OPERATORS } from '../table-filters/tableFilter.validator.js';
import { CONDITION_OPERATORS, type ConditionField } from './core/conditions.js';

const FIELDS: ConditionField[] = [
    { key: 'status', label: 'Status', kind: 'options' },
    { key: 'amount', label: 'Amount', kind: 'number' },
];

describe('conditions.validator', () => {
    it('knows every Filter dialog operator, in the same order, so a filter reads as a rule', () => {
        assert.deepEqual(CONDITION_OPERATORS.slice(0, FILTER_OPERATORS.length), [...FILTER_OPERATORS]);
    });

    it('parses nested groups and rejects unknown operators and match modes', () => {
        const tree = { match: 'all', conditions: [{ field: 'status', op: 'in', values: ['New'] }, { match: 'any', conditions: [{ field: 'amount', op: 'gte', value: '5' }] }] };
        assert.deepEqual(conditionGroupSchema.parse(tree), tree);
        assert.throws(() => conditionGroupSchema.parse({ match: 'all', conditions: [{ field: 'status', op: 'matches', value: 'x' }] }), ZodError);
        assert.throws(() => conditionGroupSchema.parse({ match: 'xor', conditions: [] }), ZodError);
    });

    it('answers 400 with a path per problem', () => {
        try {
            assertValidConditions({ match: 'all', conditions: [{ field: 'status', op: 'in', values: ['New'] }, { match: 'any', conditions: [{ field: 'amount', op: 'gte' }] }] }, FIELDS);
            assert.fail('expected a 400');
        } catch (err) {
            assert.ok(err instanceof HttpError);
            assert.equal(err.statusCode, 400);
            assert.equal(err.code, 'VALIDATION_ERROR');
            assert.deepEqual(err.errors, [{ message: 'Enter a number for Amount.', path: ['conditions', 'conditions', '1', 'conditions', '0'] }]);
        }
        assertValidConditions({ match: 'all', conditions: [] }, FIELDS);
    });

    it('evaluates on the business calendar', () => {
        const ctx = businessConditionContext((r, k) => (r as Record<string, unknown>)[k]);
        assert.match(ctx.today, /^\d{4}-\d{2}-\d{2}$/);
        assert.ok(ctx.timeZone);
        assert.equal(ctx.previous, undefined);
    });
});
