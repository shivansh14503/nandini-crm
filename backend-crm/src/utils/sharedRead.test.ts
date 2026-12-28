import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { describe, it } from 'node:test';
import { sharedRead } from './sharedRead.js';

describe('sharedRead', () => {
    it('reads once for everybody who asks for the same key, and once per key', async () => {
        const shared = sharedRead<number>(1_000);
        let reads = 0;
        const read = async () => {
            reads += 1;
            await wait(5);
            return reads;
        };
        assert.deepEqual(await Promise.all([shared('a', read), shared('a', read)]), [1, 1]);
        assert.equal(await shared('a', read), 1);
        assert.equal(await shared('b', read), 2);
    });
    it('reads again once the time is over, counted from when the reading began', async () => {
        const shared = sharedRead<number>(30);
        let reads = 0;
        const slow = async () => {
            await wait(50);
            return (reads += 1);
        };
        // Longer than it is kept: shared while it is under way, and gone with its answer.
        assert.deepEqual(await Promise.all([shared('a', slow), shared('a', slow)]), [1, 1]);
        await wait(1);
        assert.equal(await shared('a', slow), 2);
    });
    it('does not keep a reading that failed', async () => {
        const shared = sharedRead<string>(1_000);
        await assert.rejects(shared('a', () => Promise.reject(new Error('no database'))), /no database/);
        assert.equal(await shared('a', () => Promise.resolve('ok')), 'ok');
    });
});
