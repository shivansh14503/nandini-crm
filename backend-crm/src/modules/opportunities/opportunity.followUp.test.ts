import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { opportunityEditFollowUp, planOpportunityFollowUp, planUndoneFollowUp, type ResponseRules } from './opportunity.followUp.js';

const rules: ResponseRules = {
    responses: new Map([
        ['requested demo', { value: 'Requested Demo', stages: ['Qualification', 'Demo'], noFollowUp: false }],
        ['price issue', { value: 'Price Issue', stages: ['Negotiation', 'Closed Lost'], noFollowUp: false }],
        ['need more information', { value: 'Need More Information', stages: null, noFollowUp: false }],
        ['do not contact', { value: 'Do Not Contact', stages: null, noFollowUp: true }],
    ]),
};
const NOW = '2026-11-25T10:00';
const plan = (values: Parameters<typeof planOpportunityFollowUp>[0], recorded = true) => planOpportunityFollowUp(values, recorded, rules, NOW);
const refusedAt = (fn: () => unknown): string | undefined => {
    try {
        fn();
    } catch (err) {
        return err instanceof HttpError ? err.errors?.[0]?.path[0] : 'other';
    }
    return undefined;
};

describe('planOpportunityFollowUp', () => {
    const future = { nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00 AM' };

    it('keeps a response allowed at the stage, with a future follow-up', () => {
        assert.deepEqual(plan({ salesStage: 'Demo', customerResponse: 'requested demo', ...future }), {
            customerResponse: 'Requested Demo',
            nextFollowupDate: '2026-11-28',
            nextFollowupTime: '11:00 AM',
            followUpCleared: false,
        });
    });

    it('refuses a response the stage does not allow, or one not in the list', () => {
        assert.equal(refusedAt(() => plan({ salesStage: 'Negotiation', customerResponse: 'Requested Demo', ...future })), 'customerResponse');
        assert.equal(refusedAt(() => plan({ salesStage: 'Demo', customerResponse: 'Made up', ...future })), 'customerResponse');
    });

    it('needs a follow-up date and a time later than now', () => {
        assert.equal(refusedAt(() => plan({ salesStage: 'Demo', customerResponse: 'Requested Demo' })), 'nextFollowupDate');
        assert.equal(refusedAt(() => plan({ salesStage: 'Demo', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-28' })), 'nextFollowupTime');
        assert.equal(refusedAt(() => plan({ salesStage: 'Demo', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-25', nextFollowupTime: '09:30 AM' })), 'nextFollowupTime');
        assert.equal(refusedAt(() => plan({ salesStage: 'Demo', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-25', nextFollowupTime: '10:30 AM' })), undefined);
    });

    it('clears the response and the follow-up at Closed Won', () => {
        for (const recorded of [true, false]) {
            assert.deepEqual(plan({ salesStage: 'Closed Won', customerResponse: 'Requested Demo', ...future }, recorded), {
                customerResponse: '',
                nextFollowupDate: null,
                nextFollowupTime: '',
                followUpCleared: true,
            });
        }
    });

    it('keeps what the deal was lost on at Closed Lost, without a follow-up', () => {
        const lost = (customerResponse: string, recorded: boolean) => plan({ salesStage: 'Closed Lost', customerResponse, ...future }, recorded);
        const cleared = { nextFollowupDate: null, nextFollowupTime: '', followUpCleared: true };
        // The stored one, also when it is no option any more or not ticked for Closed Lost; or the one the save sends.
        assert.deepEqual(lost('Requested Demo', false), { customerResponse: 'Requested Demo', ...cleared });
        assert.deepEqual(lost('Old answer', false), { customerResponse: 'Old answer', ...cleared });
        assert.deepEqual(lost('price issue', true), { customerResponse: 'Price Issue', ...cleared });
        assert.deepEqual(lost('need more information', true), { customerResponse: 'Need More Information', ...cleared });
        assert.deepEqual(lost('', false), { customerResponse: '', ...cleared });
        assert.equal(refusedAt(() => lost('Made up', true)), 'customerResponse');
        // Sent with the save, it must be ticked for Closed Lost (CRM-708).
        assert.equal(refusedAt(() => lost('Requested Demo', true)), 'customerResponse');
    });

    it('keeps Do Not Contact but clears the follow-up', () => {
        const result = plan({ salesStage: 'Negotiation', customerResponse: 'Do Not Contact', ...future });
        assert.equal(result.customerResponse, 'Do Not Contact');
        assert.equal(result.nextFollowupDate, null);
        assert.equal(result.followUpCleared, true);
    });

    it('leaves the stored response alone when none is recorded', () => {
        const result = plan({ salesStage: 'Negotiation', customerResponse: 'Requested Demo', ...future }, false);
        assert.equal(result.customerResponse, 'Requested Demo');
        assert.equal(result.followUpCleared, false);
    });
});

describe('opportunityEditFollowUp (CRM-608: the lead follow-up flow on opportunity edits)', () => {
    const previous = { date: '2026-11-28', time: '11:00 AM' };
    const stage = { from: 'Demo', to: 'Demo' };
    const edit = (values: Parameters<typeof planOpportunityFollowUp>[0], recorded: boolean, remarks = '') =>
        opportunityEditFollowUp({ responseRecorded: recorded, plan: plan(values, recorded), remarks, previous, stage: { ...stage, to: values.salesStage } });

    it('a details-only edit records nothing and keeps the follow-up', () => {
        assert.equal(edit({ salesStage: 'Demo', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00' }, false), null);
        // Another stage without a response is still details only (the edit form asks for one; bulk updates don't).
        assert.equal(edit({ salesStage: 'Negotiation', customerResponse: '', nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00 AM' }, false), null);
    });

    it('refuses a changed follow-up without a response', () => {
        assert.equal(refusedAt(() => edit({ salesStage: 'Demo', nextFollowupDate: '2026-11-29', nextFollowupTime: '11:00 AM' }, false)), 'customerResponse');
        assert.equal(refusedAt(() => edit({ salesStage: 'Demo', nextFollowupDate: '', nextFollowupTime: '' }, false)), 'customerResponse');
    });

    it('a closed stage clears the follow-up without a response and records no follow-up', () => {
        assert.equal(edit({ salesStage: 'Closed Won', nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00 AM' }, false), null);
        assert.equal(edit({ salesStage: 'Closed Lost', customerResponse: 'Price Issue', nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00 AM' }, true), null);
    });

    it('an undo moves the follow-up back without a response, and records none', () => {
        const back = { salesStage: 'Negotiation', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-20', nextFollowupTime: '09:00 AM' };
        const gone = { date: '', time: '' };
        const undo = (undoing: boolean) => opportunityEditFollowUp({ responseRecorded: false, plan: plan(back, false), remarks: 'Called', undoing, previous: gone, stage: { from: 'Closed Lost', to: 'Negotiation' } });
        assert.equal(undo(true), null);
        assert.equal(refusedAt(() => undo(false)), 'customerResponse');
    });

    it('an undo puts back no follow-up a deal may not have', () => {
        const undone = (customerResponse: string, nextFollowupDate: string) => {
            const { customerResponse: response, nextFollowupDate: day, nextFollowupTime: time } = planUndoneFollowUp(plan({ salesStage: 'Negotiation', customerResponse, nextFollowupDate, nextFollowupTime: '09:00 AM' }, false), rules);
            return [response, day, time];
        };
        assert.deepEqual(undone('Requested Demo', '2026-11-20'), ['Requested Demo', '2026-11-20', '09:00 AM']);
        assert.deepEqual(undone('', '2026-11-20'), ['', '2026-11-20', '09:00 AM']);
        assert.deepEqual(undone('Do Not Contact', '2026-11-20'), ['Do Not Contact', null, '']);
        assert.deepEqual(undone('Requested Demo', ''), ['Requested Demo', null, '']);
    });

    it('a picked response returns the history block: keep, new, or no follow-up', () => {
        assert.deepEqual(edit({ salesStage: 'Demo', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00 AM' }, true, 'Called'), {
            response: 'Requested Demo',
            remarks: 'Called',
            previous,
            next: previous,
            decision: 'keep',
            stage: { from: 'Demo', to: 'Demo' },
        });
        const moved = edit({ salesStage: 'Qualification', customerResponse: 'Requested Demo', nextFollowupDate: '2026-11-30', nextFollowupTime: '10:00 AM' }, true);
        assert.equal(moved?.decision, 'new');
        assert.deepEqual(moved?.stage, { from: 'Demo', to: 'Qualification' });
        const stopped = edit({ salesStage: 'Demo', customerResponse: 'Do Not Contact', nextFollowupDate: '2026-11-28', nextFollowupTime: '11:00 AM' }, true);
        assert.deepEqual([stopped?.decision, stopped?.next], ['new', { date: '', time: '' }]);
    });
});
