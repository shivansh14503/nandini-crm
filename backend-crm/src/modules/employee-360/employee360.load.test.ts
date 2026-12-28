import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { activityOf } from './employee360.activity.js';
import { levelOf, loadOf, needsHelp, reasonsOf } from './employee360.load.js';
import { isAway, sameTeam, type Employee } from './employee360.people.js';

const TODAY = '2026-12-28';
const employee = (username: string, over: Partial<Employee> = {}): Employee => ({
    id: 1,
    username,
    name: username,
    role: 'Sales',
    photoUrl: null,
    jobTitle: null,
    phone: null,
    email: null,
    reportsTo: null,
    team: { by: 'department', name: 'Sales' },
    since: '2025-04-01',
    onLeave: false,
    away: null,
    ...over,
});
const punctual = (now: number | null, due = 20) => ({ now, due });

describe('how much somebody has to do', () => {
    it('is a third more or less than the others, and at least five things', () => {
        assert.equal(levelOf(27, 20), 'heavy');
        assert.equal(levelOf(26, 20), 'normal');
        assert.equal(levelOf(13, 20), 'light');
        assert.equal(levelOf(14, 20), 'normal');
        assert.equal(levelOf(6, 2), 'normal');
        assert.equal(levelOf(0, 4), 'normal');
        assert.equal(levelOf(9, null), null);
    });

    it('is held against those of the same department who are at work and have something open', () => {
        const open: Record<string, number> = { amit: 30, neha: 12, ravi: 18, away: 90, idle: 0, support: 50 };
        const everybody = [
            employee('Amit'),
            employee('neha'),
            employee('ravi'),
            employee('away', { away: { from: '2026-12-26', to: '2026-12-31' } }),
            employee('idle'),
            employee('support', { team: { by: 'department', name: 'Support' } }),
        ];
        const openOf = (username: string) => open[username.toLowerCase()];
        assert.deepEqual(loadOf(everybody[0], everybody, openOf, TODAY, true), { level: 'heavy', open: 30, others: 15, team: { by: 'department', name: 'Sales' } });
        assert.deepEqual(loadOf(everybody[5], everybody, openOf, TODAY, true), { level: null, open: 50, others: null, team: { by: 'department', name: 'Support' } });
    });

    it('isn’t light for somebody who has no such work at all', () => {
        const everybody = [employee('amit'), employee('neha')];
        const openOf = (username: string) => (username === 'neha' ? 12 : 0);
        assert.equal(loadOf(everybody[0], everybody, openOf, TODAY, true).level, 'light');
        assert.equal(loadOf(everybody[0], everybody, openOf, TODAY, false).level, null);
    });

    it('compares those without a department by their role', () => {
        assert.ok(sameTeam({ team: { by: 'department', name: 'Sales' } }, { team: { by: 'department', name: 'sales ' } }));
        assert.ok(!sameTeam({ team: { by: 'department', name: 'Sales' } }, { team: { by: 'role', name: 'Sales' } }));
    });
});

describe('who is away', () => {
    it('is so on every day of theirs, or while an admin says they are on leave', () => {
        const away = employee('amit', { away: { from: '2026-12-28', to: '2026-12-30' } });
        assert.deepEqual(['2026-12-27', '2026-12-28', '2026-12-30', '2026-12-31'].map((day) => isAway(away, day)), [false, true, true, false]);
        assert.ok(isAway(employee('amit', { onLeave: true }), TODAY));
    });
});

describe('who needs help', () => {
    it('has a heavy load, three late things, or under 75% done on time', () => {
        assert.ok(needsHelp('heavy', 0, punctual(100)));
        assert.ok(needsHelp('normal', 3, punctual(100)));
        assert.ok(needsHelp(null, 0, punctual(74)));
        assert.ok(!needsHelp('normal', 2, punctual(75)));
        assert.ok(!needsHelp('light', 0, punctual(null, 0)));
    });

    it('isn’t judged by a few things', () => {
        assert.ok(!needsHelp('normal', 1, punctual(0, 4)));
        assert.ok(needsHelp('normal', 1, punctual(0, 5)));
        assert.deepEqual(reasonsOf({ late: 1, atRisk: 0, alone: 0, away: 0, onTime: punctual(0, 1) }), [{ kind: 'late', count: 1 }]);
    });

    it('hears why, the most pressing first', () => {
        assert.deepEqual(reasonsOf({ late: 2, atRisk: 1, alone: 4, away: 0, onTime: punctual(60) }), [
            { kind: 'late', count: 2 },
            { kind: 'risk', count: 1 },
            { kind: 'alone', count: 4 },
            { kind: 'onTime', count: 60 },
        ]);
        assert.deepEqual(reasonsOf({ late: 0, atRisk: 0, alone: 0, away: 0, onTime: punctual(90) }), []);
    });
});

describe('how long somebody was active', () => {
    const DAYS = ['2026-12-24', '2026-12-25', '2026-12-26', '2026-12-28'];
    const on = (seconds: Record<string, number>) => (day: string) => seconds[day] ?? 0;

    it('is the average of the days they worked, without today', () => {
        const activity = activityOf(DAYS, [], on({ '2026-12-24': 3600, '2026-12-26': 7200, '2026-12-28': 60 }));
        assert.equal(activity.average, 5400);
        assert.deepEqual(activity.days.at(-1), { day: '2026-12-28', activeSeconds: 60 });
        assert.equal(activityOf(DAYS, [], on({ '2026-12-28': 60 })).average, null);
    });

    it('says what is usual only from five days on', () => {
        const earlier = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19', '2026-12-21'];
        assert.equal(activityOf(DAYS, earlier, () => 3600).usual, 3600);
        assert.equal(activityOf(DAYS, earlier, on({ '2026-12-16': 3600 })).usual, null);
    });
});
