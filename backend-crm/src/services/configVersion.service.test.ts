import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { bumpConfigVersion, bumpConfigVersionOnChange, CONFIG_VERSION_KEY, isConfigChange, readConfigVersion } from './configVersion.service.js';

/** A Redis double holding plain strings (GET / SET with NX). */
function memoryStore() {
    const values = new Map<string, string>();
    return {
        values,
        get: async (key: string) => values.get(key) ?? null,
        set: async (key: string, value: string, nx?: 'NX') => {
            if (nx === 'NX' && values.has(key)) return null;
            values.set(key, value);
            return 'OK' as const;
        },
    };
}

describe('config version', () => {
    it('stays the same until a bump, then changes', async () => {
        const store = memoryStore();
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- test double of the ioredis client
        const s = store as any;
        const first = await readConfigVersion(s, () => true);
        assert.equal(await readConfigVersion(s, () => true), first);
        assert.equal(store.values.get(CONFIG_VERSION_KEY), first);
        const bumped = await bumpConfigVersion(s, () => true);
        assert.notEqual(bumped, first);
        assert.equal(await readConfigVersion(s, () => true), bumped);
    });

    it('falls back to the process copy while Redis is down, which still changes on a bump', async () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any -- never called
        const unused = {} as any;
        const before = await readConfigVersion(unused, () => false);
        const after = await bumpConfigVersion(unused, () => false);
        assert.notEqual(after, before);
        assert.equal(await readConfigVersion(unused, () => false), after);
    });

    it('treats only saves under the configuration areas as changes', () => {
        assert.equal(isConfigChange('PUT', '/api/form-configs/fields/12'), true);
        assert.equal(isConfigChange('POST', '/api/drawer-layouts'), true);
        assert.equal(isConfigChange('DELETE', '/api/admin/currencies/3'), true);
        assert.equal(isConfigChange('GET', '/api/form-configs'), false);
        assert.equal(isConfigChange('POST', '/api/leads'), false);
        assert.equal(isConfigChange('POST', '/api/form-configs-other'), false);
    });

    it('bumps after a successful save only', () => {
        let bumps = 0;
        const middleware = bumpConfigVersionOnChange(async () => {
            bumps += 1;
        });
        const run = (method: string, path: string, statusCode: number) => {
            const res = Object.assign(new EventEmitter(), { statusCode });
            middleware({ method, path } as Request, res as unknown as Response, () => undefined);
            res.emit('finish');
        };
        run('PATCH', '/api/form-configs/options/4', 200);
        run('PATCH', '/api/form-configs/options/4', 409);
        run('GET', '/api/form-configs', 200);
        run('POST', '/api/leads', 201);
        assert.equal(bumps, 1);
    });
});
