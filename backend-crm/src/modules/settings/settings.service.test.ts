import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { ZodError, z } from 'zod';
import { prisma } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { defineSetting, forgetSettingForTests, type SettingDefinition } from './settings.registry.js';
import { settingCacheKey, settingsService } from './settings.service.js';

/**
 * settings.service against a Prisma double: ModuleSetting rows in memory, a `$transaction` that hands the callback a
 * client over them (rolled back when it throws), audit and cache calls captured. Redis isn't running here, so reads go
 * straight to the double.
 */

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const KEY = 'test.servicePolicy';

interface Row {
    module: string;
    key: string;
    valueJson: string;
    version: number;
    updatedBy: string | null;
    updatedAt: Date;
}

const realDelegates = new Map<string, unknown>();
function stubDelegate(name: 'moduleSetting' | '$transaction', fake: unknown): void {
    const client = prisma as unknown as Record<string, unknown>;
    if (!realDelegates.has(name)) realDelegates.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}
function restoreDelegates(): void {
    for (const [name, real] of realDelegates) Object.defineProperty(prisma, name, { value: real, configurable: true, writable: true });
    realDelegates.clear();
}

type Where = { where: { module_key: { module: string; key: string } } };
function setup(initial: Row[] = []) {
    const rows = new Map(initial.map((r) => [`${r.module}:${r.key}`, { ...r }]));
    const id = ({ where }: Where) => `${where.module_key.module}:${where.module_key.key}`;
    const audits: AuditEntry[] = [];
    const events: string[] = [];
    const model = {
        findUnique: async (args: Where) => {
            const row = rows.get(id(args));
            return row ? { ...row } : null;
        },
        upsert: async (args: Where & { create: Omit<Row, 'updatedAt'>; update: Partial<Row> }) => {
            events.push('write');
            const before = rows.get(id(args));
            rows.set(id(args), before ? { ...before, ...args.update, updatedAt: new Date() } : { ...args.create, updatedAt: new Date() } as Row);
        },
        delete: async (args: Where) => {
            events.push('write');
            rows.delete(id(args));
        },
    };
    stubDelegate('moduleSetting', model);
    stubDelegate('$transaction', async (fn: (tx: unknown) => Promise<unknown>) => {
        const snapshot = new Map([...rows].map(([k, v]) => [k, { ...v }]));
        try {
            const result = await fn({ moduleSetting: model, $queryRaw: async () => [{ result: 0 }] });
            events.push('commit');
            return result;
        } catch (err) {
            rows.clear();
            for (const [k, v] of snapshot) rows.set(k, v);
            throw err;
        }
    });
    mock.method(auditService, 'record', async (_tx: unknown, entry: AuditEntry) => {
        audits.push(entry);
    });
    mock.method(cacheService, 'invalidate', async (...keys: string[]) => {
        events.push(`invalidate ${keys.join(' ')}`);
    });
    return { rows, audits, events, stored: () => rows.get(`company:${KEY}`) };
}

const stored = (value: unknown, version = 1, updatedBy = 'palak'): Row => ({
    module: 'company',
    key: KEY,
    valueJson: JSON.stringify(value),
    version,
    updatedBy,
    updatedAt: new Date('2026-11-30T10:00:00.000Z'),
});

const policySchema = z.object({ minLength: z.number().int().min(6).max(64), expiryDays: z.number().int().min(0) });
let POLICY: SettingDefinition<z.infer<typeof policySchema>>;

