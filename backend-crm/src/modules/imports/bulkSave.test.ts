import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ZodError } from 'zod';
import type { TransactionClient } from '../../config/prisma.js';
import { beginChunkRow, chunkCounters, closeChunk, endChunkRow, openChunk, runInImportScope, type ChunkCounter } from '../../services/importScope.js';
import { HttpError } from '../../utils/httpError.js';
import { checkBulkRow, earlierRows, inBatches, isRowDataError, rowClock, rowsPerInsert } from './bulkSave.js';

const tx = { name: 'chunk tx' } as unknown as TransactionClient;

describe('bulk save helpers', () => {
    it('a row refused by a rule fails and gives its number back; any other error stops the bulk save', async () => {
        await runInImportScope(async () => {
            openChunk(tx);
            beginChunkRow();
            const counters = chunkCounters(tx, async () => {})!;
            counters.set('PRD', { persisted: 3, current: 3, takenCodes: new Set(), prefetchedUpTo: 3 } satisfies ChunkCounter);
            const failed = await checkBulkRow(async () => {
                counters.get('PRD')!.current = 4;
                throw HttpError.conflict('duplicate');
            });
            assert.equal(failed.ok, false);
            assert.equal(counters.get('PRD')!.current, 3);
            const kept = await checkBulkRow(async () => (counters.get('PRD')!.current = 4));
            assert.deepEqual(kept, { ok: true, value: 4 });
            await assert.rejects(checkBulkRow(async () => Promise.reject(new Error('code too long'))));
            await assert.rejects(checkBulkRow(async () => Promise.reject(new HttpError('busy', 503, { code: 'SERVER_BUSY' }))));
            endChunkRow(true);
            closeChunk();
        });
    });

    it('classes rule errors as row data, lock errors not', () => {
        assert.equal(isRowDataError(new ZodError([])), true);
        assert.equal(isRowDataError(HttpError.badRequest('bad')), true);
        assert.equal(isRowDataError(new HttpError('conflict', 409, { code: 'WRITE_CONFLICT' })), false);
        assert.equal(isRowDataError(new Error('x')), false);
    });

    it('gives each row a later time than the one before, and settles past the last one', async () => {
        const clock = rowClock();
        const times = Array.from({ length: 50 }, () => clock().getTime());
        assert.ok(times.every((t, i) => i === 0 || t > times[i - 1]));
        // Times run ahead of the wall clock; settle waits them out, so the next chunk's (or a single row's) times come after.
        await clock.settle();
        assert.ok(Date.now() > times[times.length - 1]);
        assert.ok(rowClock()().getTime() > times[times.length - 1]);
    });

    it('reads earlier-row lists and splits inserts under the parameter limit', () => {
        assert.deepEqual(earlierRows(null), []);
        assert.deepEqual(earlierRows('[{"j":0},{"j":3}]'), [0, 3]);
        assert.equal(rowsPerInsert(70) * 70 <= 2_100, true);
        assert.deepEqual(inBatches([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
    });
});
