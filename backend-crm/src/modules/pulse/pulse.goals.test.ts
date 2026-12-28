import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import type { PulseView } from '../roles/pulseRights.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { dailyGoalsSchema, goalBook, goalsReached, goalsTogether, MAX_DAILY_GOAL, saveDailyGoals, setsDailyGoals } from './pulse.goals.js';

/** Daily goals (CRM-713): the goal of a day, how much of it is reached, and who sets it. */

const FRIDAY = '2026-12-25';
const SUNDAY = '2026-12-27';
const row = (metric: string, from: string, target: number | null, userId = 1) => ({ userId, metric, from, target });
const asha = { id: 1, awayOn: () => false };

describe('goalBook', () => {
    const rows = [row('calls', '2026-12-01', 10), row('calls', FRIDAY, 15), row('meetings', '2026-12-10', 2), row('meetings', FRIDAY, null), row('calls', '2026-12-01', 99, 2)];
    const book = goalBook(rows, ['calls', 'meetings', 'followUps'], (day) => day !== SUNDAY);
    const on = (day: string) => Object.fromEntries(book(asha, day, false));
    it('is the newest goal at or before the day', () => {
        assert.deepEqual([on('2026-11-30'), on('2026-12-09'), on('2026-12-24'), on(FRIDAY)], [{}, { calls: 10 }, { calls: 10, meetings: 2 }, { calls: 15 }]);
    });
    it('asks for nothing on a day off, nor on a day away unless they worked', () => {
        assert.deepEqual(on(SUNDAY), {});
        const away = { id: 1, awayOn: (day: string) => day === FRIDAY };
        assert.deepEqual([book(away, FRIDAY, false).size, book(away, FRIDAY, true).size], [0, 1]);
    });
    it('leaves out what Pulse doesn’t count', () => {
        assert.equal(goalBook(rows, ['followUps'], () => true)(asha, FRIDAY, false).size, 0);
    });
});

describe('goalsReached', () => {
    const goal = (key: 'calls' | 'meetings' | 'followUps', target: number, done: number) => ({ key, target, done });
    it('is the average share, too much of one making up for nothing', () => {
        assert.equal(goalsReached([goal('calls', 10, 30), goal('meetings', 2, 0)])?.share, 50);
        assert.equal(goalsReached([goal('calls', 10, 10), goal('meetings', 2, 3)])?.share, 100);
        assert.equal(goalsReached([goal('calls', 1000, 999)])?.share, 99);
        assert.equal(goalsReached([goal('calls', 0, 4)]), null);
    });
    it('adds the goals of several people up by figure', () => {
        const some = [goalsReached([goal('calls', 10, 5)]), null, goalsReached([goal('calls', 10, 10), goal('followUps', 4, 1)])];
        assert.deepEqual(goalsTogether(some), { share: 50, goals: [goal('calls', 20, 15), goal('followUps', 4, 1)] });
        assert.equal(goalsTogether([null, null]), null);
    });
});

describe('setting daily goals', () => {
    afterEach(() => setSnapshotForTests(null));
    const people = (view: PulseView) => setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: {}, pulse: { view, export: false, location: false } }], [], [], [['meena', ['asha']]]);
    const meena: AuthUser = { id: 1, username: 'meena', role: 'Sales' };
    const zoya: AuthUser = { id: 2, username: 'zoya', role: 'Sales' };

    it('takes whole numbers up to the most a day holds', () => {
        const ok = (target: number | null) => dailyGoalsSchema.safeParse({ goals: [{ username: 'asha', metric: 'calls', target }] }).success;
        assert.deepEqual([ok(null), ok(0), ok(12), ok(MAX_DAILY_GOAL), ok(1.5), ok(-1), ok(MAX_DAILY_GOAL + 1)], [true, true, true, true, false, false, false]);
        assert.equal(dailyGoalsSchema.safeParse({ goals: [{ username: 'asha', metric: 'emails', target: 1 }] }).success, false);
    });
    it('is for managers and who manages users, as far as they see activity', () => {
        people('team');
        assert.deepEqual([setsDailyGoals(meena), setsDailyGoals(zoya)], [true, false]);
        // Seeing everyone's activity alone doesn't set anybody's goals.
        people('all');
        assert.deepEqual([setsDailyGoals(meena), setsDailyGoals(zoya)], [true, false]);
        people('none');
        assert.equal(setsDailyGoals(meena), false);
    });
    it('refuses the goals of somebody who doesn’t report to them, and their own', async () => {
        const save = (username: string, by = meena) => saveDailyGoals({ goals: [{ username, metric: 'calls', target: 5 }] }, by);
        people('team');
        await assert.rejects(save('zoya'), /activity you see/);
        people('all');
        await assert.rejects(save('zoya'), /report to you/);
        await assert.rejects(save('meena'), /report to you/);
        await assert.rejects(save('asha', zoya), /person’s manager/);
    });
});
