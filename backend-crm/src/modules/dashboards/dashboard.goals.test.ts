import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { broughtInSql, GOAL_METRICS, goalChanges, goalMonth, goalTargetsSchema, loadOwnGoals, standingGoals } from './dashboard.goals.js';
import { askedBy } from './screens/screen.context.js';
import { doneRows, leadRows, wonRows } from './screens/screen.facts.js';

/** Monthly goals (Jira CRM-606): the month, the goal that stands in it, what is counted towards it, what a save changes. */

const goal = (userId: number, metric: string, month: string, target: number | null) => ({ userId, metric, month, target });

describe('what a person brought in', () => {
    afterEach(() => {
        setSnapshotForTests(null);
        mock.restoreAll();
    });

    const DECEMBER = { from: '2026-12-01', to: '2026-12-31' };
    const ASHA = { id: 1, username: 'asha', role: 'Sales' };
    /** `view` is what Asha's role shows her of the three modules; she shares some records with Ravi. */
    const seeing = (view: string, modules = ['opportunities', 'leads', 'activities']) => {
        setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: Object.fromEntries(modules.map((module) => [module, { view }])) }], [[1, 'Sales']], [['asha', ['asha', 'meena']]]);
        mock.method(cacheService, 'getOrSet', async () => ['ravi, asha', 'ravi, zoya']);
    };
    /** Asha asks for her own. */
    const askedAt = (view: string) => {
        seeing(view);
        return askedBy(ASHA, { kind: 'me' }, new Date('2026-12-17T06:30:00.000Z'));
    };

    it('is one row per figure, out of the records the tabs count', async () => {
        const asked = await askedAt('own');
        const { sql, values } = broughtInSql(['won', 'leads', 'activities'], asked, DECEMBER);
        const sets = [wonRows(asked, DECEMBER), leadRows(asked, DECEMBER), doneRows(asked, DECEMBER)];
        const parts = sql.split(' UNION ALL ');
        assert.equal(parts.length, 3);
        sets.forEach((set, i) => assert.ok(parts[i].includes(set.sql), `${GOAL_METRICS[i].key} counts other records`));
        assert.deepEqual(values, sets.flatMap((set, i) => [GOAL_METRICS[i].key, ...set.values]));
        // Deals are worth their value; leads and activities are counted.
        assert.match(parts[0], /SUM\(\[r\]\.\[amount\]\)/);
        for (const part of parts.slice(1)) assert.match(part, /COUNT\(\*\)/);
    });

    it('never counts a record the role doesn’t show, nor somebody else’s', async () => {
        for (const { key } of GOAL_METRICS) {
            const own = broughtInSql([key], await askedAt('own'), DECEMBER);
            assert.match(own.sql, /\[createdBy\] IN/, `${key}: View Own`);
            assert.ok(own.values.includes(JSON.stringify(['asha', 'ravi, asha'])), `${key}: whose`);
            assert.ok(broughtInSql([key], await askedAt('group'), DECEMBER).values.includes('meena'), `${key}: View Group`);
            assert.match(broughtInSql([key], await askedAt('none'), DECEMBER).sql, /1 = 0/, `${key}: View None`);
        }
    });

    it('is held against the reader’s own goals of the month, for the figures their role shows', async () => {
        const [findMany, queryRaw] = [prisma.userGoal.findMany, prisma.$queryRaw];
        const put = (goals: unknown, query: unknown) => {
            Object.defineProperty(prisma.userGoal, 'findMany', { value: goals, configurable: true, writable: true });
            Object.defineProperty(prisma, '$queryRaw', { value: query, configurable: true, writable: true });
        };
        const asked: Prisma.Sql[] = [];
        const count = async (sql: Prisma.Sql) => {
            asked.push(sql);
            return [{ key: 'won', total: 750 }, { key: 'leads', total: null }];
        };
        try {
            put(async () => [goal(1, 'won', '2026-11', 1000), goal(1, 'leads', '2026-12', 5), goal(1, 'activities', '2026-12', 40)], count);
            seeing('own', ['opportunities', 'leads']);
            assert.deepEqual(await loadOwnGoals(ASHA, '2026-12-17'), {
                day: 17,
                days: 31,
                rows: [
                    { key: 'won', label: 'Won value', money: true, goal: 1000, actual: 750 },
                    { key: 'leads', label: 'New leads', money: false, goal: 5, actual: 0 },
                ],
            });
            // One question, about nobody but her.
            assert.equal(asked.length, 1);
            assert.equal(asked[0].sql, broughtInSql(['won', 'leads'], await askedAt('own'), DECEMBER).sql);
            assert.ok(asked[0].values.includes(JSON.stringify(['asha', 'ravi, asha'])));
            // Someone without a goal has nothing counted.
            put(async () => [goal(1, 'won', '2026-11', 1000), goal(1, 'won', '2026-12', null)], count);
            assert.deepEqual((await loadOwnGoals(ASHA, '2026-12-17')).rows, []);
            assert.equal(asked.length, 1);
        } finally {
            put(findMany, queryRaw);
        }
    });
});

describe('monthly goals', () => {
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
