import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { auditContextMiddleware, runWithAuditOrigin } from './auditContext.js';
import { requestMemo } from './requestMemo.js';

/** Runs `work` the way a route handler runs: inside the context the first middleware opens for a request. */
function inRequest<T>(method: string, work: () => Promise<T>): Promise<T> {
    const req = { method, get: () => undefined } as unknown as Request;
    const res = { setHeader: () => undefined } as unknown as Response;
    return new Promise<T>((resolve, reject) => {
        auditContextMiddleware(req, res, () => {
            work().then(resolve, reject);
        });
    });
}

/** A loader that counts its runs and answers after a tick, like a database read. */
function counted<T>(value: T) {
    const loader = async () => {
        loader.runs += 1;
        await new Promise((r) => setTimeout(r, 1));
        return value;
    };
    loader.runs = 0;
    return loader;
}

describe('requestMemo (CRM-759)', () => {
    it('loads once per GET, for callers side by side and one after the other', async () => {
        const loader = counted(new Set(['lead']));
        await inRequest('GET', async () => {
            const [a, b] = await Promise.all([requestMemo('shown', loader), requestMemo('shown', loader)]);
            const c = await requestMemo('shown', loader);
            assert.equal(a, b);
            assert.equal(a, c);
        });
        assert.equal(loader.runs, 1);
    });

    it('keeps each key and each request apart', async () => {
        const users = counted('users');
        const series = counted('series');
        const first = await inRequest('GET', async () => [await requestMemo('users', users), await requestMemo('series', series)]);
        const second = await inRequest('HEAD', async () => [await requestMemo('users', users), await requestMemo('users', users)]);
        assert.deepEqual(first, ['users', 'series']);
        assert.deepEqual(second, ['users', 'users']);
        assert.equal(users.runs, 2, 'once per request');
        assert.equal(series.runs, 1);
    });

    it('loads every time in a request that may change data', async () => {
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
            const loader = counted(1);
            await inRequest(method, async () => {
                await requestMemo('k', loader);
                await requestMemo('k', loader);
            });
            assert.equal(loader.runs, 2, method);
        }
    });

    it('loads every time outside a request: plain code, a job, an import', async () => {
        const loader = counted(1);
        await requestMemo('k', loader);
        await requestMemo('k', loader);
        await runWithAuditOrigin({ source: 'JOB' }, async () => {
            await requestMemo('k', loader);
            await requestMemo('k', loader);
        });
        assert.equal(loader.runs, 4);
    });

    it('does not keep a failed load', async () => {
        let runs = 0;
        const loader = async () => {
            runs += 1;
            if (runs === 1) throw new Error('connection lost');
            return 'ok';
        };
        await inRequest('GET', async () => {
            await assert.rejects(requestMemo('k', loader), /connection lost/);
            assert.equal(await requestMemo('k', loader), 'ok');
            assert.equal(await requestMemo('k', loader), 'ok');
        });
        assert.equal(runs, 2);
    });
});
