import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../config/prisma.js';
import { auditService } from './audit.service.js';

/** The audit write path also writes record events (admin plan F-03), through the caller's transaction client. */
describe('auditService writes record events in the same transaction', () => {
    function fakeTx() {
        const calls: string[] = [];
        const events: Record<string, unknown>[] = [];
        const tx = {
            auditLog: { createMany: async ({ data }: { data: unknown[] }) => void calls.push(`audit:${data.length}`) },
            recordEvent: {
                createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
                    calls.push(`events:${data.length}`);
                    events.push(...data);
                },
            },
            lead: { findMany: async () => [{ id: 42, leadCode: 'L-42', name: 'Asha Traders' }] },
            user: { findMany: async () => [] },
        };
        return { tx: tx as unknown as TransactionClient, calls, events };
    }

    it('a record update writes its audit row and its event through the transaction client', async () => {
        const { tx, calls, events } = fakeTx();
        await auditService.record(tx, { entityType: 'Lead', entityId: '42', action: 'UPDATE', changedBy: 'palak', changes: { status: { from: 'New', to: 'In Process' } } });
        assert.deepEqual(calls, ['audit:1', 'events:1']);
        assert.equal(events[0].type, 'updated');
        assert.equal(events[0].entityId, '42');
        assert.equal(events[0].changedFields, '|status|');
        assert.ok(events[0].availableAt instanceof Date);
    });

    it('an admin setting change writes no event', async () => {
        const { tx, calls } = fakeTx();
        await auditService.record(tx, { entityType: 'Setting', entityId: 'security.passwordPolicy', action: 'UPDATE', changedBy: 'admin', changes: { minLength: { from: 8, to: 10 } } });
        assert.deepEqual(calls, ['audit:1']);
    });

    it('recordMany writes one event per record change', async () => {
        const { tx, events } = fakeTx();
        await auditService.recordMany(tx, [
            { entityType: 'Lead', entityId: '42', action: 'DELETE', changedBy: 'palak' },
            { entityType: 'Lead', entityId: '42', action: 'RESTORE', changedBy: 'palak' },
        ]);
        assert.deepEqual(events.map((e) => e.type), ['deleted', 'restored']);
    });
});
