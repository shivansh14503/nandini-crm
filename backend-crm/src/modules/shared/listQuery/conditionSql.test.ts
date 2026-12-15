import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ConditionGroup } from '../../conditions/core/conditions.js';
import { compileConditionTree, conditionTreeProblems } from './conditionSql.js';
import { booleanField, col, dateField, daysSinceField, numberField, optionsField, textField, type CriteriaContext, type SqlFilterField } from './criteriaSql.js';

/** RPT-05 (Jira CRM-398): condition groups compiled to SQL over the list engine's filter fields. */

const ctx: CriteriaContext = { today: '2026-11-28', timeZone: 'Asia/Kolkata' };
const fields = new Map<string, SqlFilterField>(
    [
        optionsField('status', { scalar: col('l', 'status') }),
        optionsField('tags', { jsonArray: col('l', 'tagsJson') }),
        optionsField('segments', { customList: { entity: 'Lead', recordId: col('l', 'id'), key: 'segments' } }),
        textField('name', { scalar: col('l', 'name') }),
        textField('mobile', { scalar: col('l', 'mobile') }, { digitsOnly: true }),
        numberField('amount', col('l', 'amount')),
        booleanField('vip', col('l', 'vip')),
        dateField('closeDate', col('l', 'closeDate'), 'day'),
        dateField('createdAt', col('l', 'createdAt'), 'timestamp'),
        daysSinceField('ageDays', col('l', 'createdAt')),
    ].map((f) => [f.key, f]),
);
const all = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'all', conditions });
const any = (...conditions: ConditionGroup['conditions']): ConditionGroup => ({ match: 'any', conditions });
const sqlOf = (tree: ConditionGroup | null) => compileConditionTree(tree, fields, ctx);
const text = (tree: ConditionGroup | null) => sqlOf(tree)?.sql.replace(/\s+/g, ' ') ?? null;

