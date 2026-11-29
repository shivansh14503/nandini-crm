import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_RESOLVE_LIMIT, MAX_ROWS_BY_IDS, resolveBodySchema, rowsBodySchema, sameLabel } from './listEngine.js';

describe('POST /rows body', () => {
    it('takes up to 1,000 trimmed ids', () => {
        assert.deepEqual(rowsBodySchema.parse({ ids: [' a ', 'b'] }).ids, ['a', 'b']);
        assert.deepEqual(rowsBodySchema.parse({ ids: [] }).ids, []);
        assert.throws(() => rowsBodySchema.parse({ ids: Array.from({ length: MAX_ROWS_BY_IDS + 1 }, (_, i) => `id-${i}`) }));
        assert.throws(() => rowsBodySchema.parse({ ids: [''] }));
        assert.throws(() => rowsBodySchema.parse({}));
    });
});

describe('POST /resolve body', () => {
    it('trims the value, needs one, and keeps the limit between 1 and 5 (default 1)', () => {
        const body = resolveBodySchema.parse({ value: '  ABC Pvt Ltd ' });
        assert.equal(body.value, 'ABC Pvt Ltd');
        assert.equal(body.limit, 1);
        assert.equal(resolveBodySchema.parse({ value: 'x', limit: 3 }).limit, 3);
        // Out of range falls back to the default rather than failing the form's lookup.
        assert.equal(resolveBodySchema.parse({ value: 'x', limit: 99 }).limit, 1);
        assert.ok(MAX_RESOLVE_LIMIT === 5);
        assert.throws(() => resolveBodySchema.parse({ value: '   ' }));
        assert.throws(() => resolveBodySchema.parse({ value: 'x'.repeat(201) }));
    });

    it('accepts Filter dialog criteria to narrow and to prefer', () => {
        const body = resolveBodySchema.parse({
            value: 'Tally',
            criteria: { conditions: { status: { op: 'in', values: ['Active'] } } },
            prefer: { conditions: { organizationName: { op: 'contains', value: 'ACME' } } },
        });
        assert.deepEqual(Object.keys(body.criteria?.conditions ?? {}), ['status']);
        assert.deepEqual(Object.keys(body.prefer?.conditions ?? {}), ['organizationName']);
    });
});

describe('sameLabel', () => {
    it('compares trimmed and case-insensitively, as the pickers did', () => {
        assert.ok(sameLabel('  Rajesh Sharma ', 'rajesh sharma'));
        assert.ok(!sameLabel('Rajesh Sharma', 'Rajesh'));
        assert.ok(!sameLabel(null, 'x'));
    });
});
