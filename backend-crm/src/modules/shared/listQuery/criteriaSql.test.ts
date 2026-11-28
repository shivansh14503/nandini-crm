import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Prisma } from '../../../generated/prisma/client.js';
import {
    booleanField,
    col,
    compileCriteria,
    dateField,
    dateRange,
    daysSinceField,
    escapeLike,
    isConditionComplete,
    jsonPath,
    numberField,
    optionsField,
    textField,
    type CriteriaContext,
    type SqlFilterField,
} from './criteriaSql.js';

const ctx: CriteriaContext = { today: '2026-11-28', timeZone: 'Asia/Kolkata' };
const fields = (...list: SqlFilterField[]) => new Map(list.map((f) => [f.key, f]));
const sqlOf = (parts: Prisma.Sql[]) => Prisma.join(parts, ' AND ');

describe('dateRange (mirrors the Filter dialog)', () => {
    it('resolves relative ranges on the business calendar', () => {
        assert.deepEqual(dateRange({ op: 'today' }, ctx.today), ['2026-11-28', '2026-11-28']);
        assert.deepEqual(dateRange({ op: 'yesterday' }, ctx.today), ['2026-11-27', '2026-11-27']);
        assert.deepEqual(dateRange({ op: 'last_7_days' }, ctx.today), ['2026-11-22', '2026-11-28']);
        assert.deepEqual(dateRange({ op: 'next_7_days' }, ctx.today), ['2026-11-28', '2026-12-04']);
        // 2026-11-28 is a Saturday: the week runs Monday 23rd to Sunday 29th.
        assert.deepEqual(dateRange({ op: 'this_week' }, ctx.today), ['2026-11-23', '2026-11-29']);
        assert.deepEqual(dateRange({ op: 'this_month' }, ctx.today), ['2026-11-01', '2026-11-30']);
    });

    it('handles fixed dates, open ends and reversed between', () => {
        assert.deepEqual(dateRange({ op: 'before', value: '2026-03-01' }, ctx.today), ['', '2026-02-28']);
        assert.deepEqual(dateRange({ op: 'after', value: '2026-12-31' }, ctx.today), ['2027-01-01', '']);
        assert.deepEqual(dateRange({ op: 'between', value: '2026-05-10', value2: '2026-05-01' }, ctx.today), ['2026-05-01', '2026-05-10']);
        assert.deepEqual(dateRange({ op: 'between', value2: '2026-05-01' }, ctx.today), ['', '2026-05-01']);
        assert.equal(dateRange({ op: 'equals', value: 'not-a-date' }, ctx.today), undefined);
    });
});

describe('isConditionComplete', () => {
    it('ignores incomplete conditions', () => {
        assert.equal(isConditionComplete('options', { op: 'in', values: [] }, ctx.today), false);
        assert.equal(isConditionComplete('text', { op: 'contains', value: '  ' }, ctx.today), false);
        assert.equal(isConditionComplete('number', { op: 'gte', value: 'abc' }, ctx.today), false);
        assert.equal(isConditionComplete('boolean', { op: 'is', value: 'maybe' }, ctx.today), false);
        assert.equal(isConditionComplete('days', { op: 'lte', value: '30' }, ctx.today), true);
    });
});

