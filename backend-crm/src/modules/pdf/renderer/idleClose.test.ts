import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { IdleClose } from './idleClose.js';

const IDLE = 40;

function tracker(idleMs = IDLE) {
    let closes = 0;
    const idle = new IdleClose(idleMs, () => {
        closes++;
    });
    return { idle, closes: () => closes };
}

describe('IdleClose (the PDF browser closes when it sits unused, CRM-769)', () => {
    it('closes once, a while after the last use', async () => {
        const { idle, closes } = tracker();
        assert.equal(await idle.use(async () => 'pdf'), 'pdf');
        assert.equal(closes(), 0, 'not at once');
        await sleep(IDLE * 3);
        assert.equal(closes(), 1);
        await sleep(IDLE * 3);
        assert.equal(closes(), 1, 'and not again until it is used again');
    });

    it('never closes while somebody is using it, however long that takes', async () => {
        const { idle, closes } = tracker();
        await idle.use(async () => {
            await sleep(IDLE * 4);
            assert.equal(closes(), 0);
        });
        assert.equal(closes(), 0);
        await sleep(IDLE * 3);
        assert.equal(closes(), 1);
    });

    it('starts the wait again with every use', async () => {
        const { idle, closes } = tracker(IDLE * 3);
        for (let i = 0; i < 5; i++) {
            await idle.use(async () => undefined);
            await sleep(IDLE);
        }
        assert.equal(closes(), 0, 'used every 40 ms with a 120 ms wait: still open');
        await sleep(IDLE * 6);
        assert.equal(closes(), 1);
    });

    it('waits for the last of several users', async () => {
        const { idle, closes } = tracker();
        const long = idle.use(() => sleep(IDLE * 5));
        await idle.use(async () => undefined);
        await sleep(IDLE * 3);
        assert.equal(closes(), 0, 'the first user is still running');
        await long;
        await sleep(IDLE * 3);
        assert.equal(closes(), 1);
    });

    it('counts a failed use as finished', async () => {
        const { idle, closes } = tracker();
        await assert.rejects(
            idle.use(async () => {
                throw new Error('render failed');
            }),
            /render failed/,
        );
        await sleep(IDLE * 3);
        assert.equal(closes(), 1);
    });

    it('closes nothing after stop, and nothing at all with a wait of 0', async () => {
        const stopped = tracker();
        await stopped.idle.use(async () => undefined);
        stopped.idle.stop();
        const never = tracker(0);
        await never.idle.use(async () => undefined);
        await sleep(IDLE * 3);
        assert.equal(stopped.closes(), 0);
        assert.equal(never.closes(), 0);
        await stopped.idle.use(async () => undefined);
        await sleep(IDLE * 3);
        assert.equal(stopped.closes(), 0, 'a use after stop does not start the wait again');
    });
});
