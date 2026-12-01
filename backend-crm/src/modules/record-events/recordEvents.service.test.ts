import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { clearRecordEventHandlersForTests, registerRecordEventHandler, type RecordEvent } from './recordEvents.handlers.js';
import { MAX_ATTEMPTS, processRecordEvents, purgeRecordEvents, replayRecordEvents, retryDelayMs, toRecordEvent } from './recordEvents.service.js';

/**
 * recordEvents.service against a Prisma double: `$queryRaw` (the claim) returns the queued rows, `recordEvent`
 * updateMany / deleteMany calls are captured.
 */

interface Raw {
    id: bigint;
    type: string;
    module: string;
    entityType: string;
    entityId: string;
    auditAction: string;
    changedFields: string | null;
    changesJson: string | null;
    actor: string;
    source: string | null;
    requestId: string | null;
    createdAt: Date;
    attempts: number;
}

const raw = (id: number, values: Partial<Raw> = {}): Raw => ({
    id: BigInt(id),
    type: 'updated',
    module: 'leads',
    entityType: 'Lead',
    entityId: String(id),
    auditAction: 'UPDATE',
    changedFields: '|status|',
    changesJson: '{"status":{"from":"New","to":"Won"}}',
    actor: 'palak',
    source: 'UI',
    requestId: 'r1',
    createdAt: new Date('2026-12-01T06:00:00Z'),
    attempts: 1,
    ...values,
});

const real = new Map<string, unknown>();
function stub(name: '$queryRaw' | 'recordEvent', fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

function setup(claimed: Raw[]) {
    const updates: { where: Record<string, unknown>; data: Record<string, unknown> }[] = [];
    const deletes: Record<string, unknown>[] = [];
    let claimSql = '';
    stub('$queryRaw', async (sql: { sql?: string; strings?: string[] }) => {
        claimSql = sql.sql ?? (sql.strings ?? []).join('?');
        return claimed;
    });
    stub('recordEvent', {
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
            updates.push(args);
            return { count: 3 };
        },
        deleteMany: async (args: { where: Record<string, unknown> }) => {
            deletes.push(args.where);
            return { count: 2 };
        },
    });
    return { updates, deletes, claimSql: () => claimSql };
}

const NOW = new Date('2026-12-01T10:00:00Z');

describe('record events processing', () => {
    afterEach(() => {
        clearRecordEventHandlersForTests();
        for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
        real.clear();
    });

    it('reads claimed rows as events', () => {
        const event = toRecordEvent(raw(7, { changesJson: 'not json', changedFields: '|status|rating|' }));
        assert.equal(event.id, '7');
        assert.deepEqual(event.changedFields, ['status', 'rating']);
        assert.equal(event.changes, null);
        assert.deepEqual(toRecordEvent(raw(8)).changes, { status: { from: 'New', to: 'Won' } });
    });

    it('backs off 30 s, 1, 2, 4 min … up to an hour', () => {
        assert.deepEqual([1, 2, 3, 4].map(retryDelayMs), [30_000, 60_000, 120_000, 240_000]);
        assert.equal(retryDelayMs(20), 60 * 60_000);
    });

    it('claims due and stale rows oldest first with READPAST locks, hands each to accepting handlers, marks them done', async () => {
        const { updates, claimSql } = setup([raw(12), raw(10, { entityType: 'Contact', module: 'contacts' })]);
        const seen: string[] = [];
        registerRecordEventHandler({ name: 'leads-only', accepts: (e) => e.entityType === 'Lead', handle: async (e: RecordEvent) => void seen.push(`leads:${e.id}`) });
        registerRecordEventHandler({ name: 'all', accepts: () => true, handle: async (e: RecordEvent) => void seen.push(`all:${e.id}`) });
        const result = await processRecordEvents('w1', 100, () => NOW);
        assert.match(claimSql(), /READPAST/);
        assert.match(claimSql(), /ORDER BY \[id\]/);
        assert.deepEqual(result, { claimed: 2, done: 2, retried: 0, failed: 0 });
        assert.deepEqual(seen, ['all:10', 'leads:12', 'all:12'], 'id order, registration order');
        assert.equal(updates.length, 1);
        assert.deepEqual(updates[0].where, { id: { in: [10n, 12n] }, claimedBy: 'w1' });
        assert.equal(updates[0].data.status, 'done');
    });

    it('puts a failed event back with backoff, and fails it for good after the last attempt', async () => {
        const { updates } = setup([raw(1, { attempts: 1 }), raw(2, { attempts: MAX_ATTEMPTS }), raw(3)]);
        registerRecordEventHandler({
            name: 'workflows',
            accepts: () => true,
            handle: async (e) => {
                if (e.id !== '3') throw new Error('boom');
            },
        });
        const result = await processRecordEvents('w1', 100, () => NOW);
        assert.deepEqual(result, { claimed: 3, done: 1, retried: 1, failed: 1 });
        const retry = updates.find((u) => (u.where as { id: bigint }).id === 1n)!;
        assert.equal(retry.data.status, 'pending');
        assert.equal(retry.data.lastError, 'workflows: boom');
        assert.equal((retry.data.availableAt as Date).toISOString(), '2026-12-01T10:00:30.000Z');
        const failed = updates.find((u) => (u.where as { id: bigint }).id === 2n)!;
        assert.equal(failed.data.status, 'failed');
        assert.deepEqual(updates.at(-1)!.where, { id: { in: [3n] }, claimedBy: 'w1' });
    });

    it('marks events done when no handler is registered', async () => {
        const { updates } = setup([raw(5)]);
        assert.deepEqual(await processRecordEvents('w1', 100, () => NOW), { claimed: 1, done: 1, retried: 0, failed: 0 });
        assert.equal(updates[0].data.status, 'done');
    });

    it('purges done events after 30 days and failed ones after 90', async () => {
        const { deletes } = setup([]);
        assert.equal(await purgeRecordEvents(NOW), 4);
        assert.deepEqual(deletes, [
            { status: 'done', processedAt: { lt: new Date('2026-11-01T10:00:00Z') } },
            { status: 'failed', processedAt: { lt: new Date('2026-09-02T10:00:00Z') } },
        ]);
    });

    it('replays finished events from an id, optionally for one record', async () => {
        const { updates } = setup([]);
        assert.equal(await replayRecordEvents({ fromId: '100', entityType: 'Lead', entityId: '42' }), 3);
        assert.deepEqual(updates[0].where, { id: { gte: 100n }, status: { in: ['done', 'failed'] }, entityType: 'Lead', entityId: '42' });
        assert.equal(updates[0].data.status, 'pending');
        assert.equal(updates[0].data.attempts, 0);
    });
});
