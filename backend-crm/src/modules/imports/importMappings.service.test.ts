import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { createImportMappingsService, MAX_PERSONAL_MAPPINGS, recentMappings, type ImportMappingRow, type ImportMappingsDeps } from './importMappings.service.js';

/** DAT-04 PR E: saved column mappings. */

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const ravi: AuthUser = { id: 2, username: 'ravi', role: 'User' };
const asha: AuthUser = { id: 3, username: 'asha', role: 'User' };
const admin2: AuthUser = { id: 4, username: 'admin2', role: 'Admin' };

type Where = Record<string, unknown>;

/** Enough of Prisma's where for these tests: equality, `NOT: { id }` and `OR`. */
function matches(row: ImportMappingRow, where: Where = {}): boolean {
    return Object.entries(where).every(([key, value]) => {
        if (key === 'OR') return (value as Where[]).some((w) => matches(row, w));
        if (key === 'NOT') return !matches(row, value as Where);
        if (value instanceof Date) return (row as unknown as Record<string, unknown>)[key] instanceof Date && ((row as unknown as Record<string, Date>)[key]).getTime() === value.getTime();
        return (row as unknown as Record<string, unknown>)[key] === value;
    });
}

function fakeDeps() {
    const rows: ImportMappingRow[] = [];
    const audits: { action: string; entityId: string }[] = [];
    let n = 0;
    let clock = Date.parse('2026-12-05T10:00:00Z');
    const importMapping = {
        findMany: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)),
        findFirst: async ({ where }: { where: Where }) => rows.find((r) => matches(r, where)) ?? null,
        findUnique: async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
        count: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).length,
        create: async ({ data }: { data: Partial<ImportMappingRow> }) => {
            const now = new Date((clock += 1000));
            const row = { id: `m${++n}`, shared: false, optionsJson: null, createdAt: now, updatedAt: now, lastUsedAt: now, ...data } as ImportMappingRow;
            rows.push(row);
            return row;
        },
        updateMany: async ({ where, data }: { where: Where; data: Partial<ImportMappingRow> }) => {
            const hit = rows.filter((r) => matches(r, where));
            hit.forEach((r) => Object.assign(r, data, data.updatedAt ? { updatedAt: new Date((clock += 1000)) } : {}));
            return { count: hit.length };
        },
        deleteMany: async ({ where }: { where: Where }) => {
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) rows.splice(i, 1);
            return { count: before - rows.length };
        },
    };
    const db = { importMapping, importRun: { findMany: async () => [] } } as unknown as ImportMappingsDeps['db'];
    const deps: ImportMappingsDeps = { db, transaction: (fn) => fn(db), audit: async (_tx, entry) => void audits.push({ action: entry.action, entityId: entry.entityId }) };
    return { rows, audits, service: createImportMappingsService(deps) };
}

const body = (name: string, extra: Record<string, unknown> = {}) => ({ entity: 'leads' as const, name, shared: false, headers: ['Name', 'Mobile'], mapping: { name: 'Name', mobile: 'Mobile' }, ...extra });

const code = (c: string) => (err: unknown) => err instanceof HttpError && err.code === c;

describe('import mappings', () => {
    it('keeps personal mappings to their owner, and shares only for Data admins (audited)', async () => {
        const { service, audits } = fakeDeps();
        const mine = await service.create(body('Tally export'), ravi);
        assert.equal(mine.canEdit, true);
        assert.deepEqual(mine.mapping, { name: 'Name', mobile: 'Mobile' });
        assert.equal(audits.length, 0);
        await assert.rejects(service.create(body('Shared one', { shared: true }), ravi), (err: unknown) => err instanceof HttpError && err.statusCode === 403);
        await service.create(body('Shared one', { shared: true }), admin);
        assert.deepEqual(audits, [{ action: 'CREATE', entityId: 'm2' }]);

        const forAsha = await service.list('leads', asha);
        assert.deepEqual(forAsha.items.map((m) => [m.name, m.canEdit]), [['Shared one', false]]);
        await assert.rejects(service.remove(mine.id, asha), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
        await assert.rejects(service.remove('m2', ravi), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
    });

    it('refuses a taken name, a full list and a stale write', async () => {
        const { service } = fakeDeps();
        const first = await service.create(body('A'), ravi);
        await assert.rejects(service.create(body('A'), ravi), code('IMPORT_MAPPING_NAME_TAKEN'));
        await service.create(body('A'), asha); // another owner's personal name is free
        await service.create(body('Team', { shared: true }), admin);
        await service.create(body('Team'), ravi); // a personal name may repeat a shared one
        const adminsTeam = await service.create(body('Team'), admin2);
        await assert.rejects(service.update(adminsTeam.id, { shared: true, updatedAt: adminsTeam.updatedAt }, admin2), code('IMPORT_MAPPING_NAME_TAKEN'));
        for (let i = 0; i < MAX_PERSONAL_MAPPINGS - 2; i++) await service.create(body(`M${i}`), ravi);
        await assert.rejects(service.create(body('One more'), ravi), code('IMPORT_MAPPING_LIMIT'));

        const renamed = await service.update(first.id, { name: 'B', updatedAt: first.updatedAt }, ravi);
        assert.equal(renamed.name, 'B');
        await assert.rejects(service.update(first.id, { name: 'C', updatedAt: first.updatedAt }, ravi), code('STALE_WRITE'));
    });

    it('records a use only of a mapping the importer may use, for that module', async () => {
        const { service } = fakeDeps();
        const mine = await service.create(body('Mine'), ravi);
        assert.deepEqual(await service.used(mine.id, 'leads', ravi), { id: mine.id, name: 'Mine' });
        assert.equal(await service.used(mine.id, 'leads', asha), null);
        assert.equal(await service.used(mine.id, 'contacts', ravi), null);
    });
});

describe('recentMappings', () => {
    it('keeps the newest run per header set, skipping runs without a mapping', () => {
        const at = (s: string) => new Date(`2026-12-0${s}T10:00:00Z`);
        const recent = recentMappings([
            { headersKey: 'k1', mappingJson: '{"name":"Name"}', fileName: 'b.xlsx', createdAt: at('5') },
            { headersKey: 'k1', mappingJson: '{"name":"Full name"}', fileName: 'a.xlsx', createdAt: at('4') },
            { headersKey: 'k2', mappingJson: 'not json', fileName: null, createdAt: at('3') },
            { headersKey: 'k3', mappingJson: '{"mobile":"Phone"}', fileName: null, createdAt: at('2') },
        ]);
        assert.deepEqual(recent.map((r) => [r.headersKey, r.fileName]), [['k1', 'b.xlsx'], ['k3', null]]);
    });
});