describe('settingsService', () => {
    beforeEach(() => {
        POLICY = defineSetting({ key: KEY, area: 'users', label: 'Password policy', schema: policySchema, defaultValue: () => ({ minLength: 8, expiryDays: 0 }) });
    });
    afterEach(() => {
        forgetSettingForTests(KEY);
        mock.restoreAll();
        restoreDelegates();
    });

    it('reads the default while nothing is saved', async () => {
        setup();
        assert.deepEqual(await settingsService.read(POLICY), { minLength: 8, expiryDays: 0 });
        const dto = await settingsService.get({ key: KEY }, admin);
        assert.deepEqual(
            { isDefault: dto.isDefault, version: dto.version, area: dto.area, label: dto.label },
            { isDefault: true, version: null, area: 'users', label: 'Password policy' },
        );
    });

    it('reads a stored value, and the default when the stored value no longer passes the schema', async () => {
        setup([stored({ minLength: 10, expiryDays: 90 }, 3)]);
        assert.deepEqual(await settingsService.read(POLICY), { minLength: 10, expiryDays: 90 });
        assert.equal((await settingsService.get({ key: KEY }, admin)).version, 3);
        mock.restoreAll();
        restoreDelegates();
        setup([stored({ minLength: 2 }, 4)]);
        assert.deepEqual(await settingsService.read(POLICY), { minLength: 8, expiryDays: 0 });
        const dto = await settingsService.get({ key: KEY }, admin);
        assert.equal(dto.isDefault, true);
        assert.equal(dto.version, 4, 'the version still guards the next save');
    });

    it('first save creates version 1, audits a CREATE and drops the cache key after the commit', async () => {
        const { audits, events, stored: row } = setup();
        const dto = await settingsService.save({ key: KEY }, { value: { minLength: 12, expiryDays: 0 }, clientVersion: null }, admin);
        assert.equal(dto.version, 1);
        assert.equal(dto.isDefault, false);
        assert.equal(row()?.updatedBy, 'admin');
        assert.equal(audits.length, 1);
        assert.equal(audits[0].entityType, 'Setting');
        assert.equal(audits[0].entityId, KEY);
        assert.equal(audits[0].action, 'CREATE');
        assert.deepEqual(audits[0].changes, { minLength: { from: 8, to: 12 }, _meta: { label: 'Password policy', area: 'users' } });
        assert.deepEqual(events, ['write', 'commit', `invalidate ${settingCacheKey(KEY)}`]);
    });

    it('a save bumps the version and audits only the changed fields', async () => {
        const { audits, stored: row } = setup([stored({ minLength: 10, expiryDays: 90 }, 2)]);
        const dto = await settingsService.save({ key: KEY }, { value: { minLength: 10, expiryDays: 30 }, clientVersion: 2 }, admin);
        assert.equal(dto.version, 3);
        assert.equal(row()?.version, 3);
        assert.equal(audits[0].action, 'UPDATE');
        assert.deepEqual(audits[0].changes, { expiryDays: { from: 90, to: 30 }, _meta: { label: 'Password policy', area: 'users' } });
    });

    it('a save from a stale screen is refused with 409 and changes nothing', async () => {
        const { audits, stored: row } = setup([stored({ minLength: 10, expiryDays: 90 }, 5)]);
        await assert.rejects(
            settingsService.save({ key: KEY }, { value: { minLength: 14, expiryDays: 90 }, clientVersion: 4 }, admin),
            (err: unknown) => err instanceof HttpError && err.statusCode === 409 && err.code === 'SETTING_VERSION_CONFLICT' && /palak changed Password policy/.test(err.message),
        );
        await assert.rejects(
            settingsService.save({ key: KEY }, { value: { minLength: 14, expiryDays: 90 }, clientVersion: null }, admin),
            (err: unknown) => err instanceof HttpError && err.statusCode === 409,
        );
        assert.equal(row()?.version, 5);
        assert.equal(audits.length, 0);
    });

    it('a save over a setting that was reset since is refused with 409', async () => {
        setup();
        await assert.rejects(
            settingsService.save({ key: KEY }, { value: { minLength: 14, expiryDays: 0 }, clientVersion: 2 }, admin),
            (err: unknown) => err instanceof HttpError && err.statusCode === 409 && /reset to its default/.test(err.message),
        );
    });

    it('saving the stored value writes and audits nothing', async () => {
        const { audits, events } = setup([stored({ minLength: 10, expiryDays: 90 }, 2)]);
        const dto = await settingsService.save({ key: KEY }, { value: { minLength: 10, expiryDays: 90 }, clientVersion: 2 }, admin);
        assert.equal(dto.version, 2);
        assert.equal(audits.length, 0);
        assert.deepEqual(events, ['commit']);
    });

    it('validates the value against the setting schema, with paths under value', async () => {
        setup();
        await assert.rejects(
            settingsService.save({ key: KEY }, { value: { minLength: 3, expiryDays: 0 }, clientVersion: null }, admin),
            (err: unknown) => err instanceof ZodError && err.issues[0].path.join('.') === 'value.minLength',
        );
        await assert.rejects(settingsService.save({ key: KEY }, { value: { minLength: 8, expiryDays: 0 } }, admin), ZodError);
    });

    it('a saveSchema checks saves only: a stored value past its tighter bound still reads (clamped by the read schema)', async () => {
        forgetSettingForTests(KEY);
        const readSchema = z.object({ minLength: z.number().int().min(6).max(64).transform((n) => Math.min(n, 12)), expiryDays: z.number().int().min(0) });
        const saveSchema = z.object({ minLength: z.number().int().min(6).max(12), expiryDays: z.number().int().min(0) });
        const def = defineSetting({ key: KEY, area: 'users', label: 'Password policy', schema: readSchema, saveSchema, defaultValue: () => ({ minLength: 8, expiryDays: 0 }) });
        setup([stored({ minLength: 20, expiryDays: 90 }, 2)]);
        assert.deepEqual(await settingsService.read(def), { minLength: 12, expiryDays: 90 }, 'clamped, the other field kept');
        assert.equal((await settingsService.get({ key: KEY }, admin)).isDefault, false);
        await assert.rejects(
            settingsService.save({ key: KEY }, { value: { minLength: 20, expiryDays: 90 }, clientVersion: 2 }, admin),
            (err: unknown) => err instanceof ZodError && err.issues[0].path.join('.') === 'value.minLength',
        );
        const saved = await settingsService.save({ key: KEY }, { value: { minLength: 12, expiryDays: 90 }, clientVersion: 2 }, admin);
        assert.equal(saved.version, 3);
    });

    it('afterChange runs after a written save or reset with the value in force, not after a no-op; its failure keeps the save', async () => {
        forgetSettingForTests(KEY);
        const seen: unknown[] = [];
        let fail = false;
        const def = defineSetting({
            key: KEY,
            area: 'users',
            label: 'Password policy',
            schema: policySchema,
            defaultValue: () => ({ minLength: 8, expiryDays: 0 }),
            afterChange: (value) => {
                if (fail) throw new Error('Redis down');
                seen.push(value);
            },
        });
        const { events } = setup();
        await settingsService.save({ key: KEY }, { value: { minLength: 12, expiryDays: 0 }, clientVersion: null }, admin);
        assert.deepEqual(seen, [{ minLength: 12, expiryDays: 0 }]);
        assert.equal(events.at(-1), `invalidate ${settingCacheKey(KEY)}`, 'after the commit and the cache drop');
        await settingsService.save({ key: KEY }, { value: { minLength: 12, expiryDays: 0 }, clientVersion: 1 }, admin);
        assert.equal(seen.length, 1, 'saving the stored value changes nothing');
        fail = true;
        const saved = await settingsService.save({ key: KEY }, { value: { minLength: 14, expiryDays: 0 }, clientVersion: 1 }, admin);
        assert.equal(saved.version, 2, 'the save stands');
        fail = false;
        await settingsService.reset({ key: KEY }, { clientVersion: 2 }, admin);
        assert.deepEqual(seen.at(-1), def.defaultValue());
    });

    it('an unknown key is a 404', async () => {
        setup();
        await assert.rejects(settingsService.get({ key: 'test.nobody' }, admin), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
    });

    it('reset deletes the row (version checked), audits a DELETE back to the default, and is a no-op when nothing is saved', async () => {
        const { audits, events, stored: row } = setup([stored({ minLength: 10, expiryDays: 90 }, 2)]);
        await assert.rejects(settingsService.reset({ key: KEY }, { clientVersion: 1 }, admin), (err: unknown) => err instanceof HttpError && err.statusCode === 409);
        const dto = await settingsService.reset({ key: KEY }, { clientVersion: 2 }, admin);
        assert.equal(row(), undefined);
        assert.deepEqual({ isDefault: dto.isDefault, version: dto.version }, { isDefault: true, version: null });
        assert.equal(audits.length, 1);
        assert.equal(audits[0].action, 'DELETE');
        assert.deepEqual(audits[0].changes, {
            minLength: { from: 10, to: 8 },
            expiryDays: { from: 90, to: 0 },
            _meta: { label: 'Password policy', area: 'users' },
        });
        events.length = 0;
        await settingsService.reset({ key: KEY }, { clientVersion: null }, admin);
        assert.deepEqual(events, ['commit']);
    });

    it('lists registered settings, optionally by area', async () => {
        setup();
        assert.ok((await settingsService.list({}, admin)).some((s) => s.key === KEY));
        assert.ok((await settingsService.list({ area: 'users' }, admin)).some((s) => s.key === KEY));
        assert.ok(!(await settingsService.list({ area: 'data' }, admin)).some((s) => s.key === KEY));
        await assert.rejects(settingsService.list({ area: 'nowhere' }, admin), ZodError);
    });

    it('lets only holders of a setting’s admin area list, read, save or reset it (SEC-10)', async () => {
        const { stored: row } = setup([stored({ minLength: 10, expiryDays: 90 }, 2)]);
        setSnapshotForTests([
            { name: 'HR', adminPanel: true, adminAreas: ['users'], permissions: {} },
            { name: 'Data Steward', adminPanel: true, adminAreas: ['data'], permissions: {} },
        ]);
        try {
            const hr: AuthUser = { id: 2, username: 'hr', role: 'HR' };
            const steward: AuthUser = { id: 3, username: 'steward', role: 'Data Steward' };
            assert.ok((await settingsService.list({}, hr)).some((s) => s.key === KEY));
            assert.equal((await settingsService.get({ key: KEY }, hr)).version, 2);

            const denied = (err: unknown) => err instanceof HttpError && err.statusCode === 403;
            assert.ok(!(await settingsService.list({}, steward)).some((s) => s.key === KEY));
            await assert.rejects(settingsService.list({ area: 'users' }, steward), denied);
            await assert.rejects(settingsService.get({ key: KEY }, steward), denied);
            await assert.rejects(settingsService.save({ key: KEY }, { value: { minLength: 12, expiryDays: 0 }, clientVersion: 2 }, steward), denied);
            await assert.rejects(settingsService.reset({ key: KEY }, { clientVersion: 2 }, steward), denied);
            // An unknown key is still a 404, whoever asks.
            await assert.rejects(settingsService.get({ key: 'test.nobody' }, steward), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
            assert.equal(row()?.version, 2);
        } finally {
            setSnapshotForTests(null);
        }
    });
});
