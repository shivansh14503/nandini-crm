import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isConditionGroup, type ConditionGroup, type ConditionRule } from '../conditions/core/conditions.js';
import { DEFAULT_FIELDS } from '../form-configs/formConfig.defaults.js';
import { reportCatalog } from '../reports/report.catalog.js';
import type { SummaryRow } from '../reports/report.run.js';
import { unknownDefinitionKeys } from '../reports/report.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { periodFieldsOf } from './dashboard.filters.js';
import { GOAL_METRICS, GOAL_REPORTS, goalChanges, goalMonth, goalTargetsSchema, resultOf, standingGoals } from './dashboard.goals.js';

/** Monthly goals (Jira CRM-606): the month, the goal that stands in it, what is counted towards it, what a save changes. */

const configs = BUILT_IN_FORM_CONFIGS;
const rulesOf = (group: ConditionGroup | null | undefined): ConditionRule[] => (group?.conditions ?? []).flatMap((node) => (isConditionGroup(node) ? rulesOf(node) : [node]));
const row = (owner: string, count: number, value: number | null = null): SummaryRow => ({ keys: [{ value: owner, label: owner }], count, values: value === null ? [] : [value] });
const goal = (userId: number, metric: string, month: string, target: number | null) => ({ userId, metric, month, target });

describe('monthly goals', () => {
    it('counts each figure by fields the built-in forms have, by a date its module has', () => {
        for (const { key } of GOAL_METRICS) {
            const { module, definition, periodField } = GOAL_REPORTS[key];
            assert.deepEqual(unknownDefinitionKeys(definition, reportCatalog(configs, module)), [], key);
            const fieldKeys = new Set(DEFAULT_FIELDS.filter((field) => field.module === module).map((field) => field.fieldKey));
            for (const rule of rulesOf(definition.conditions)) assert.ok(fieldKeys.has(rule.field), `${key}: filter on ${rule.field}`);
            assert.ok(
                periodFieldsOf(configs, module).some((field) => field.key === periodField),
                `${key}: no date ${periodField}`,
            );
        }
    });

    it('knows the running month', () => {
        assert.deepEqual(goalMonth('2026-12-17'), { key: '2026-12', from: '2026-12-01', to: '2026-12-31', days: 31, day: 17 });
        assert.deepEqual(goalMonth('2027-01-01'), { key: '2027-01', from: '2027-01-01', to: '2027-01-31', days: 31, day: 1 });
        assert.equal(goalMonth('2028-02-29').days, 29);
    });

    it('keeps a goal standing from its month on, until a later one replaces or ends it', () => {
        const rows = [goal(1, 'won', '2026-10', 500), goal(1, 'won', '2026-12', 800), goal(1, 'leads', '2026-11', 20), goal(1, 'leads', '2027-01', null), goal(2, 'activities', '2027-02', 40)];
        assert.deepEqual([...standingGoals(rows, '2026-09')], []);
        assert.deepEqual([...standingGoals(rows, '2026-11').get(1)!], [['won', 500], ['leads', 20]]);
        assert.deepEqual([...standingGoals(rows, '2026-12').get(1)!], [['won', 800], ['leads', 20]]);
        assert.deepEqual([...standingGoals(rows, '2027-01').get(1)!], [['won', 800]]);
        assert.equal(standingGoals(rows, '2027-01').has(2), false);
    });

    it('ignores a goal of nothing and a figure it no longer knows', () => {
        assert.deepEqual([...standingGoals([goal(1, 'won', '2026-12', 0), goal(1, 'visits', '2026-12', 5)], '2026-12')], []);
    });

    it('adds up what a person brought in, a shared record for each of its owners', () => {
        const deals = [row('asha, ravi', 2, 500), row('Asha', 1, 300), row('meera', 4, 900), row('', 9, 9000)];
        const amount = GOAL_REPORTS.won.read;
        assert.deepEqual([resultOf(deals, amount, 'asha'), resultOf(deals, amount, 'Ravi '), resultOf(deals, amount, 'zoya')], [800, 500, 0]);
        assert.equal(resultOf(deals, GOAL_REPORTS.leads.read, 'asha'), 3);
    });

    it('saves only what differs from the goal standing now, the last one asked', () => {
        const standing = new Map([[1, new Map([['won', 800]] as const)]]);
        const changes = goalChanges(
            [
                { userId: 1, metric: 'won', target: 800 },
                { userId: 1, metric: 'leads', target: 12 },
                { userId: 1, metric: 'leads', target: 15 },
                { userId: 2, metric: 'won', target: 0 },
                { userId: 2, metric: 'activities', target: null },
                { userId: 3, metric: 'won', target: 1234.567 },
            ],
            standing,
        );
        assert.deepEqual(changes, [
            { userId: 1, metric: 'leads', target: 15 },
            { userId: 3, metric: 'won', target: 1234.57 },
        ]);
        // Ending a goal that stands is a change.
        assert.deepEqual(goalChanges([{ userId: 1, metric: 'won', target: 0 }], standing), [{ userId: 1, metric: 'won', target: null }]);
    });

    it('takes whole numbers for counts, any amount for the won value, nothing below zero', () => {
        const save = (metric: string, target: unknown) => goalTargetsSchema.safeParse({ goals: [{ username: 'ravi', metric, target }] }).success;
        assert.equal(save('won', 150000.5), true);
        assert.equal(save('leads', 20), true);
        assert.equal(save('leads', 20.5), false);
        assert.equal(save('activities', -1), false);
        assert.equal(save('visits', 3), false);
        assert.equal(save('won', null), true);
        assert.equal(goalTargetsSchema.safeParse({ goals: [] }).success, false);
    });
});
