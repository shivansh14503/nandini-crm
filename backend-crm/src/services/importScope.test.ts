import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../config/prisma.js';
import {
    beginChunkRow,
    bufferAuditEntries,
    chunkCounters,
    closeChunk,
    endChunkRow,
    finishChunk,
    importMemo,
    inImportScope,
    markChunkCounters,
    openChunk,
    resetImportMemo,
    restoreChunkCounters,
    runInImportScope,
    setChunkRowTime,
    type BufferedAuditEntry,
    type ChunkCounter,
} from './importScope.js';

const tx = { name: 'chunk tx' } as unknown as TransactionClient;
const otherTx = { name: 'other tx' } as unknown as TransactionClient;

describe('importMemo', () => {
    it('loads every time outside an import', async () => {
        let loads = 0;
        assert.equal(inImportScope(), false);
        await importMemo('k', async () => ++loads);
        await importMemo('k', async () => ++loads);
        assert.equal(loads, 2);
    });

    it('loads once per key inside an import, and again after a reset or a failed load', async () => {
        await runInImportScope(async () => {
            let loads = 0;
            assert.equal(await importMemo('k', async () => ++loads), 1);
            assert.equal(await importMemo('k', async () => ++loads), 1);
            assert.equal(await importMemo('other', async () => 'x'), 'x');
            resetImportMemo();
            assert.equal(await importMemo('k', async () => ++loads), 2);

            await assert.rejects(importMemo('bad', async () => Promise.reject(new Error('boom'))));
            await new Promise((resolve) => setImmediate(resolve));
            assert.equal(await importMemo('bad', async () => 'ok'), 'ok');
        });
    });

    it('does not share memos between imports', async () => {
        let loads = 0;
        await runInImportScope(() => importMemo('k', async () => ++loads));
        await runInImportScope(() => importMemo('k', async () => ++loads));
        assert.equal(loads, 2);
    });
});

describe('chunk audit buffer', () => {
    it('inserts directly outside a chunk row or on another client', async () => {
        const flush = async () => {};
        assert.equal(bufferAuditEntries(tx, ['a'], flush), false);
        await runInImportScope(async () => {
            assert.equal(bufferAuditEntries(tx, ['a'], flush), false);
            openChunk(tx);
            // Opened, but no row running.
            assert.equal(bufferAuditEntries(tx, ['a'], flush), false);
            beginChunkRow();
            assert.equal(bufferAuditEntries(otherTx, ['a'], flush), false);
            endChunkRow(true);
            closeChunk();
        });
    });

    it('keeps entries of kept rows, drops those of rolled-back rows, and flushes once at the end', async () => {
        const flushed: BufferedAuditEntry<string>[][] = [];
        const flush = async (_client: TransactionClient, buffered: BufferedAuditEntry<string>[]) => {
            flushed.push([...buffered]);
        };
        await runInImportScope(async () => {
            openChunk(tx);
            beginChunkRow();
            assert.equal(bufferAuditEntries(tx, ['row1'], flush), true);
            endChunkRow(true);
            beginChunkRow();
            bufferAuditEntries(tx, ['row2-a', 'row2-b'], flush);
            endChunkRow(false);
            beginChunkRow();
            bufferAuditEntries(tx, ['row3'], flush);
            endChunkRow(true);
            await finishChunk(tx);
            closeChunk();
        });
        assert.equal(flushed.length, 1);
        assert.deepEqual(
            flushed[0].map((b) => b.entry),
            ['row1', 'row3'],
        );
        assert.ok(flushed[0].every((b) => b.at instanceof Date));
    });
});

describe('chunk counters', () => {
    const counter = (value: number): ChunkCounter => ({ persisted: value, current: value, takenCodes: new Set(), prefetchedUpTo: value });

    it('are only offered inside a chunk row on the chunk client', async () => {
        const flush = async () => {};
        assert.equal(chunkCounters(tx, flush), undefined);
        await runInImportScope(async () => {
            openChunk(tx);
            assert.equal(chunkCounters(tx, flush), undefined);
            beginChunkRow();
            assert.ok(chunkCounters(tx, flush));
            assert.equal(chunkCounters(otherTx, flush), undefined);
            endChunkRow(true);
            closeChunk();
        });
    });

    it('restore the numbers a rolled-back row took, and store counters before the audit insert', async () => {
        const order: string[] = [];
        let stored: Map<string, ChunkCounter> | undefined;
        await runInImportScope(async () => {
            openChunk(tx);
            beginChunkRow();
            bufferAuditEntries(tx, ['row1'], async () => void order.push('audit'));
            const counters = chunkCounters(tx, async (_client, c) => {
                order.push('counters');
                stored = c;
            })!;
            counters.set('PRD', counter(5));
            endChunkRow(true);

            // Row 2 takes number 6, then fails: its number goes back.
            beginChunkRow();
            chunkCounters(tx, async () => {})!.get('PRD')!.current = 6;
            endChunkRow(false);

            beginChunkRow();
            const third = chunkCounters(tx, async () => {})!.get('PRD')!;
            assert.equal(third.current, 5);
            third.current = 6;
            endChunkRow(true);

            await finishChunk(tx);
            closeChunk();
        });
        assert.deepEqual(order, ['counters', 'audit']);
        assert.equal(stored?.get('PRD')?.current, 6);
    });

    it('forget a counter first used by a row that rolled back (its counter update rolled back too)', async () => {
        await runInImportScope(async () => {
            openChunk(tx);
            beginChunkRow();
            chunkCounters(tx, async () => {})!.set('LD', counter(10));
            endChunkRow(false);
            beginChunkRow();
            assert.equal(chunkCounters(tx, async () => {})!.has('LD'), false);
            endChunkRow(true);
            closeChunk();
        });
    });
});

describe('bulk save support', () => {
    const counter = (value: number): ChunkCounter => ({ persisted: value, current: value, takenCodes: new Set(), prefetchedUpTo: value });

    it('stamps audit entries with the row time a bulk save sets, then with the call time again', async () => {
        const flushed: BufferedAuditEntry<string>[] = [];
        const at = new Date('2026-01-02T03:04:05.006Z');
        await runInImportScope(async () => {
            openChunk(tx);
            beginChunkRow();
            setChunkRowTime(at);
            bufferAuditEntries(tx, ['a'], async (_c, b) => void flushed.push(...b));
            setChunkRowTime(undefined);
            bufferAuditEntries(tx, ['b'], async () => {});
            endChunkRow(true);
            await finishChunk(tx);
            closeChunk();
        });
        assert.equal(flushed[0].at, at);
        assert.notEqual(flushed[1].at, at);
    });

    it('gives back numbers taken since a mark; a counter first taken since restarts at its database number', async () => {
        await runInImportScope(async () => {
            openChunk(tx);
            beginChunkRow();
            const counters = chunkCounters(tx, async () => {})!;
            counters.set('PRD', counter(5));
            const mark = markChunkCounters();
            counters.get('PRD')!.current = 7;
            counters.set('LD', counter(10));
            restoreChunkCounters(mark);
            assert.equal(counters.get('PRD')!.current, 5);
            // The next number of LD is 10 again (nextNumber(9) = 10), and nothing is stored for it (9 < persisted).
            assert.equal(counters.get('LD')!.current, 9);
            endChunkRow(true);
            closeChunk();
        });
    });
});

