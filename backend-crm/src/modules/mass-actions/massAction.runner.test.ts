import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { recordMergedError } from '../shared/mergedRedirect.js';
import { buildModuleFieldConfig, checkModulePayload } from '../form-configs/customFieldValidator.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { currentDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { notificationsQuiet } from '../notifications/notification.quiet.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { applyRecord, runMassAction, STALE_AFTER_MS, VIEW_ONLY_SKIP_REASON, type MassDetail, type MassRecordService, type MassRunnerDeps } from './massAction.runner.js';
import type { MassModuleKey } from './massAction.modules.js';
import { memoryStore } from './testing/memoryStore.js';

const NOW = new Date('2026-12-02T10:00:00.000Z');
const ADMIN = { id: 7, username: 'asha', role: 'Data Admin', isActive: true };
const FULL = { view: 'all', create: 'all', edit: 'all', delete: 'all', export: 'all', import: 'all', bulk: 'all' };
const ALL_MODULES = Object.fromEntries(
    ['leads', 'contacts', 'organizations', 'opportunities', 'quotations', 'contracts', 'tickets', 'referrals', 'activities', 'products'].map((m) => [m, FULL]),
);

/** A module service over an in-memory table, recording every call. */
function fakeService(records: Record<string, Record<string, unknown>>, refuse: Record<string, Error> = {}) {
    const calls: { op: string; id: string; patch?: Record<string, unknown>; user: AuthUser }[] = [];
    const service: MassRecordService = {
        async getById(id, user) {
            calls.push({ op: 'get', id, user });
            const row = records[id];
            // A record merged into another (DAT-02): its getById answers 404 RECORD_MERGED.
            if (row?.mergedIntoId) throw recordMergedError('lead', { code: String(row.code) }, { id: String(row.mergedIntoId), code: 'LD-0001' });
            if (!row || row.isDeleted) throw HttpError.notFound('Lead not found');
            return { ...row };
        },
        async update(id, patch, user) {
            calls.push({ op: 'update', id, patch, user });
            if (refuse[id]) throw refuse[id];
            // What the service sees while it writes.
            records[id] = { ...records[id], ...patch, _quiet: notificationsQuiet(), _requestId: currentAuditOrigin()?.requestId };
            return records[id];
        },
        async bulkRemove(ids, user) {
            calls.push({ op: 'delete', id: ids[0], user });
            if (refuse[ids[0]]) throw refuse[ids[0]];
            const live = ids.filter((id) => records[id] && !records[id].isDeleted);
            const skipped = live.filter((id) => records[id].origin === 'followup').map((id) => ({ id, reason: 'Follow-up activities are deleted with their lead.' }));
            const deleted = live.filter((id) => !skipped.some((s) => s.id === id));
            for (const id of deleted) records[id] = { ...records[id], isDeleted: true };
            return { deleted: deleted.length, ids: deleted, notFound: ids.filter((id) => !live.includes(id)), skipped };
        },
    };
    return { service, calls };
}

function setup(opts: {
    records: Record<string, Record<string, unknown>>;
    refuse?: Record<string, Error>;
    run: Record<string, unknown>;
    actor?: typeof ADMIN | null;
    chunkRecords?: number;
    rolesLoad?: () => boolean;
}) {
    const store = memoryStore([{ id: 'run-1', status: 'queued', ...opts.run }]);
    const { service, calls } = fakeService(opts.records, opts.refuse);
    const audits: AuditEntry[] = [];
    const invalidated: string[] = [];
    const roleLoads = { count: 0 };
    let clock = NOW.getTime();
    const deps: MassRunnerDeps = {
        store,
        services: () => service,
        loadActor: async () => (opts.actor === undefined ? ADMIN : opts.actor),
        loadRoles: async () => {
            roleLoads.count += 1;
            return opts.rolesLoad ? opts.rolesLoad() : true;
        },
        audit: async (entry) => {
            audits.push(entry);
        },
        invalidate: async (module: MassModuleKey) => {
            invalidated.push(module);
        },
        now: () => new Date((clock += 1000)),
        chunkRecords: opts.chunkRecords ?? 2,
    };
    return { store, calls, audits, invalidated, deps, records: opts.records, roleLoads };
}

