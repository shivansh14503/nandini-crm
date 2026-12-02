import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { DEFAULT_ASSIGNMENT_POLICY, isListed, mayAssign, reportsByManager, scopeFor, UNRESTRICTED_SCOPE } from './assignmentRules.js';

/** Assignment rules (SEC-07): who a person may assign records to, and who their pickers list. */

const person = { username: 'Asha', isAdmin: false, teammates: ['asha', 'ravi', 'meena'], reports: ['kiran', 'dev'] };

describe('scopeFor', () => {
    it('limits nobody under the built-in rules', () => {
        const scope = scopeFor(person, DEFAULT_ASSIGNMENT_POLICY);
        assert.equal(scope.assign, null);
        assert.equal(scope.listed, null);
        assert.ok(mayAssign(scope, 'anyone.at.all') && isListed(scope, 'anyone.at.all'));
    });

    it('people in my groups: themselves and their teammates, case-insensitively', () => {
        const scope = scopeFor(person, { assignTo: 'myGroups', pickersMyGroupsOnly: false });
        assert.ok(mayAssign(scope, 'asha') && mayAssign(scope, 'RAVI') && mayAssign(scope, 'meena'));
        assert.equal(mayAssign(scope, 'kiran'), false);
        assert.ok(isListed(scope, 'kiran'), 'pickers still list everyone');
    });

    it('my reports: themselves and everyone below them', () => {
        const scope = scopeFor(person, { assignTo: 'myReports', pickersMyGroupsOnly: true });
        assert.ok(mayAssign(scope, 'asha') && mayAssign(scope, 'kiran') && mayAssign(scope, 'dev'));
        assert.equal(mayAssign(scope, 'ravi'), false);
        assert.ok(isListed(scope, 'ravi'));
        assert.equal(isListed(scope, 'kiran'), false, 'pickers list only group mates');
    });

    it('someone in no group and with no reports can assign only to themselves', () => {
        const alone = { username: 'solo', isAdmin: false, teammates: ['solo'], reports: [] };
        assert.ok(mayAssign(scopeFor(alone, { assignTo: 'myReports', pickersMyGroupsOnly: false }), 'solo'));
        assert.equal(mayAssign(scopeFor(alone, { assignTo: 'myGroups', pickersMyGroupsOnly: false }), 'other'), false);
    });

    it('never limits an admin', () => {
        assert.equal(scopeFor({ ...person, isAdmin: true }, { assignTo: 'myReports', pickersMyGroupsOnly: true }), UNRESTRICTED_SCOPE);
    });
});

describe('reportsByManager', () => {
    it('lists direct and indirect reports, and survives a cycle in old data', () => {
        const map = reportsByManager([
            { id: 1, username: 'Boss', reportsToId: null },
            { id: 2, username: 'lead', reportsToId: 1 },
            { id: 3, username: 'rep', reportsToId: 2 },
            { id: 4, username: 'rep2', reportsToId: 2 },
            { id: 5, username: 'loopA', reportsToId: 6 },
            { id: 6, username: 'loopB', reportsToId: 5 },
            { id: 7, username: 'self', reportsToId: 7 },
        ]);
        assert.deepEqual(map.get('boss'), ['lead', 'rep', 'rep2']);
        assert.deepEqual(map.get('lead'), ['rep', 'rep2']);
        assert.equal(map.get('rep'), undefined);
        assert.deepEqual(map.get('loopa'), ['loopB']);
        assert.equal(map.get('self'), undefined);
    });
});
