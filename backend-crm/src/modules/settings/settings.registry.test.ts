import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { ADMIN_AREA_KEYS, defineSetting, findSetting, forgetSettingForTests, listSettings } from './settings.registry.js';

const schema = z.object({ minLength: z.number().int().min(6) });

describe('settings registry', () => {
    it('registers a setting and finds it by key and area', () => {
        const def = defineSetting({ key: 'test.registryOne', area: 'users', label: 'One', schema, defaultValue: () => ({ minLength: 8 }) });
        try {
            assert.equal(findSetting('test.registryOne'), def);
            assert.ok(listSettings('users').includes(def as never));
            assert.ok(!listSettings('data').includes(def as never));
        } finally {
            forgetSettingForTests('test.registryOne');
        }
    });

    it('refuses malformed keys, duplicates, unknown areas and a default that fails its schema', () => {
        const base = { area: 'users' as const, label: 'X', schema, defaultValue: () => ({ minLength: 8 }) };
        for (const key of ['nodot', 'Upper.case', 'a..b', 'a.b-c', `a.${'x'.repeat(80)}`]) {
            assert.throws(() => defineSetting({ ...base, key }), /dotted camelCase/, key);
        }
        defineSetting({ ...base, key: 'test.registryTwice' });
        try {
            assert.throws(() => defineSetting({ ...base, key: 'test.registryTwice' }), /defined twice/);
        } finally {
            forgetSettingForTests('test.registryTwice');
        }
        assert.throws(() => defineSetting({ ...base, key: 'test.badArea', area: 'nowhere' as never }), /unknown admin area/);
        assert.throws(() => defineSetting({ ...base, key: 'test.badDefault', defaultValue: () => ({ minLength: 2 }) }), /does not pass its own schema/);
        const strict = z.object({ minLength: z.number().int().min(10) });
        assert.throws(() => defineSetting({ ...base, key: 'test.badSaveDefault', saveSchema: strict }), /does not pass its own save schema/);
    });

    it('has the same admin areas, in the same order, as the admin home (frontend config/adminPages.tsx)', () => {
        const here = path.dirname(fileURLToPath(import.meta.url));
        const source = readFileSync(path.resolve(here, '../../../../frontend-crm/src/config/adminPages.tsx'), 'utf8');
        const block = source.slice(source.indexOf('export const ADMIN_AREAS'), source.indexOf('] as const;'));
        const keys = [...block.matchAll(/key: '([a-z]+)'/g)].map((m) => m[1]);
        assert.deepEqual(keys, [...ADMIN_AREA_KEYS]);
    });
});
