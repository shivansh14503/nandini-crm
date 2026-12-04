import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../config/prisma.js';
import { auditService } from './audit.service.js';
import { runWithAuditOrigin } from './auditContext.js';

/** The audit write path also writes record events (admin plan F-03), through the caller's transaction client. */
describe('auditService writes record events in the same transaction', () => {
    function fakeTx() {
        const calls: string[] = [];
        const events: Record<string, unknown>[] = [];
        const rows: Record<string, unknown>[] = [];
        const tx = {
            auditLog: {
                createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
                    calls.push(`audit:${data.length}`);
                    rows.push(...data);
                },
            },
            recordEvent: {
                createMany: async ({ data }: { data: Record<string, unknown>[] }) => {
                    calls.push(`events:${data.length}`);
                    events.push(...data);
                },
            },
            lead: { findMany: async () => [{ id: 42, leadCode: 'L-42', name: 'Asha Traders' }] },
            user: { findMany: async () => [] },
        };
        return { tx: tx as unknown as TransactionClient, calls, events, rows };
    }

    it('writes the "Sign in as" admin from the origin, unless the entry says it is the admin’s own (SEC-11c)', async () => {
        const { tx, rows } = fakeTx();
        await runWithAuditOrigin({ source: 'UI', actorId: 7, sessionId: 'imp-1', impersonatorId: 2, impersonatedBy: 'meera' }, async () => {
            await auditService.record(tx, { entityType: 'Lead', entityId: '42', action: 'UPDATE', changedBy: 'asha', changes: { status: { from: 'New', to: 'Won' } } });
            await auditService.record(tx, {
                entityType: 'User',
                entityId: '7',
                action: 'IMPERSONATE_END',
                changedBy: 'meera',
                actor: { id: 2, sessionId: 'admin-j', impersonator: null },
                changes: { asUsername: 'asha' },
            });
        });
        await auditService.record(tx, { entityType: 'Lead', entityId: '42', action: 'UPDATE', changedBy: 'asha', changes: { status: { from: 'Won', to: 'Lost' } } });
        assert.deepEqual(
            rows.map((r) => [r.changedBy, r.actorId, r.sessionId, r.impersonatorId, r.impersonatedBy]),
            [
                ['asha', 7, 'imp-1', 2, 'meera'],
                ['meera', 2, 'admin-j', null, null],
                ['asha', null, null, null, null],
            ],
        );
        assert.equal(rows[1].category, 'SECURITY');
        assert.equal(rows[1].severity, 'NOTICE');
    });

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

    it('a queued entry is written at the time it was queued, not when the worker gets to it (SEC-12)', async () => {
        const { tx, rows } = fakeTx();
        const queuedAt = '2026-12-04T08:15:00.000Z';
        await auditService.write({ entityType: 'User', entityId: '7', action: 'LOGIN_FAILED', changedBy: 'asha', changes: { reason: 'Wrong password' }, at: queuedAt }, tx);
        assert.deepEqual(rows[0].createdAt, new Date(queuedAt));
        assert.equal('at' in rows[0], false, 'no column of its own');
        // Jobs queued before the time was stamped (or with a broken one) keep the insert time (the column default).
        await auditService.write({ entityType: 'User', entityId: '7', action: 'LOGIN_FAILED', changedBy: 'asha' }, tx);
        await auditService.write({ entityType: 'User', entityId: '7', action: 'LOGIN_FAILED', changedBy: 'asha', at: 'not a date' }, tx);
        assert.equal(rows[1].createdAt, undefined);
        assert.equal(rows[2].createdAt, undefined);
    });
});
