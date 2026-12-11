import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { ConditionContext, ConditionField } from '../conditions/core/conditions.js';
import { decideAssignment, pickCandidate, turnOrder, type AssignmentDeps, type AssignmentRuleDef, type Candidate } from './autoAssign.core.js';

const fields: ConditionField[] = [
    { key: 'leadSource', label: 'Lead Source', kind: 'options', options: [{ value: 'IndiaMART', label: 'IndiaMART' }, { value: 'Website', label: 'Website' }] },
    { key: 'primaryState', label: 'State', kind: 'text' },
];
const context: ConditionContext = { today: '2026-12-07', timeZone: 'Asia/Kolkata', getValue: (r, k) => (r as Record<string, unknown>)[k] };

const rule = (over: Partial<AssignmentRuleDef>): AssignmentRuleDef => ({
    id: over.id ?? 'r1',
    name: over.name ?? 'Rule',
    isActive: true,
    conditions: { match: 'all', conditions: [] },
    onlyDuringBusinessHours: false,
    method: 'roundRobin',
    assignee: null,
    pool: { users: [], groupIds: [] },
    ...over,
});

const person = (username: string, over: Partial<Candidate> = {}): Candidate => ({ username, active: true, outOfOffice: false, ...over });

function deps(over: Partial<AssignmentDeps> & { people?: Record<string, Candidate[]>; last?: Record<string, string | null> } = {}): AssignmentDeps {
    return {
        fields,
        context,
        isOpen: async () => true,
        candidates: async (r) => over.people?.[r.id] ?? [],
        lastPicked: async (r) => over.last?.[r.id] ?? null,
        fallback: null,
        creator: 'creator',
        ...over,
    };
}

describe('turn order', () => {
    it('sorts and starts after the last person picked', () => {
        assert.deepEqual(turnOrder(['carol', 'Alice', 'bob'], null), ['Alice', 'bob', 'carol']);
        assert.deepEqual(turnOrder(['carol', 'alice', 'bob'], 'alice'), ['bob', 'carol', 'alice']);
        assert.deepEqual(turnOrder(['carol', 'alice', 'bob'], 'carol'), ['alice', 'bob', 'carol']);
        assert.deepEqual(turnOrder(['carol', 'alice'], 'bob'), ['carol', 'alice'], 'the last one left the pool: the next after them');
        assert.deepEqual(turnOrder(['alice', 'ALICE'], null), ['ALICE'], 'no one twice');
    });
});

describe('picking', () => {
    it('round robin passes over people who are away', () => {
        const r = pickCandidate('roundRobin', [person('a'), person('b', { outOfOffice: true }), person('c', { active: false }), person('d')], 'a');
        assert.equal(r.picked, 'd');
        assert.deepEqual(r.passedOver, [
            { username: 'b', reason: 'out_of_office' },
            { username: 'c', reason: 'inactive' },
        ]);
    });

    it('fewest open records, ties to the next in turn', () => {
        const people = [person('a', { openCount: 3 }), person('b', { openCount: 1 }), person('c', { openCount: 1 })];
        assert.equal(pickCandidate('leastOpen', people, null).picked, 'b');
        assert.equal(pickCandidate('leastOpen', people, 'b').picked, 'c');
    });

    it('one person, or nobody when they are away or unknown', () => {
        assert.equal(pickCandidate('user', [person('a')], null).picked, 'a');
        assert.equal(pickCandidate('user', [person('a', { outOfOffice: true })], null).picked, null);
        assert.deepEqual(pickCandidate('user', [person('x', { exists: false, active: false })], null).passedOver, [{ username: 'x', reason: 'unknown' }]);
    });
});