describe('compileConditionTree', () => {
    it('has no predicate without conditions', () => {
        assert.equal(sqlOf(null), null);
        assert.equal(sqlOf(all()), null);
        assert.equal(sqlOf(all(any(), all())), null);
    });

    it('joins a group with AND or OR and brackets nested groups', () => {
        const tree = all({ field: 'status', op: 'in', values: ['New'] }, any({ field: 'amount', op: 'gte', value: '100' }, { field: 'vip', op: 'is', value: 'yes' }));
        const sql = text(tree)!;
        assert.match(sql, /^\(.*\[l\]\.\[status\].*\) AND \(\(.*\[l\]\.\[amount\].*>= \?\) OR \(\[l\]\.\[vip\]\)\)$/);
        assert.deepEqual(sqlOf(tree)!.values, [JSON.stringify(['New']), 100]);
    });

    it('tests the same field more than once', () => {
        const sql = text(any({ field: 'name', op: 'contains', value: 'asha' }, { field: 'name', op: 'contains', value: 'ravi' }))!;
        assert.equal(sql.match(/\[l\]\.\[name\] LIKE \?/g)?.length, 2);
        assert.match(sql, / OR /);
    });

    it('negations hold for records without a value', () => {
        assert.match(text(all({ field: 'status', op: 'not_in', values: ['Lost'] }))!, /CASE WHEN .*\[l\]\.\[status\].* THEN 1 ELSE 0 END = 0/);
        assert.match(text(all({ field: 'name', op: 'not_contains', value: 'test' }))!, /CASE WHEN \[l\]\.\[name\] LIKE \? THEN 1 ELSE 0 END = 0/);
        assert.match(text(all({ field: 'amount', op: 'not_equals', value: '5' }))!, /CASE WHEN .* = \? THEN 1 ELSE 0 END = 0/);
    });

    it('tests empty and not empty by kind', () => {
        assert.match(text(all({ field: 'name', op: 'not_empty' }))!, /NULLIF\(LTRIM\(RTRIM\(CAST\(\[l\]\.\[name\] AS NVARCHAR\(MAX\)\)\)\), N''\) IS NOT NULL/);
        assert.match(text(all({ field: 'tags', op: 'empty' }))!, /CASE WHEN EXISTS \(SELECT 1 FROM OPENJSON/);
        // A custom multi-select: an empty array is empty.
        const segments = sqlOf(all({ field: 'segments', op: 'not_empty' }))!;
        assert.match(segments.sql, /\[cfv\]\.\[jsonType\] = 4 AND EXISTS \(SELECT 1 FROM \[dbo\]\.\[CustomFieldValue\] AS \[cfe\]/);
        assert.deepEqual(segments.values, ['Lead', 'segments', 'Lead', 'segments']);
        assert.match(text(all({ field: 'closeDate', op: 'empty' }))!, /CASE WHEN \[l\]\.\[closeDate\] IS NOT NULL THEN 1 ELSE 0 END = 0/);
        assert.match(text(all({ field: 'amount', op: 'not_empty' }))!, /TRY_CONVERT\(DECIMAL\(19, 4\).* IS NOT NULL/);
    });

    it('compares text as a whole value, phones by digits', () => {
        const name = sqlOf(all({ field: 'name', op: 'equals', value: ' Asha Traders ' }))!;
        assert.match(name.sql, /LTRIM\(RTRIM\(\[l\]\.\[name\]\)\) = \?/);
        assert.deepEqual(name.values, ['Asha Traders']);
        assert.deepEqual(sqlOf(all({ field: 'mobile', op: 'equals', value: '+91 98765-43210' }))!.values, ['919876543210']);
    });

    it('compares numbers: more / less than, between in either order', () => {
        assert.match(text(all({ field: 'amount', op: 'gt', value: '10' }))!, /> \?/);
        assert.match(text(all({ field: 'amount', op: 'lt', value: '10' }))!, /< \?/);
        assert.deepEqual(sqlOf(all({ field: 'amount', op: 'between', value: '900', value2: '100' }))!.values, [100, 900]);
    });

    it('resolves day-count date tests on the business calendar', () => {
        assert.deepEqual(sqlOf(all({ field: 'closeDate', op: 'within_next_days', value: '7' }))!.values, ['2026-11-28', '2026-12-05']);
        assert.deepEqual(sqlOf(all({ field: 'closeDate', op: 'within_last_days', value: '7' }))!.values, ['2026-11-21', '2026-11-28']);
        // More than 30 days ago: on or before the 31st day back.
        assert.deepEqual(sqlOf(all({ field: 'closeDate', op: 'older_than_days', value: '30' }))!.values, ['2026-10-28']);
    });

    it('counts whole days for ages', () => {
        const start = (day: string) => new Date(`${day}T00:00:00+05:30`);
        // Older than 3 days = at least 4: created before the start of day today − 3.
        assert.deepEqual(sqlOf(all({ field: 'ageDays', op: 'gt', value: '3' }))!.values, [start('2026-11-25')]);
        // Less than 3 days = at most 2: created on or after day today − 2.
        assert.deepEqual(sqlOf(all({ field: 'ageDays', op: 'lt', value: '3' }))!.values, [start('2026-11-26')]);
        assert.deepEqual(sqlOf(all({ field: 'ageDays', op: 'between', value: '7', value2: '2' }))!.values, [start('2026-11-27'), start('2026-11-21')]);
    });

    it('matches nothing for a condition it cannot test', () => {
        assert.equal(text(all({ field: 'gone', op: 'in', values: ['x'] })), '(1 = 0)');
        assert.equal(text(all({ field: 'status', op: 'in', values: [] })), '(1 = 0)');
        assert.equal(text(all({ field: 'status', op: 'changed' })), '(1 = 0)');
        // Inside "any", the conditions that can be tested still decide.
        assert.match(text(any({ field: 'gone', op: 'in', values: ['x'] }, { field: 'vip', op: 'is', value: 'yes' }))!, /^\(1 = 0\) OR \(\[l\]\.\[vip\]\)$/);
    });

    it('lets an empty group inside "any" hold for every record', () => {
        assert.equal(sqlOf(any({ field: 'vip', op: 'is', value: 'yes' }, all())), null);
        assert.match(text(all({ field: 'vip', op: 'is', value: 'yes' }, any()))!, /^\(\[l\]\.\[vip\]\)$/);
    });

    it('refuses more than three levels', () => {
        const deep = all(all(all(all({ field: 'vip', op: 'is', value: 'yes' }))));
        assert.equal(text(deep), '(((1 = 0)))');
    });
});

describe('conditionTreeProblems', () => {
    const labels = new Map([['status', 'Status']]);
    const problems = (tree: ConditionGroup) => conditionTreeProblems(tree, fields, ctx, labels);

    it('is empty for a tree that runs as written', () => {
        assert.deepEqual(problems(all({ field: 'status', op: 'not_in', values: ['Lost'] }, any({ field: 'amount', op: 'between', value: '1', value2: '2' }, { field: 'closeDate', op: 'empty' }))), []);
    });

    it('names each condition that cannot run, by its path', () => {
        const out = problems(
            all({ field: 'status', op: 'in', values: [] }, any({ field: 'gone', op: 'contains', value: 'x' }, { field: 'status', op: 'changed' }, { field: 'amount', op: 'contains', value: '1' })),
        );
        assert.deepEqual(
            out.map((p) => p.path),
            [[0], [1, 0], [1, 1], [1, 2]],
        );
        assert.equal(out[0].message, 'Pick at least one value for Status.');
        assert.match(out[1].message, /"gone" is not a field/);
        assert.equal(out[2].message, 'Status can\'t use "changed" in a report.');
        assert.match(out[3].message, /amount can't use "contains"/);
    });

    it('limits the depth and the number of conditions', () => {
        assert.match(problems(all(all(all(all({ field: 'vip', op: 'is', value: 'yes' })))))[0].message, /at most 3 levels/);
        const many = all(...Array.from({ length: 51 }, () => ({ field: 'vip', op: 'is' as const, value: 'yes' })));
        assert.match(problems(many).at(-1)!.message, /at most 50 conditions/);
    });
});
