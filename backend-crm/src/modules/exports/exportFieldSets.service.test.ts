import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { createExportFieldSetsService, MAX_FIELD_SETS_PER_MODULE, type ExportFieldSetRow, type ExportFieldSetsDeps } from './exportFieldSets.service.js';

/** DAT-05 PR B: export field sets. */

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
type Where = Record<string, unknown>;

function matches(row: ExportFieldSetRow, where: Where = {}): boolean {
    return Object.entries(where).every(([key, value]) => {
        if (key === 'NOT') return !matches(row, value as Where);
        if (key === 'updatedAt') return row.updatedAt >= (value as { gte: Date }).gte && row.updatedAt < (value as { lt: Date }).lt;
        return (row as unknown as Record<string, unknown>)[key] === value;
    });
}

const configs = {
    categories: [],
    fieldsByModule: {
        leads: [
            { fieldKey: 'name', label: 'Name', fieldType: 'text', tabKey: 'overview', isSystem: true, isActive: true, isVisibleInForm: true, isDeleted: false, sectionLabel: '' },
            { fieldKey: 'budget', label: 'Budget', fieldType: 'amount', tabKey: 'overview', isSystem: false, isActive: true, isVisibleInForm: true, isDeleted: false, sectionLabel: '' },
        ],
    },
    moduleTabs: { leads: [{ key: 'overview', label: 'Overview' }] },
    moduleSettings: {},
} as unknown as FormConfigsPayload;

function fakeDeps() {
    const rows: ExportFieldSetRow[] = [];
    const audits: { action: string; entityId: string }[] = [];
    let n = 0;
    let clock = Date.parse('2026-12-05T10:00:00Z');
    const exportFieldSet = {
        findMany: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).sort((a, b) => Number(b.isDefault) - Number(a.isDefault) || a.name.localeCompare(b.name)),
        findUnique: async ({ where }: { where: { id: string } }) => rows.find((r) => r.id === where.id) ?? null,
        count: async ({ where }: { where: Where }) => rows.filter((r) => matches(r, where)).length,
        create: async ({ data }: { data: Partial<ExportFieldSetRow> }) => {
            if (rows.some((r) => r.module === data.module && r.name === data.name)) throw Object.assign(new Error('unique'), { code: 'P2002' });
            const now = new Date((clock += 1000));
            const row = { id: `s${++n}`, isDefault: false, updatedBy: null, createdAt: now, updatedAt: now, ...data } as ExportFieldSetRow;
            rows.push(row);
            return row;
        },
        updateMany: async ({ where, data }: { where: Where; data: Partial<ExportFieldSetRow> }) => {
            const hit = rows.filter((r) => matches(r, where));
            hit.forEach((r) => Object.assign(r, data, { updatedAt: new Date((clock += 1000)) }));
            return { count: hit.length };
        },
        deleteMany: async ({ where }: { where: Where }) => {
            const before = rows.length;
            for (let i = rows.length - 1; i >= 0; i--) if (matches(rows[i], where)) rows.splice(i, 1);
            return { count: before - rows.length };
        },
    };
    const db = { exportFieldSet } as unknown as ExportFieldSetsDeps['db'];
    const deps: ExportFieldSetsDeps = {
        db,
        transaction: (fn) => fn(db),
        audit: async (_tx, entry) => void audits.push({ action: entry.action, entityId: entry.entityId }),
        configs: async () => configs,
    };
    return { rows, audits, service: createExportFieldSetsService(deps) };
}

const code = (c: string) => (err: unknown) => err instanceof HttpError && err.code === c;

describe('export field sets', () => {
    it('creates, audits and keeps one default per module', async () => {
        const { service, audits } = fakeDeps();
        const a = await service.create({ module: 'leads', name: 'Short', fieldKeys: ['name'], isDefault: true }, admin);
        const b = await service.create({ module: 'leads', name: 'Money', fieldKeys: ['record.number', 'customFields.budget'], isDefault: true }, admin);
        const list = await service.list('leads');
        assert.deepEqual(
            list.map((s) => [s.id, s.isDefault]),
            [
                [b.id, true],
                [a.id, false],
            ],
        );
        assert.deepEqual(
            audits.map((x) => x.action),
            ['CREATE', 'UPDATE', 'CREATE'],
        );
    });

    it('rejects fields the form does not have, duplicate names and too many sets', async () => {
        const { service } = fakeDeps();
        await assert.rejects(service.create({ module: 'leads', name: 'X', fieldKeys: ['nope'], isDefault: false }, admin), code('VALIDATION_ERROR'));
        await service.create({ module: 'leads', name: 'X', fieldKeys: ['name'], isDefault: false }, admin);
        await assert.rejects(service.create({ module: 'leads', name: 'X', fieldKeys: ['name'], isDefault: false }, admin), code('EXPORT_FIELD_SET_NAME_TAKEN'));
        for (let i = 1; i < MAX_FIELD_SETS_PER_MODULE; i++) await service.create({ module: 'leads', name: `S${i}`, fieldKeys: ['name'], isDefault: false }, admin);
        await assert.rejects(service.create({ module: 'leads', name: 'One more', fieldKeys: ['name'], isDefault: false }, admin), code('EXPORT_FIELD_SET_LIMIT'));
    });

    it('updates with the optimistic lock and keeps saved keys whose field left the form', async () => {
        const { service, rows } = fakeDeps();
        const set = await service.create({ module: 'leads', name: 'A', fieldKeys: ['name'], isDefault: false }, admin);
        rows[0].fieldKeysJson = JSON.stringify(['name', 'customFields.retired']);
        const updated = await service.update(set.id, { fieldKeys: ['customFields.retired', 'name', 'customFields.budget'], updatedAt: set.updatedAt }, admin);
        assert.deepEqual(updated.fieldKeys, ['customFields.retired', 'name', 'customFields.budget']);
        await assert.rejects(service.update(set.id, { name: 'B', updatedAt: set.updatedAt }, admin), code('STALE_WRITE'));
        await service.remove(set.id, admin);
        assert.equal(rows.length, 0);
    });

    it('offers every column for the picker', async () => {
        const { service } = fakeDeps();
        const columns = await service.columns('leads');
        assert.deepEqual(
            columns.map((c) => c.key),
            ['record.number', 'name', 'customFields.budget', 'record.createdAt', 'record.createdBy', 'record.updatedAt', 'record.updatedBy', 'record.approvalStatus'],
        );
    });
});