describe('compileCriteria', () => {
    const status = optionsField('status', { scalar: col('l', 'status') });
    const name = textField('name', { scalar: col('l', 'name') });
    const mobile = textField('mobile', { scalar: col('l', 'mobile') }, { digitsOnly: true });
    const products = optionsField('productCategory', { jsonArray: col('l', 'productCategoryJson') });
    const owner = optionsField('assignedTo', { scalar: col('l', 'assignedTo') }, { aliases: (v) => (v === 'asha' ? ['Asha Rao'] : []) });

    it('skips unknown fields and incomplete conditions', () => {
        const out = compileCriteria(
            { conditions: { nope: { op: 'in', values: ['x'] }, status: { op: 'in', values: [] }, name: { op: 'contains', value: '' } } },
            fields(status, name),
            ctx
        );
        assert.equal(out.length, 0);
    });

    it('binds option values as one JSON parameter, with aliases', () => {
        const out = compileCriteria({ conditions: { assignedTo: { op: 'in', values: ['asha', 'ravi'] } } }, fields(owner), ctx);
        const sql = sqlOf(out);
        assert.match(sql.sql, /\[l\]\.\[assignedTo\]/);
        // The whole pick list is one JSON parameter (no 2,100-parameter limit).
        assert.match(sql.sql, /OPENJSON\(\?\) WITH/);
        assert.deepEqual(sql.values, [JSON.stringify(['asha', 'Asha Rao', 'ravi'])]);
    });

    it('matches JSON array elements through OPENJSON', () => {
        const sql = sqlOf(compileCriteria({ conditions: { productCategory: { op: 'in', values: ['Tally'] } } }, fields(products), ctx));
        assert.match(sql.sql, /OPENJSON/);
        assert.deepEqual(sql.values, [JSON.stringify(['Tally'])]);
    });

    it('escapes LIKE wildcards in text and compares phones on digits', () => {
        const text = sqlOf(compileCriteria({ conditions: { name: { op: 'contains', value: '50%_off' } } }, fields(name), ctx));
        assert.deepEqual(text.values, ['%50[%][_]off%']);
        const phone = sqlOf(compileCriteria({ conditions: { mobile: { op: 'contains', value: '+91 98110-12' } } }, fields(mobile), ctx));
        assert.match(phone.sql, /REPLACE/);
        assert.ok(phone.values.includes('%919811012%'));
    });

    it('turns number, boolean and date conditions into SQL', () => {
        const amount = numberField('turnover', col('l', 'turnover'));
        const converted = booleanField('converted', Prisma.sql`[l].[status] = 'Converted'`);
        const created = dateField('createdAt', col('l', 'createdAt'), 'timestamp');
        const followup = dateField('nextFollowupDate', col('l', 'nextFollowupDate'), 'day');
        const out = sqlOf(
            compileCriteria(
                {
                    conditions: {
                        turnover: { op: 'gte', value: '1000' },
                        converted: { op: 'is', value: 'no' },
                        createdAt: { op: 'today' },
                        nextFollowupDate: { op: 'before', value: '2026-12-01' },
                    },
                },
                fields(amount, converted, created, followup),
                ctx
            )
        );
        assert.match(out.sql, /TRY_CONVERT/);
        assert.match(out.sql, /NOT \(\[l\]\.\[status\] = 'Converted'\)/);
        // IST midnight of the 28th and of the 29th, as UTC instants.
        assert.ok(out.values.some((v) => v instanceof Date && v.toISOString() === '2026-11-27T18:30:00.000Z'));
        assert.ok(out.values.some((v) => v instanceof Date && v.toISOString() === '2026-11-28T18:30:00.000Z'));
        assert.ok(out.values.includes('2026-11-30'));
    });

    it('compares days-since on the timestamp column', () => {
        const age = daysSinceField('ageDays', col('l', 'createdAt'));
        // At least 30 days old: created before the start of 30 Oct (IST), i.e. on or before 29 Oct.
        const sql = sqlOf(compileCriteria({ conditions: { ageDays: { op: 'gte', value: '30' } } }, fields(age), ctx));
        assert.match(sql.sql, /\[l\]\.\[createdAt\] < \?/);
        assert.equal((sql.values[0] as Date).toISOString(), '2026-10-29T18:30:00.000Z');
    });

    it('treats fractional ages as whole days', () => {
        const age = daysSinceField('ageDays', col('l', 'createdAt'));
        const exact = sqlOf(compileCriteria({ conditions: { ageDays: { op: 'equals', value: '2.5' } } }, fields(age), ctx));
        assert.match(exact.sql, /1 = 0/);
        // At least 2.5 days = at least 3 days: created before the start of 26 Nov (IST).
        const atLeast = sqlOf(compileCriteria({ conditions: { ageDays: { op: 'gte', value: '2.5' } } }, fields(age), ctx));
        assert.equal((atLeast.values[0] as Date).toISOString(), '2026-11-25T18:30:00.000Z');
    });
});

describe('helpers', () => {
    it('quotes JSON paths and LIKE patterns', () => {
        assert.equal(jsonPath('gst_no'), '$."gst_no"');
        assert.equal(jsonPath('a"b'), '$."a\\"b"');
        assert.equal(escapeLike('[x]'), '[[]x]');
    });
});