const transferRun = (ids: string[], extra: Record<string, unknown> = {}) => ({
    module: 'leads',
    action: 'transfer',
    idsJson: JSON.stringify(ids),
    total: ids.length,
    paramsJson: JSON.stringify({ assignTo: 'ravi', assignToName: 'Ravi Kumar' }),
    summary: `Change Assigned To to Ravi Kumar on ${ids.length} leads`,
    originJson: JSON.stringify({ requestId: 'http-1', source: 'UI', route: '/api/admin/mass-actions/', ipAddress: '10.0.0.5' }),
    ...extra,
});

const detailsOf = async (store: ReturnType<typeof memoryStore>) => JSON.parse((await store.get('run-1'))!.detailsJson) as MassDetail[];

describe('runMassAction', () => {
    beforeEach(() => setSnapshotForTests([{ name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: ALL_MODULES }]));
    afterEach(() => setSnapshotForTests(null));

    it('changes each record through the service, as the requester, quietly, grouped under the run id', async () => {
        const t = setup({
            records: {
                a: { id: 'a', leadCode: 'LD-1', name: 'Alpha', assignedTo: 'meena', status: 'New' },
                b: { id: 'b', leadCode: 'LD-2', name: 'Beta', assignedTo: 'Ravi', status: 'In Process' },
                c: { id: 'c', leadCode: 'LD-3', name: 'Gamma', assignedTo: 'meena', status: 'Qualified' },
            },
            run: transferRun(['a', 'b', 'c']),
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.processed, run.succeeded, run.skipped, run.failed], [3, 2, 1, 0]);
        assert.ok(run.startedAt && run.finishedAt);
        // A New lead keeps New: its own status is sent back with the owner.
        assert.deepEqual(t.calls.filter((c) => c.op === 'update').map((c) => c.patch), [
            { assignedTo: 'ravi', status: 'New' },
            { assignedTo: 'ravi', status: 'Qualified' },
        ]);
        assert.ok(t.calls.every((c) => c.user.username === 'asha' && c.user.role === 'Data Admin'));
        assert.equal(t.records.a._quiet, true);
        assert.equal(t.records.a._requestId, 'run-1');
        assert.deepEqual(await detailsOf(t.store), [{ id: 'b', label: 'LD-2 · Beta', reason: 'Already assigned to Ravi Kumar', kind: 'skipped' }]);
        assert.deepEqual(t.invalidated, ['leads']);
        assert.equal(t.audits.length, 1);
        assert.deepEqual(
            { ...t.audits[0], changes: undefined },
            { entityType: 'MassAction', entityId: 'run-1', action: 'MASS_ACTION', changedBy: 'asha', changes: undefined },
        );
        assert.deepEqual(t.audits[0].changes, {
            entity: 'leads',
            action: 'transfer',
            summary: 'Change Assigned To to Ravi Kumar on 3 leads',
            outcome: 'completed',
            total: 3,
            processed: 3,
            succeeded: 2,
            skipped: 1,
            failed: 0,
        });
    });

    it('records refusals as failed and locked activities / deleted records as skipped, without stopping', async () => {
        const t = setup({
            records: {
                a: { id: 'a', subject: 'Call', assignedTo: 'meena' },
                b: { id: 'b', subject: 'Follow-up', assignedTo: 'meena' },
                c: { id: 'c', subject: 'Visit', assignedTo: 'meena' },
                d: { id: 'd', subject: 'Gone', assignedTo: 'meena', isDeleted: true },
                e: { id: 'e', subject: 'Bad', assignedTo: 'meena' },
                f: { id: 'f', subject: 'Fine', assignedTo: 'meena' },
            },
            refuse: {
                a: HttpError.forbidden('You do not have permission to access or modify this record.'),
                b: new HttpError('This is a follow-up activity: change it on its lead.', 409, { code: 'FOLLOW_UP_ACTIVITY_LOCKED' }),
                c: new HttpError('Due Date cannot be in the past.', 400, { code: 'VALIDATION_ERROR', errors: [{ message: 'Pick a later date.', path: ['dueDate'] }] }),
                e: new HttpError('Someone else changed it.', 409, { code: 'WRITE_CONFLICT' }),
            },
            run: transferRun(['a', 'b', 'c', 'd', 'e', 'f'], { module: 'activities' }),
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.processed, run.succeeded, run.skipped, run.failed], [6, 1, 2, 3]);
        assert.deepEqual(await detailsOf(t.store), [
            { id: 'a', label: 'Call', reason: 'You do not have permission to access or modify this record.', kind: 'failed' },
            { id: 'b', label: 'Follow-up', reason: 'This is a follow-up activity: change it on its lead.', kind: 'skipped' },
            { id: 'c', label: 'Visit', reason: 'Due Date cannot be in the past. Pick a later date.', kind: 'failed' },
            { id: 'd', label: 'd', reason: 'Already deleted', kind: 'skipped' },
            { id: 'e', label: 'Bad', reason: 'Someone else changed it.', kind: 'failed' },
        ]);
    });

    it('skips a record merged into another as already deleted (404 RECORD_MERGED, DAT-02)', async () => {
        const t = setup({
            records: {
                a: { id: 'a', subject: 'Call', assignedTo: 'meena' },
                m: { id: 'm', code: 'LD-0002', subject: 'Merged', assignedTo: 'meena', isDeleted: true, mergedIntoId: 'a' },
            },
            run: transferRun(['a', 'm'], { module: 'activities' }),
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.processed, run.succeeded, run.skipped, run.failed], [2, 1, 1, 0]);
        assert.deepEqual(await detailsOf(t.store), [{ id: 'm', label: 'm', reason: 'Already deleted', kind: 'skipped' }]);
    });

    it('sets a custom field with the record’s other custom fields and skips records already set', async () => {
        const t = setup({
            records: {
                a: { id: 'a', name: 'A', customFields: { region: 'south', tier: 'gold' } },
                b: { id: 'b', name: 'B', customFields: { region: 'north' } },
            },
            run: { ...transferRun(['a', 'b']), action: 'update', paramsJson: JSON.stringify({ fieldKey: 'region', fieldType: 'select', isCustom: true, value: 'north' }) },
        });
        await runMassAction('run-1', t.deps);
        assert.deepEqual(t.calls.filter((c) => c.op === 'update').map((c) => c.patch), [{ customFields: { region: 'north', tier: 'gold' } }]);
        assert.deepEqual(await detailsOf(t.store), [{ id: 'b', label: 'B', reason: 'Already set', kind: 'skipped' }]);
    });

    it('deletes one record at a time, skipping follow-ups and records already deleted', async () => {
        const t = setup({
            records: { a: { id: 'a', subject: 'A' }, b: { id: 'b', subject: 'B', origin: 'followup' }, c: { id: 'c', subject: 'C', isDeleted: true } },
            run: { ...transferRun(['a', 'b', 'c']), module: 'activities', action: 'delete', paramsJson: '{}' },
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.deepEqual([run.succeeded, run.skipped, run.failed], [1, 2, 0]);
        assert.equal(t.records.a.isDeleted, true);
        assert.deepEqual((await detailsOf(t.store)).map((d) => d.reason), ['Follow-up activities are deleted with their lead.', 'Already deleted']);
    });

    it('stops after the current chunk when cancelled', async () => {
        const records = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id) => [id, { id, name: id, assignedTo: 'meena' }]));
        const t = setup({ records, run: transferRun(Object.keys(records)), chunkRecords: 2 });
        const update = t.deps.services('leads').update;
        // Cancel arrives while the first chunk runs.
        let cancelled = false;
        t.deps.services = () => ({
            ...fakeService(records).service,
            update: async (id, patch, user) => {
                if (!cancelled) {
                    cancelled = await t.store.requestCancel('run-1', 'Cancelled by ravi.');
                }
                return update(id, patch, user);
            },
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'cancelled');
        assert.equal(run.message, 'Cancelled by ravi.');
        assert.equal(run.processed, 2);
        assert.equal(t.audits[0].changes && (t.audits[0].changes as { outcome: string }).outcome, 'cancelled');
    });

    it('resumes a stale run from where it stopped; a run with a fresh heartbeat is left alone', async () => {
        const records = Object.fromEntries(['a', 'b', 'c'].map((id) => [id, { id, name: id, assignedTo: 'meena' }]));
        const t = setup({
            records,
            run: { ...transferRun(['a', 'b', 'c']), status: 'running', processed: 2, succeeded: 2, heartbeatAt: new Date(NOW.getTime() - 10_000) },
        });
        await runMassAction('run-1', t.deps);
        assert.equal(t.calls.length, 0, 'another process still holds it');
        assert.equal((await t.store.get('run-1'))!.status, 'running');

        t.store.put({ ...(await t.store.get('run-1'))!, heartbeatAt: new Date(NOW.getTime() - STALE_AFTER_MS - 1) });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual(t.calls.filter((c) => c.op === 'update').map((c) => c.id), ['c']);
        assert.deepEqual([run.processed, run.succeeded], [3, 3]);
    });

    it('does nothing for a run that has ended or was cancelled while queued', async () => {
        const t = setup({ records: { a: { id: 'a', assignedTo: 'x' } }, run: { ...transferRun(['a']), status: 'cancelled' } });
        await runMassAction('run-1', t.deps);
        assert.equal(t.calls.length, 0);
        assert.equal(t.audits.length, 0);
    });

    it('fails the run when the requester is no longer active or lost the permission', async () => {
        const inactive = setup({ records: { a: { id: 'a', assignedTo: 'x' } }, run: transferRun(['a']), actor: { ...ADMIN, isActive: false } });
        await runMassAction('run-1', inactive.deps);
        const run = (await inactive.store.get('run-1'))!;
        assert.equal(run.status, 'failed');
        assert.match(run.message ?? '', /no longer an active user/);
        assert.equal(inactive.calls.length, 0);

        setSnapshotForTests([{ name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: { leads: { view: 'all', edit: 'none' } } }]);
        const noEdit = setup({ records: { a: { id: 'a', assignedTo: 'x' } }, run: transferRun(['a']) });
        await runMassAction('run-1', noEdit.deps);
        assert.match((await noEdit.store.get('run-1'))!.message ?? '', /can no longer edit leads/);
        assert.equal(noEdit.calls.length, 0);
    });

    it('loads the roles before checking the requester, fails closed without them, and refreshes them every chunk', async () => {
        const records = Object.fromEntries(['a', 'b', 'c', 'd', 'e'].map((id) => [id, { id, name: id, assignedTo: 'meena' }]));
        const t = setup({ records, run: transferRun(Object.keys(records)), chunkRecords: 2 });
        await runMassAction('run-1', t.deps);
        assert.equal((await t.store.get('run-1'))!.status, 'completed');
        // Once before the requester check, then once per chunk (3 chunks of 2, 2 and 1).
        assert.equal(t.roleLoads.count, 4);

        const none = setup({ records: { a: { id: 'a', assignedTo: 'x' } }, run: transferRun(['a']), rolesLoad: () => false });
        await runMassAction('run-1', none.deps);
        const run = (await none.store.get('run-1'))!;
        assert.equal(run.status, 'failed');
        assert.match(run.message ?? '', /Roles could not be loaded/);
        assert.equal(none.calls.length, 0);
    });

    it('stops without writing anything once another process took the run over', async () => {
        const records = Object.fromEntries(['a', 'b', 'c', 'd'].map((id) => [id, { id, name: id, assignedTo: 'meena' }]));
        const t = setup({ records, run: transferRun(Object.keys(records)), chunkRecords: 2 });
        const update = t.deps.services('leads').update;
        const takenOver = new Date(NOW.getTime() + 999_000);
        let first = true;
        t.deps.services = () => ({
            ...fakeService(records).service,
            update: async (id, patch, user) => {
                if (first) {
                    first = false;
                    // Runner B claims the run (its heartbeat) while A works on its first record.
                    const row = (await t.store.get('run-1'))!;
                    t.store.put({ ...row, heartbeatAt: takenOver, claimToken: 'runner-b', processed: 0 });
                }
                return update(id, patch, user);
            },
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'running', 'B still holds it');
        assert.equal(run.heartbeatAt?.getTime(), takenOver.getTime());
        assert.equal(run.processed, 0, 'A wrote no progress');
        assert.deepEqual(t.calls.filter((c) => c.op === 'update').map((c) => c.id), ['a', 'b'], 'A stopped after its chunk');
        assert.equal(t.audits.length, 0);
    });

    it('writes no outcome, audit or cache drop when the run was taken over just before it finished', async () => {
        const records = Object.fromEntries(['a', 'b'].map((id) => [id, { id, name: id, assignedTo: 'meena' }]));
        const t = setup({ records, run: transferRun(Object.keys(records)), chunkRecords: 5 });
        const finish = t.store.finish;
        t.store.finish = async (id, data, lease) => {
            // B claimed the run just before A's last write.
            t.store.put({ ...(await t.store.get(id))!, heartbeatAt: new Date(NOW.getTime() + 999_000), claimToken: 'runner-b' });
            return finish(id, data, lease);
        };
        await runMassAction('run-1', t.deps);
        assert.equal((await t.store.get('run-1'))!.status, 'running');
        assert.equal(t.audits.length, 0);
        assert.deepEqual(t.invalidated, []);
    });

    it('writes its heartbeat while one slow record runs', async () => {
        const records = { a: { id: 'a', name: 'a', assignedTo: 'meena' } };
        const t = setup({ records, run: transferRun(['a']) });
        t.deps.heartbeatMs = 5;
        const heartbeats: number[] = [];
        const progress = t.store.progress;
        t.store.progress = async (id, data, lease) => {
            heartbeats.push(data.heartbeatAt.getTime());
            return progress(id, data, lease);
        };
        const update = t.deps.services('leads').update;
        t.deps.services = () => ({
            ...fakeService(records).service,
            update: async (id, patch, user) => {
                await new Promise((resolve) => setTimeout(resolve, 40));
                return update(id, patch, user);
            },
        });
        await runMassAction('run-1', t.deps);
        assert.equal((await t.store.get('run-1'))!.status, 'completed');
        // The timer's beats while the record ran, then the chunk's own write: each accepted (the runner still holds its claim).
        assert.ok(heartbeats.length >= 3, `heartbeats: ${heartbeats.length}`);
    });

    it('sets one custom field although another required custom field is empty', async () => {
        const config = buildModuleFieldConfig(
            {
                categories: [],
                fieldsByModule: {
                    leads: [
                        { fieldKey: 'cf_b', label: 'B', fieldType: 'text', isSystem: false, isActive: true, isVisibleInForm: true, isRequired: true, isDeleted: false },
                        { fieldKey: 'cf_c', label: 'C', fieldType: 'text', isSystem: false, isActive: true, isVisibleInForm: true, isRequired: true, isDeleted: false },
                    ],
                },
                moduleTabs: {},
            } as unknown as FormConfigsPayload,
            'leads',
        );
        const records: Record<string, Record<string, unknown>> = { a: { id: 'a', name: 'A', customFields: {} } };
        const t = setup({ records, run: { ...transferRun(['a']), action: 'update', paramsJson: JSON.stringify({ fieldKey: 'cf_b', fieldType: 'text', isCustom: true, value: 'x' }) } });
        const update = t.deps.services('leads').update;
        t.deps.services = () => ({
            ...fakeService(records).service,
            // What every module service's update does with the custom field bag.
            update: async (id, patch, user) => {
                checkModulePayload(config, {}, patch.customFields as Record<string, unknown>, {
                    submittedKeys: new Set(Object.keys(patch)),
                    previousCustomFields: records[id].customFields as Record<string, unknown>,
                });
                return update(id, patch, user);
            },
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.deepEqual([run.succeeded, run.failed], [1, 0], run.detailsJson);
        assert.deepEqual(t.records.a.customFields, { cf_b: 'x' });
    });
});

describe('applyRecord', () => {
    it("skips a record the user can only view, with why, and doesn't try to change it (CRM-489)", async () => {
        setSnapshotForTests([{ name: 'Reader', adminPanel: false, permissions: { contacts: { view: 'all', create: 'none', edit: 'own', delete: 'none' } } }]);
        try {
            const { service } = fakeService({ c1: { id: 'c1', name: 'Ravi', officePhone: '', assignedTo: 'nupur', createdBy: 'nupur' } });
            let updates = 0;
            service.update = async () => {
                updates += 1;
                throw new Error('not reached');
            };
            const reader = { id: 9, username: 'palak', role: 'Reader' };
            const outcome = await applyRecord('contacts', 'update', { fieldKey: 'officePhone', fieldType: 'phone', value: '+919811234567' }, service, reader, 'c1');
            assert.equal(outcome.kind, 'skipped');
            assert.equal((outcome as { reason: string }).reason, VIEW_ONLY_SKIP_REASON);
            assert.equal(updates, 0);
        } finally {
            setSnapshotForTests(null);
        }
    });

    it('skips an opportunity locked by its sub-opportunities, with why (CRM-694)', async () => {
        const locked = new HttpError('This opportunity has a sub-opportunity.', 403, { code: 'PARENT_LOCKED' });
        const { service } = fakeService({ o1: { id: 'o1', opportunityCode: 'OPP-0001', type: '' } }, { o1: locked });
        const outcome = await applyRecord('opportunities', 'update', { fieldKey: 'type', fieldType: 'select', value: 'New Business' }, service, { id: 1, username: 'asha', role: 'Admin' }, 'o1');
        assert.equal(outcome.kind, 'skipped');
        assert.equal((outcome as { reason: string }).reason, locked.message);
    });

    it('reports a refused read as failed (an update needs the record)', async () => {
        const { service } = fakeService({});
        service.getById = async () => {
            throw HttpError.forbidden('No access.');
        };
        const outcome = await applyRecord('leads', 'update', { fieldKey: 'leadType', fieldType: 'select', value: 'Hot' }, service, { id: 1, username: 'a', role: 'x' }, 'z');
        assert.deepEqual(outcome, { kind: 'failed', label: 'z', reason: 'No access.' });
    });

    it('updates under the changed-values-only duplicate policy (DAT-01 D15)', async () => {
        const { service } = fakeService({ c1: { id: 'c1', name: 'Ravi', officePhone: '', assignedTo: ADMIN.username } });
        let seen: ReturnType<typeof currentDuplicatePolicy> | undefined;
        const update = service.update;
        service.update = async (id, patch, user) => {
            seen = currentDuplicatePolicy();
            return update(id, patch, user);
        };
        const outcome = await applyRecord('contacts', 'update', { fieldKey: 'officePhone', fieldType: 'phone', value: '+919811234567' }, service, ADMIN, 'c1');
        assert.equal(outcome.kind, 'succeeded');
        assert.equal(seen?.updateMode, 'changedOnly');
        // A run has no request, so no confirmation token and warnings are refused.
        assert.equal(seen?.onWarn, 'refuse');
        assert.deepEqual(seen?.tokens, []);
    });

    it('fails an item that hits a duplicate warning, with its message (a run cannot confirm it)', async () => {
        const message = 'Office phone +919811234567 is already on contact CON-12 (Ravi Kumar).';
        const warning = new HttpError(message, 409, { code: 'DUPLICATE_WARNING', errors: [{ message, path: ['officePhone'] }] });
        const { service } = fakeService({ c1: { id: 'c1', name: 'Ravi', officePhone: '', assignedTo: ADMIN.username } }, { c1: warning });
        const outcome = await applyRecord('contacts', 'update', { fieldKey: 'officePhone', fieldType: 'phone', value: '+919811234567' }, service, ADMIN, 'c1');
        assert.equal(outcome.kind, 'failed');
        assert.equal(outcome.kind === 'failed' && outcome.reason, message);
    });
});
