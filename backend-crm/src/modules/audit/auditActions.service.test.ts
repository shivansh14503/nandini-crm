import assert from 'node:assert/strict';
import { AsyncLocalStorage } from 'node:async_hooks';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { currentRevertTarget } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { DEFAULT_DISPLAY_FORMATS } from '../company-formats/core/displayFormats.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { leadService } from '../leads/lead.service.js';
import { auditActionsService, revertEntry } from './auditActions.service.js';

/**
 * Admin › Audit Log's Undo after `revertEntry` was extracted for "Undo this import" (DAT-04 PR D, spec §11): the real
 * `revertEntry` over a stubbed audit log and lead service. The import undo runner's tests use a fake revert, so this
 * is where its field filter, its early return, the REVERT scope and the caller's `wrap` are pinned.
 */

const ADMIN = { id: 1, username: 'admin', role: 'Admin' } as AuthUser;

/** A Lead UPDATE: Status New → Hot and City Pune → Delhi. */
const ENTRY = {
    id: 41n,
    entityType: 'Lead',
    entityId: 'l1',
    action: 'UPDATE',
    module: 'leads',
    route: null,
    changesJson: JSON.stringify({ status: { from: 'New', to: 'Hot' }, city: { from: 'Pune', to: 'Delhi' } }),
    entityCode: 'LD-1',
    entityLabel: 'Asha',
};

const real = new Map<string, unknown>();
function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

let record: Record<string, unknown>;
/** The REVERT entry pointing at ENTRY (null until an update wrote one), or a lookup that throws. */
let reversal: { id: bigint } | null;
let updates: { id: string; patch: Record<string, unknown>; target: ReturnType<typeof currentRevertTarget> }[];
let getById: (id: string) => Promise<object>;

beforeEach(() => {
    record = { id: 'l1', status: 'Hot', city: 'Mumbai' };
    reversal = null;
    updates = [];
    getById = async () => ({ ...record });
    stub('auditLog', {
        findUnique: async () => ({ ...ENTRY }),
        findFirst: async ({ where }: { where: { revertsId?: bigint } }) => (where.revertsId === ENTRY.id && reversal ? { ...reversal, action: 'REVERT', changedBy: 'admin', createdAt: new Date() } : null),
    });
    stub('user', { findMany: async () => [] });
    mock.method(companyFormatsService, 'load', async () => DEFAULT_DISPLAY_FORMATS);
    mock.method(formConfigService, 'getAllConfigs', async () => ({ fieldsByModule: {} }));
    mock.method(leadService, 'getById', async (id: string) => getById(id));
    mock.method(leadService, 'update', async (id: string, patch: Record<string, unknown>) => {
        updates.push({ id, patch, target: currentRevertTarget() });
        Object.assign(record, patch);
        // The update writes the entry's REVERT (runAsRevertOf makes it one).
        if (currentRevertTarget()) reversal = { id: 99n };
        return { ...record };
    });
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
});

describe('auditActionsService.undo (revertEntry)', () => {
    it('writes only the chosen ready fields, as the REVERT of the entry', async () => {
        const result = await auditActionsService.undo({ id: '41' }, { fields: ['status'] }, ADMIN);
        assert.equal(updates.length, 1);
        assert.deepEqual(updates[0].patch, { status: 'New' });
        assert.deepEqual(updates[0].target, { id: '41', entityType: 'Lead', entityId: 'l1' });
        assert.deepEqual(
            result.undone.map((f) => f.key),
            ['status'],
        );
        assert.deepEqual(result.conflicts, []);
        assert.equal(result.revertId, '99');
    });

    it('puts back every ready field and lists the ones changed since', async () => {
        const result = await auditActionsService.undo({ id: '41' }, {}, ADMIN);
        assert.deepEqual(updates[0].patch, { status: 'New' });
        assert.deepEqual(
            result.conflicts.map((f) => f.key),
            ['city'],
        );
    });

    it('answers 409 CONFLICT, one error per field, when nothing is ready, and writes nothing', async () => {
        record = { id: 'l1', status: 'Cold', city: 'Mumbai' };
        await assert.rejects(auditActionsService.undo({ id: '41' }, {}, ADMIN), (err: HttpError) => {
            assert.equal(err.statusCode, 409);
            assert.equal(err.code, 'CONFLICT');
            assert.equal(err.message, 'Every field of this change was changed again since, so there is nothing to undo.');
            assert.deepEqual(
                err.errors?.map((e) => e.path),
                [['status'], ['city']],
            );
            assert.match(err.errors?.[0].message ?? '', /is now “Cold”\./);
            return true;
        });
        record = { id: 'l1', status: 'New', city: 'Pune' };
        await assert.rejects(auditActionsService.undo({ id: '41' }, {}, ADMIN), (err: HttpError) => err.code === 'CONFLICT' && /already hold their earlier values/.test(err.message));
        assert.equal(updates.length, 0);
    });

    it('refuses an entry already undone (409 ALREADY_REVERSED) and passes the 404 of a gone record through', async () => {
        reversal = { id: 77n };
        await assert.rejects(auditActionsService.undo({ id: '41' }, {}, ADMIN), (err: HttpError) => err.statusCode === 409 && err.code === 'ALREADY_REVERSED' && /#77/.test(err.message));
        reversal = null;
        getById = async () => {
            throw HttpError.notFound('Lead not found');
        };
        await assert.rejects(revertEntry(ENTRY, ADMIN), (err: HttpError) => err.statusCode === 404);
        assert.equal(updates.length, 0);
    });
});

describe('revertEntry (import undo)', () => {
    it('runs the update inside the caller’s wrap, itself inside the REVERT scope', async () => {
        const marker = new AsyncLocalStorage<string>();
        const seen: { marker: string | undefined; target: ReturnType<typeof currentRevertTarget> }[] = [];
        mock.method(leadService, 'update', async (_id: string, patch: Record<string, unknown>) => {
            seen.push({ marker: marker.getStore(), target: currentRevertTarget() });
            Object.assign(record, patch);
            return { ...record };
        });
        const wrap = <T>(fn: () => Promise<T>) => marker.run('import-undo', fn);
        const result = await revertEntry(ENTRY, ADMIN, { wrap });
        assert.deepEqual(seen, [{ marker: 'import-undo', target: { id: '41', entityType: 'Lead', entityId: 'l1' } }]);
        assert.deepEqual(
            result.undone.map((p) => p.key),
            ['status'],
        );
        assert.deepEqual(
            result.conflicts.map((p) => p.key),
            ['city'],
        );
    });

    it('returns without writing when no chosen field is ready', async () => {
        const result = await revertEntry(ENTRY, ADMIN, { fields: ['city'] });
        assert.deepEqual(result.ready, []);
        assert.deepEqual(
            result.chosen.map((p) => p.key),
            ['city'],
        );
        assert.equal(updates.length, 0);
    });
});

describe('auditActionsService.undoPreview', () => {
    it('can undo while a field is ready, and not once none is', async () => {
        assert.equal((await auditActionsService.undoPreview({ id: '41' }, ADMIN)).canUndo, true);
        record = { id: 'l1', status: 'Cold', city: 'Mumbai' };
        const preview = await auditActionsService.undoPreview({ id: '41' }, ADMIN);
        assert.equal(preview.canUndo, false);
        assert.deepEqual(
            preview.fields.map((f) => [f.key, f.status]),
            [
                ['status', 'conflict'],
                ['city', 'conflict'],
            ],
        );
    });
});