describe('deciding', () => {
    const indiamart = { match: 'all' as const, conditions: [{ field: 'leadSource', op: 'in' as const, values: ['IndiaMART'] }] };

    it('the first matching rule picks; earlier rules are traced', async () => {
        const rules = [
            rule({ id: 'off', name: 'Off', isActive: false }),
            rule({ id: 'im', name: 'IndiaMART', conditions: indiamart }),
            rule({ id: 'all', name: 'Everyone else' }),
        ];
        const d = await decideAssignment(rules, { leadSource: 'Website' }, deps({ people: { im: [person('a')], all: [person('b'), person('c')] }, last: { all: 'b' } }));
        assert.equal(d.outcome, 'rule');
        assert.equal(d.username, 'c');
        assert.deepEqual(d.rule, { id: 'all', name: 'Everyone else' });
        assert.deepEqual(
            d.trials.map((t) => t.outcome),
            ['inactive', 'not_matched', 'picked'],
        );
        assert.deepEqual(d.trials[1].conditions, [{ text: 'Lead Source is any of IndiaMART', matched: false }]);
        assert.equal(d.trials[2].matchesAll, true);
        assert.deepEqual(d.cursor, { ruleId: 'all', username: 'c' });
    });

    it('a rule whose people are all away hands on to the next', async () => {
        const rules = [rule({ id: 'a', method: 'user', assignee: 'ravi' }), rule({ id: 'b', method: 'user', assignee: 'meena' })];
        const d = await decideAssignment(rules, {}, deps({ people: { a: [person('ravi', { outOfOffice: true })], b: [person('meena')] } }));
        assert.equal(d.username, 'meena');
        assert.equal(d.trials[0].outcome, 'nobody_available');
        assert.equal(d.cursor, undefined, 'one-person rules keep no turn');
    });

    it('business-hours rules are skipped while closed, and open is asked once', async () => {
        let asked = 0;
        const rules = [rule({ id: 'day', onlyDuringBusinessHours: true }), rule({ id: 'night', onlyDuringBusinessHours: true }), rule({ id: 'any', method: 'user', assignee: 'z' })];
        const d = await decideAssignment(rules, {}, deps({ isOpen: async () => (asked++, false), people: { any: [person('z')] } }));
        assert.deepEqual(
            d.trials.map((t) => t.outcome),
            ['closed_hours', 'closed_hours', 'picked'],
        );
        assert.equal(d.businessOpen, false);
        assert.equal(asked, 1);
    });

    it('nothing picks: the fallback owner, else the creator', async () => {
        const rules = [rule({ id: 'im', conditions: indiamart })];
        assert.deepEqual(
            (await decideAssignment(rules, { leadSource: 'Website' }, deps({ fallback: person('boss') }))).fallback,
            { username: 'boss', used: true },
        );
        const inactive = await decideAssignment(rules, {}, deps({ fallback: person('gone', { active: false }) }));
        assert.equal(inactive.outcome, 'creator');
        assert.equal(inactive.username, 'creator');
        assert.deepEqual(inactive.fallback, { username: 'gone', used: false, reason: 'inactive' });
        const none = await decideAssignment([], {}, deps());
        assert.equal(none.outcome, 'creator');
    });

    it('a ticket rule sends the ticket to its helpdesk team, with the person picked or nobody yet (queue)', async () => {
        const team = async (r: AssignmentRuleDef) => (r.teamId === 7 ? { id: 7, name: 'Tally Support' } : null);
        const queued = await decideAssignment([rule({ id: 'q', method: 'queue', teamId: 7 })], {}, deps({ team }));
        assert.equal(queued.outcome, 'rule');
        assert.equal(queued.username, '');
        assert.deepEqual(queued.team, { id: 7, name: 'Tally Support' });
        assert.equal(queued.cursor, undefined, 'nobody took a turn');
        assert.deepEqual(queued.trials[0], { ruleId: 'q', name: 'Rule', conditions: [], matchesAll: true, method: 'queue', outcome: 'picked', picked: '', team: 'Tally Support' });

        const both = await decideAssignment([rule({ id: 'rr', teamId: 7 })], {}, deps({ team, people: { rr: [person('a'), person('b')] }, last: { rr: 'a' } }));
        assert.equal(both.username, 'b');
        assert.deepEqual(both.team, { id: 7, name: 'Tally Support' });
        assert.deepEqual(both.cursor, { ruleId: 'rr', username: 'b' });
    });

    it('a queue rule whose team is gone hands on; a person rule assigns without the team', async () => {
        const team = async () => null;
        const rules = [rule({ id: 'q', method: 'queue', teamId: 9 }), rule({ id: 'p', method: 'user', assignee: 'meena', teamId: 9 })];
        const d = await decideAssignment(rules, {}, deps({ team, people: { p: [person('meena')] } }));
        assert.deepEqual(
            d.trials.map((t) => t.outcome),
            ['no_team', 'picked'],
        );
        assert.equal(d.username, 'meena');
        assert.equal(d.team, undefined);
    });
});
