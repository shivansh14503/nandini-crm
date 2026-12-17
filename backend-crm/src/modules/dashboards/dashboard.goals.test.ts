import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { GOAL_METRICS, goalChanges, goalMonth, goalProgress, goalProgressSchema, goalTargetsSchema, standingGoals } from './dashboard.goals.js';
import { TEAM_BOARD_QUERIES, type TeamColumnDto, type TeamPerson } from './dashboard.team.js';

/** Monthly goals (Jira CRM-606): the month, the goal that stands in it, progress against the leaderboard's figures, what a save changes. */

const column = (key: string, money = false): TeamColumnDto => ({ key, label: key, module: 'leads', money, alert: false, period: null });
const counted = (username: string, ...values: number[]): TeamPerson => ({ username, name: username, cells: values.map((value) => ({ count: value, value })) });
const goal = (userId: number, metric: string, month: string, target: number | null) => ({ userId, metric, month, target });

describe('monthly goals', () => {
    it('sets goals only for figures the team leaderboard counts', () => {
        const columns = TEAM_BOARD_QUERIES.leaderboard.flatMap((query) => query.columns.map((c) => c.key));
        for (const metric of GOAL_METRICS) assert.ok(columns.includes(metric.key), metric.key);
    });

    it('knows the running month and the one before it, across a year’s start', () => {
        assert.deepEqual(goalMonth('2026-12-17'), { key: '2026-12', from: '2026-12-01', to: '2026-12-31', days: 31, day: 17 });
        assert.deepEqual(goalMonth('2026-12-17', 1), { key: '2026-11', from: '2026-11-01', to: '2026-11-30', days: 30, day: 30 });
        assert.deepEqual(goalMonth('2027-01-05', 1), { key: '2026-12', from: '2026-12-01', to: '2026-12-31', days: 31, day: 31 });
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

    it('measures each holder against what the leaderboard counted, the furthest along first', () => {
        const columns = [column('won', true), column('leads'), column('activities')];
        const tally = [counted('ravi', 600, 5, 9), counted('meena', 900, 30, 0), counted('nogoal', 100, 100, 100)];
        const holders = [
            { username: 'Ravi', name: 'Ravi Kumar', goals: new Map([['won', 1000], ['leads', 10]] as const) },
            { username: 'meena', name: 'Meena Shah', goals: new Map([['won', 900]] as const) },
            { username: 'new', name: 'New Person', goals: new Map([['activities', 20]] as const) },
        ];
        const { metrics, people } = goalProgress(columns, tally, holders);
        assert.deepEqual(people.map((p) => p.username), ['meena', 'Ravi', 'new']);
        assert.deepEqual(people[1].cells, [{ goal: 1000, actual: 600 }, { goal: 10, actual: 5 }, null]);
        assert.deepEqual(people[2].cells, [null, null, { goal: 20, actual: 0 }]);
        // Totals count only the people who have that goal: nobody's results pad another's.
        assert.deepEqual(metrics.map((m) => [m.key, m.goal, m.actual, m.money]), [['won', 1900, 1500, true], ['leads', 10, 5, false], ['activities', 20, 0, false]]);
    });

    it('leaves out a figure the viewer’s role cannot count, and people whose only goals are for it', () => {
        const { metrics, people } = goalProgress([column('leads')], [counted('ravi', 4)], [
            { username: 'ravi', name: 'Ravi', goals: new Map([['won', 1000], ['leads', 8]] as const) },
            { username: 'meena', name: 'Meena', goals: new Map([['won', 500]] as const) },
        ]);
        assert.deepEqual(metrics.map((m) => m.key), ['leads']);
        assert.deepEqual(people, [{ username: 'ravi', name: 'Ravi', cells: [{ goal: 8, actual: 4 }] }]);
    });

    it('says a figure has no goal when nobody listed holds one', () => {
        const { metrics, people } = goalProgress([column('won', true), column('leads')], [], [{ username: 'ravi', name: 'Ravi', goals: new Map([['leads', 8]] as const) }]);
        assert.deepEqual(metrics.map((m) => m.goal), [null, 8]);
        assert.equal(people.length, 1);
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
        assert.deepEqual(goalProgressSchema.parse({}), { people: { kind: 'everyone' }, month: 'this' });
    });
});
