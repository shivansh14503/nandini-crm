import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { approvalService } from '../approvals/approval.service.js';
import { builtInRule } from '../workflows/workflow.builtIn.js';
import { asClosedWon, APPROVAL_PENDING_STAGE } from './opportunity.closedWon.js';
import { assertStageNotApprovalPending, returnUnapprovedDeal, startingSalesStage } from './opportunity.approvalStage.js';

/** A transaction that holds one opportunity, and the "back to its previous stage" rule (on unless `ruleOn` is false). */
function dealAt(salesStage: string, { ruleOn = true, isDeleted = false } = {}) {
    const deal = { id: 'o1', opportunityCode: 'OPP-1', salesStage, isDeleted, customData: null };
    const runs: string[] = [];
    const audits: unknown[] = [];
    mock.method(auditService, 'record', async (_tx: unknown, entry: { changes: unknown }) => void audits.push(entry.changes));
    const tx = {
        opportunity: {
            findUnique: async () => ({ ...deal }),
            updateMany: async ({ data }: { data: Partial<typeof deal> }) => Object.assign(deal, data),
        },
        workflowRule: { findUnique: async () => ({ name: 'Rule', isActive: ruleOn, conditionsJson: null, settingsJson: null }) },
        ruleRun: { create: async ({ data }: { data: { ruleId: string } }) => void runs.push(data.ruleId) },
    } as unknown as TransactionClient;
    return { deal, runs, audits, tx };
}

afterEach(() => mock.restoreAll());

describe('Approval Pending stage (CRM-682)', () => {
    it('sends a deal back to its earlier stage when its request ends without an approval', async () => {
        const { deal, runs, audits, tx } = dealAt(APPROVAL_PENDING_STAGE);
        await returnUnapprovedDeal(tx, 'o1', 'Negotiation', 'rejected', 'boss');
        assert.equal(deal.salesStage, 'Negotiation');
        // Not an edit: whose discount limits apply (the last editor) must not change.
        assert.equal('updatedBy' in deal, false);
        assert.deepEqual(audits, [{ salesStage: { from: APPROVAL_PENDING_STAGE, to: 'Negotiation' }, reason: 'Approval request rejected' }]);
        assert.deepEqual(runs, [builtInRule('opportunity.approvalReturn').id]);
    });

    it('leaves the deal where it is while an admin has the rule off, and a deleted deal alone', async () => {
        const off = dealAt(APPROVAL_PENDING_STAGE, { ruleOn: false });
        await returnUnapprovedDeal(off.tx, 'o1', 'Demo', 'recalled', 'boss');
        assert.equal(off.deal.salesStage, APPROVAL_PENDING_STAGE);
        const deleted = dealAt(APPROVAL_PENDING_STAGE, { isDeleted: true });
        await returnUnapprovedDeal(deleted.tx, 'o1', 'Demo', 'recalled', 'boss');
        assert.equal(deleted.deal.salesStage, APPROVAL_PENDING_STAGE);
        assert.deepEqual([...off.runs, ...deleted.runs], []);
    });

    it('refuses Approval Pending picked by hand, and keeps it on a deal that already waits there', () => {
        assert.throws(() => assertStageNotApprovalPending('Demo', APPROVAL_PENDING_STAGE), /Pick another Sales Stage/);
        assert.throws(() => assertStageNotApprovalPending(null, ` ${APPROVAL_PENDING_STAGE} `), /Pick another Sales Stage/);
        assert.doesNotThrow(() => assertStageNotApprovalPending(APPROVAL_PENDING_STAGE, APPROVAL_PENDING_STAGE));
        assert.doesNotThrow(() => assertStageNotApprovalPending('Demo', 'Closed Won'));
    });

    it('starts a deal without an earlier stage on the default option, else the first open one', async () => {
        const options = (rows: { value: string; isDefault: boolean }[]) => ({ dropdownOption: { findMany: async () => rows } }) as unknown as TransactionClient;
        assert.equal(await startingSalesStage(options([{ value: 'Lead', isDefault: false }, { value: 'Demo', isDefault: true }])), 'Demo');
        assert.equal(await startingSalesStage(options([{ value: 'Lead', isDefault: false }, { value: 'Demo', isDefault: false }])), 'Lead');
        assert.equal(await startingSalesStage(options([])), 'Qualification');
    });

    it('is sent for approval only by closing it as won, never by the Send for approval action (CRM-684)', async () => {
        const user: AuthUser = { id: 1, username: 'admin', role: 'Super Admin' };
        await assert.rejects(approvalService.submit('opportunities', 'o1', user), (err: unknown) => err instanceof HttpError && err.statusCode === 409 && /changed to Closed Won/.test(err.message));
    });

    it('measures a waiting deal as the Closed Won deal it asks to be', () => {
        assert.equal(asClosedWon({ salesStage: APPROVAL_PENDING_STAGE }).salesStage, 'Closed Won');
    });
});
