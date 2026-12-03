import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { QuotationDto } from './quotation.mapper.js';
import { revisionBlocker } from './quotation.revisions.js';
import { assertOnlyOwnerChanged } from './quotation.service.js';
import { BUILT_IN_QUOTE_STAGE_CONFIG, markQuotationRevised, quotationSuperseded, quoteStageConfigFrom } from './quotation.stageRules.js';

interface Row {
    id: string;
    quoteStage: string;
    revisionOfId: string | null;
    isDeleted: boolean;
}

type Where = { id?: string | { in?: string[] }; revisionOfId?: string; isDeleted?: boolean; quoteStage?: { notIn: string[] } };

const matches = (row: Row, where: Where) =>
    (where.id === undefined || (typeof where.id === 'string' ? row.id === where.id : !where.id.in || where.id.in.includes(row.id))) &&
    (where.revisionOfId === undefined || row.revisionOfId === where.revisionOfId) &&
    (where.isDeleted === undefined || row.isDeleted === where.isDeleted) &&
    (!where.quoteStage || !where.quoteStage.notIn.includes(row.quoteStage));

function fakeTx(rows: Row[]) {
    return {
        dropdownCategory: { findUnique: async () => null },
        $queryRaw: async () => [{ result: 0 }],
        quotation: {
            findMany: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).map(({ id, quoteStage }) => ({ id, quoteStage })),
            count: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).length,
            updateMany: async ({ where, data }: { where: Where; data: { quoteStage: string } }) => {
                const hit = rows.filter((r) => matches(r, where));
                for (const r of hit) r.quoteStage = data.quoteStage;
                return { count: hit.length };
            },
        },
    } as unknown as TransactionClient;
}

const row = (id: string, quoteStage: string, revisionOfId: string | null = null, isDeleted = false): Row => ({ id, quoteStage, revisionOfId, isDeleted });
const user = { username: 'asha' } as AuthUser;

describe('Quotation revisions (CRM-235 / CRM-237)', () => {
    let audits: AuditEntry[];
    beforeEach(() => {
        audits = [];
        mock.method(auditService, 'recordMany', async (_tx: unknown, entries: AuditEntry[]) => void audits.push(...entries));
    });
    afterEach(() => mock.restoreAll());

    it('only the latest version can be revised', async () => {
        const rows = [row('q1', 'Revised'), row('q2', 'Draft', 'q1'), row('q3', 'Negotiation', 'q2')];
        const tx = fakeTx(rows);
        assert.match((await revisionBlocker(tx, rows[0]!, BUILT_IN_QUOTE_STAGE_CONFIG)) ?? '', /already been revised/);
        // R1 is still Draft, but R2 revises it.
        assert.match((await revisionBlocker(tx, rows[1]!, BUILT_IN_QUOTE_STAGE_CONFIG)) ?? '', /already been revised/);
        assert.equal(await revisionBlocker(tx, rows[2]!, BUILT_IN_QUOTE_STAGE_CONFIG), null);
    });

    it('a deleted newer version does not count', async () => {
        const rows = [row('q1', 'Draft'), row('q2', 'Draft', 'q1', true)];
        assert.equal(await quotationSuperseded(fakeTx(rows), rows[0]!, BUILT_IN_QUOTE_STAGE_CONFIG), false);
    });

    it('Confirmed and Closed Lost quotations cannot be revised, renamed options included', async () => {
        const tx = fakeTx([]);
        assert.match((await revisionBlocker(tx, row('q1', 'Confirmed'), BUILT_IN_QUOTE_STAGE_CONFIG)) ?? '', /Confirmed can't be revised/);
        assert.match((await revisionBlocker(tx, row('q1', 'Closed Lost'), BUILT_IN_QUOTE_STAGE_CONFIG)) ?? '', /Closed Lost can't be revised/);
        assert.equal(await revisionBlocker(tx, row('q1', 'On Hold'), BUILT_IN_QUOTE_STAGE_CONFIG), null);
        const renamed = quoteStageConfigFrom([{ value: 'Lost', metaJson: JSON.stringify({ quoteStageRule: 'closed_lost' }), isDefault: false }]);
        assert.match((await revisionBlocker(tx, row('q1', 'Lost'), renamed)) ?? '', /Lost can't be revised/);
        assert.equal(await revisionBlocker(tx, row('q1', 'Closed Lost'), renamed), null);
    });

    it('moves a revised quotation without an opportunity to Revised, with an audit entry', async () => {
        const rows = [row('q1', 'Negotiation'), row('q2', 'Draft')];
        assert.equal(await markQuotationRevised(fakeTx(rows), 'q1', 'QT-1-R1', user), 1);
        assert.deepEqual(rows.map((r) => r.quoteStage), ['Revised', 'Draft']);
        assert.deepEqual(audits[0]?.changes, { quoteStage: { from: 'Negotiation', to: 'Revised' }, reason: 'Revised by QT-1-R1' });
    });

    it('an older version only lets its owner change', () => {
        const before = { assignedTo: 'asha', remarks: 'Sent', grandTotal: 100 } as unknown as QuotationDto;
        assert.doesNotThrow(() => assertOnlyOwnerChanged(before, { assignedTo: 'ravi' }));
        assert.doesNotThrow(() => assertOnlyOwnerChanged(before, { remarks: 'Sent', grandTotal: 100, assignedTo: 'ravi' }));
        assert.throws(() => assertOnlyOwnerChanged(before, { remarks: 'Changed' }), (error: Error & { code?: string }) => error.code === 'QUOTATION_REVISED');
    });
});
