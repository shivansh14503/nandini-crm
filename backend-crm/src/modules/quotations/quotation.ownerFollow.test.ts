import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { moveQuotationsWithOpportunityOwner } from './quotation.ownerFollow.js';

interface Row {
    id: string;
    opportunityId: string;
    assignedTo: string;
    isDeleted: boolean;
}

type Where = { id?: { in: string[] }; opportunityId?: string; isDeleted?: boolean; assignedTo?: string };

// SQL Server compares usernames without case.
const matches = (row: Row, where: Where) =>
    (where.opportunityId === undefined || row.opportunityId === where.opportunityId) &&
    (where.isDeleted === undefined || row.isDeleted === where.isDeleted) &&
    (where.assignedTo === undefined || row.assignedTo.toLowerCase() === where.assignedTo.toLowerCase()) &&
    (!where.id?.in || where.id.in.includes(row.id));

function fakeTx(rows: Row[]) {
    const locked: string[] = [];
    const tx = {
        $queryRaw: async (_strings: TemplateStringsArray, ...values: unknown[]) => {
            locked.push(...(JSON.parse(String(values[0])) as string[]));
            return [{ result: 0 }];
        },
        quotation: {
            findMany: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).map(({ id, assignedTo }) => ({ id, assignedTo })),
            updateMany: async ({ where, data }: { where: Where; data: { assignedTo: string } }) => {
                const hit = rows.filter((r) => matches(r, where));
                for (const r of hit) r.assignedTo = data.assignedTo;
                return { count: hit.length };
            },
        },
    };
    return { tx: tx as unknown as TransactionClient, locked };
}

const user = { username: 'admin' } as AuthUser;

describe('Quotations follow the opportunity owner (CRM-379)', () => {
    let audits: AuditEntry[];
    beforeEach(() => {
        audits = [];
        mock.method(auditService, 'recordMany', async (_tx: unknown, entries: AuditEntry[]) => void audits.push(...entries));
    });
    afterEach(() => mock.restoreAll());

    it("moves the previous owner's live quotations on the opportunity, with an audit entry each", async () => {
        const rows: Row[] = [
            { id: 'q1', opportunityId: 'o1', assignedTo: 'asha', isDeleted: false },
            { id: 'q2', opportunityId: 'o1', assignedTo: 'Asha', isDeleted: false },
            { id: 'q3', opportunityId: 'o1', assignedTo: 'ravi', isDeleted: false },
            { id: 'q4', opportunityId: 'o1', assignedTo: 'asha', isDeleted: true },
            { id: 'q5', opportunityId: 'o2', assignedTo: 'asha', isDeleted: false },
        ];
        const { tx, locked } = fakeTx(rows);
        assert.equal(await moveQuotationsWithOpportunityOwner(tx, 'o1', 'asha', 'meena', user), 2);
        assert.deepEqual(rows.map((r) => r.assignedTo), ['meena', 'meena', 'ravi', 'asha', 'asha']);
        assert.deepEqual(locked, ['crm:quotation:id:q1', 'crm:quotation:id:q2']);
        assert.deepEqual(audits.map((a) => [a.entityId, a.changes]), [
            ['q1', { assignedTo: { from: 'asha', to: 'meena' }, reason: 'Opportunity reassigned' }],
            ['q2', { assignedTo: { from: 'Asha', to: 'meena' }, reason: 'Opportunity reassigned' }],
        ]);
    });

    it('does nothing when the owner did not change or the opportunity has no matching quotations', async () => {
        const rows: Row[] = [{ id: 'q1', opportunityId: 'o1', assignedTo: 'asha', isDeleted: false }];
        const { tx, locked } = fakeTx(rows);
        assert.equal(await moveQuotationsWithOpportunityOwner(tx, 'o1', 'asha', 'ASHA', user), 0);
        assert.equal(await moveQuotationsWithOpportunityOwner(tx, 'o1', 'ravi', 'meena', user), 0);
        assert.equal(rows[0].assignedTo, 'asha');
        assert.deepEqual(locked, []);
        assert.equal(audits.length, 0);
    });
});
