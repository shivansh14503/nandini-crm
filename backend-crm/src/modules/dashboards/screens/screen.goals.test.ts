import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { goalStanding, isBehind, monthShare, type PersonGoal } from './screen.goals.js';

/** Monthly goals against the period of a dashboard screen. */

const TODAY = '2026-12-22';
const won = (username: string, month: string, target: number): PersonGoal => ({ username, key: 'won', month, target });
const brought = (figures: Record<string, number>) => (username: string, month: string) => figures[`${username} ${month}`] ?? 0;

describe('dashboard screen goals', () => {
    it('counts the days of a month that have begun', () => {
        assert.equal(monthShare('2026-12', TODAY), 22 / 31);
        assert.equal(monthShare('2026-11', TODAY), 1);
        assert.equal(monthShare('2027-01', TODAY), 0);
        assert.equal(monthShare('2026-12', '2026-12-31'), 1);
    });

    it('adds up months and people, and counts a person only in the months they hold a goal for', () => {
        const goals = [won('asha', '2026-11', 100_000), won('asha', '2026-12', 310_000), won('ravi', '2026-12', 62_000)];
        const standing = goalStanding(goals, brought({ 'asha 2026-11': 90_000, 'asha 2026-12': 200_000, 'ravi 2026-11': 500_000, 'ravi 2026-12': 10_000.5 }), TODAY);
        assert.deepEqual(standing, { target: 472_000, actual: 300_000.5, expected: 100_000 + 220_000 + 44_000, over: false, people: 2 });
    });

    it('is over once all of its months are', () => {
        assert.equal(goalStanding([won('asha', '2026-10', 1), won('asha', '2026-11', 1)], () => 0, TODAY)?.over, true);
        assert.equal(goalStanding([won('asha', '2026-12', 1)], () => 0, '2026-12-31')?.over, false);
        assert.equal(goalStanding([won('asha', '2027-01', 1)], () => 0, TODAY)?.over, false);
    });

    it('has nothing to show without a goal', () => {
        assert.equal(goalStanding([], () => 5, TODAY), null);
    });

    it('is behind when more than a tenth of the goal is missing from an even pace', () => {
        assert.equal(isBehind({ target: 100, actual: 60, expected: 71 }), true);
        assert.equal(isBehind({ target: 100, actual: 61, expected: 71 }), false);
        // Reached is never behind.
        assert.equal(isBehind({ target: 100, actual: 100, expected: 100 }), false);
        assert.equal(isBehind({ target: 100, actual: 0, expected: 5 }), false);
    });
});
