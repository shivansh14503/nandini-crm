import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { eventKey, overdueReminderKey, planDevProjectEvent, testingReminderKey, type ProjectFacts } from './devProject.notify.js';

const project: ProjectFacts = {
    id: 'p1',
    projectNumber: 'DP-0001',
    organizationName: 'Acme Traders',
    assignedTo: 'dev',
    createdBy: 'support',
    expectedCloseDate: '2027-01-10',
};
const name = (username: string) => ({ dev: 'Dev One', support: 'Sue Port', admin: 'Ada Min', old: 'Old Dev' })[username] ?? username;
const recipients = (messages: { to: string }[]) => messages.map((m) => m.to);

describe('planDevProjectEvent', () => {
    it('tells the creator and the developer of a new project, the creator included', () => {
        const messages = planDevProjectEvent({ type: 'created' }, project, 'support', name);
        assert.deepEqual(recipients(messages), ['support', 'dev']);
        assert.equal(messages[1].title, 'New development project DP-0001 for you');
        assert.ok(messages[0].details.includes('Dev One as the developer'));
    });

    it('tells one person once when the creator is also the developer', () => {
        assert.deepEqual(recipients(planDevProjectEvent({ type: 'created' }, { ...project, assignedTo: 'Support' }, 'support', name)), ['support']);
    });

    it('sends a question to the creator and an answer to who asked', () => {
        assert.deepEqual(recipients(planDevProjectEvent({ type: 'question', commentId: 'c1', body: 'Which ledger?' }, project, 'dev', name)), ['support']);
        assert.deepEqual(recipients(planDevProjectEvent({ type: 'answered', commentId: 'c2', to: 'dev', body: 'Sales' }, project, 'support', name)), ['dev']);
    });

    it('never tells the actor of their own action', () => {
        assert.deepEqual(planDevProjectEvent({ type: 'question', commentId: 'c1', body: 'Note to self' }, project, 'SUPPORT', name), []);
        assert.deepEqual(planDevProjectEvent({ type: 'requirements_changed', at: 't' }, project, 'dev', name), []);
    });

    it('sends versions to the creator and test results to the developer', () => {
        const sent = planDevProjectEvent({ type: 'version_sent', versionId: 'v1', versionNumber: 2, isFinal: true, comment: 'All done' }, project, 'dev', name);
        assert.deepEqual(sent, [{ to: 'support', title: 'Version 2 (final) of DP-0001 is ready to test', details: 'Dev One sent Version 2: All done' }]);
        const passed = planDevProjectEvent({ type: 'tested', versionId: 'v1', versionNumber: 2, result: 'Passed', notes: '' }, project, 'support', name);
        assert.deepEqual(passed, [{ to: 'dev', title: 'Version 2 of DP-0001 passed', details: 'Sue Port tested it: Passed.' }]);
        const issues = planDevProjectEvent({ type: 'tested', versionId: 'v1', versionNumber: 2, result: 'Issues found', notes: 'Totals wrong' }, project, 'support', name);
        assert.equal(issues[0].title, 'Version 2 of DP-0001 has issues');
        assert.equal(issues[0].details, 'Sue Port: Totals wrong');
    });

    it('tells the new and the old developer of a change of developer', () => {
        const messages = planDevProjectEvent({ type: 'developer_changed', at: 't', from: 'old' }, project, 'admin', name);
        assert.deepEqual(recipients(messages), ['dev', 'old']);
        assert.equal(messages[1].details, 'Ada Min made Dev One the developer of DP-0001.');
    });

    it('tells the developer of a hold, a resume, a cancel, a close and a reopen', () => {
        for (const event of [
            { type: 'on_hold', at: 't', reason: 'Waiting for data' },
            { type: 'resumed', at: 't' },
            { type: 'cancelled', at: 't', reason: 'Customer dropped it' },
            { type: 'closed', at: 't' },
            { type: 'reopened', at: 't', reason: 'Report totals wrong at the customer' },
        ] as const) {
            assert.deepEqual(recipients(planDevProjectEvent(event, project, 'support', name)), ['dev']);
        }
    });

    it('shortens a long text to an excerpt', () => {
        const [message] = planDevProjectEvent({ type: 'question', commentId: 'c1', body: 'x'.repeat(1000) }, project, 'dev', name);
        assert.ok(message.details.length < 400);
    });
});

describe('dedupe keys', () => {
    it('tells occurrences of an event apart', () => {
        assert.equal(eventKey({ type: 'created' }), 'created');
        assert.equal(eventKey({ type: 'question', commentId: 'c1', body: '' }), 'question:c1');
        assert.equal(eventKey({ type: 'tested', versionId: 'v1', versionNumber: 1, result: 'Passed', notes: '' }), 'tested:v1');
        assert.equal(eventKey({ type: 'on_hold', at: '2027-01-01T10:00:00.000Z', reason: '' }), 'on_hold:2027-01-01T10:00:00.000Z');
    });

    it('reminds once per version, and once per day per overdue project, whatever the username case', () => {
        assert.equal(testingReminderKey('v1', 'Support'), 'dev_project_testing:v1:support');
        assert.equal(overdueReminderKey('p1', '2027-01-11', ' Dev '), 'dev_project_overdue:p1:2027-01-11:dev');
    });
});
