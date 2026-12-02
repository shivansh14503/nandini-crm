import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { notificationsQuiet } from '../notifications/notification.quiet.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { MassModuleKey } from './massAction.modules.js';
import {
    leaverModuleCounts,
    runMassAction,
    type LeaverParams,
    type MassDetail,
    type MassRecordService,
    type MassRunnerDeps,
    type OwnerNotice,
    type SeriesTransfer,
} from './massAction.runner.js';
import { memoryStore } from './testing/memoryStore.js';

const NOW = new Date('2026-12-02T10:00:00.000Z');
const FULL = { view: 'all', create: 'all', edit: 'all', delete: 'all', export: 'all', import: 'all' };
const VIEW_ONLY = { ...FULL, edit: 'none', delete: 'none' };
const MODULES = ['leads', 'contacts', 'organizations', 'opportunities', 'quotations', 'contracts', 'tickets', 'referrals', 'activities', 'products', 'partnerCompanies'];
const ADMIN = { id: 7, username: 'hr', role: 'HR Admin', isActive: true };

/** Module services over in-memory tables (one per module), recording every update. */
function fakeServices(tables: Partial<Record<MassModuleKey, Record<string, Record<string, unknown>>>>, refuse: Record<string, Error> = {}) {
    const updates: { module: MassModuleKey; id: string; patch: Record<string, unknown>; user: AuthUser; quiet: boolean }[] = [];
    const services = (module: MassModuleKey): MassRecordService => ({
        async getById(id) {
            const row = tables[module]?.[id];
            if (!row || row.isDeleted) throw HttpError.notFound('Not found');
            return { ...row };
        },
        async update(id, patch, user) {
            updates.push({ module, id, patch, user, quiet: notificationsQuiet() });
            if (refuse[`${module}:${id}`]) throw refuse[`${module}:${id}`];
            tables[module]![id] = { ...tables[module]![id], ...patch };
            return tables[module]![id];
        },
        async bulkRemove() {
            throw new Error('not used');
        },
    });
    return { services, updates };
}

const PARAMS: LeaverParams = {
    kind: 'leaver',
    leaverUserId: 42,
    leaver: 'asha',
    leaverName: 'Asha Rao',
    scope: 'open',
    parts: [
        { module: 'leads', assignTo: 'ravi', assignToName: 'Ravi Kumar' },
        { module: 'contacts', assignTo: 'meena', assignToName: 'Meena Iyer' },
        { module: 'activities', assignTo: 'ravi', assignToName: 'Ravi Kumar' },
    ],
};

function setup(opts: {
    ids: string[];
    tables: Partial<Record<MassModuleKey, Record<string, Record<string, unknown>>>>;
    refuse?: Record<string, Error>;
    series?: SeriesTransfer;
    params?: LeaverParams;
    run?: Record<string, unknown>;
}) {
    const params = opts.params ?? PARAMS;
    const store = memoryStore([
        {
            id: 'run-1',
            status: 'queued',
            module: 'leaver',
            action: 'transfer',
            idsJson: JSON.stringify(opts.ids),
            total: opts.ids.length,
            paramsJson: JSON.stringify(params),
            summary: "Move Asha Rao's open records (3 modules)",
            subjectUserId: 42,
            requestedById: ADMIN.id,
            requestedBy: ADMIN.username,
            ...opts.run,
        },
    ]);
    const { services, updates } = fakeServices(opts.tables, opts.refuse);
    const audits: AuditEntry[] = [];
    const invalidated: string[] = [];
    const notices: OwnerNotice[] = [];
    let clock = NOW.getTime();
    const deps: MassRunnerDeps = {
        store,
        services,
        loadActor: async () => ADMIN,
        loadRoles: async () => true,
        audit: async (entry) => {
            audits.push(entry);
        },
        invalidate: async (module) => {
            invalidated.push(module);
        },
        transferSeries: opts.series,
        notifyOwners: async (list) => {
            notices.push(...list);
        },
        now: () => new Date((clock += 1000)),
        chunkRecords: 2,
    };
    return { store, deps, updates, audits, invalidated, notices, tables: opts.tables };
}

const detailsOf = async (store: ReturnType<typeof memoryStore>) => JSON.parse((await store.get('run-1'))!.detailsJson) as MassDetail[];

describe('leaver record transfer run', () => {
    beforeEach(() =>
        setSnapshotForTests([
            { name: 'HR Admin', adminPanel: true, adminAreas: ['users'], permissions: Object.fromEntries(MODULES.map((m) => [m, FULL])) },
            { name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: Object.fromEntries(MODULES.map((m) => [m, FULL])) },
            {
                name: 'HR No Contacts',
                adminPanel: true,
                adminAreas: ['users'],
                permissions: Object.fromEntries(MODULES.map((m) => [m, m === 'contacts' ? VIEW_ONLY : FULL])),
            },
        ]),
    );
    afterEach(() => setSnapshotForTests(null));

    it('moves each module to its own new owner, quietly, with per-module counts, audits and one notice per owner', async () => {
        const series: { id: string; assignTo: string; fromOwners: readonly string[] }[] = [];
        const t = setup({
            ids: ['leads:l1', 'leads:l2', 'contacts:c1', 'activities:a1', 'activity-series:s1'],
            tables: {
                leads: { l1: { id: 'l1', leadCode: 'LD-1', name: 'Alpha', assignedTo: 'asha', status: 'New' }, l2: { id: 'l2', leadCode: 'LD-2', name: 'Beta', assignedTo: 'Asha Rao', status: 'Qualified' } },
                contacts: { c1: { id: 'c1', contactCode: 'CT-1', firstName: 'Kiran', assignedTo: 'asha' } },
                activities: { a1: { id: 'a1', subject: 'Call', assignedTo: 'asha' } },
            },
            series: async (id, assignTo, _user, fromOwners) => {
                series.push({ id, assignTo, fromOwners });
                return { result: 'moved', subject: 'Weekly review', owner: 'asha' };
            },
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.processed, run.succeeded, run.skipped, run.failed], [5, 5, 0, 0]);
        assert.deepEqual(
            t.updates.map((u) => [u.module, u.id, u.patch]),
            [
                ['leads', 'l1', { assignedTo: 'ravi', status: 'New' }],
                ['leads', 'l2', { assignedTo: 'ravi', status: 'Qualified' }],
                ['contacts', 'c1', { assignedTo: 'meena' }],
                ['activities', 'a1', { assignedTo: 'ravi' }],
            ],
        );
        assert.ok(t.updates.every((u) => u.quiet && u.user.username === 'hr'));
        assert.deepEqual(series, [{ id: 's1', assignTo: 'ravi', fromOwners: ['asha', 'Asha Rao'] }]);
        assert.deepEqual(t.invalidated.sort(), ['activities', 'contacts', 'leads']);

        // One MASS_ACTION entry on the run and the same on the leaver's User trail.
        assert.deepEqual(
            t.audits.map((a) => [a.entityType, a.entityId, a.action]),
            [
                ['MassAction', 'run-1', 'MASS_ACTION'],
                ['User', '42', 'MASS_ACTION'],
            ],
        );
        const changes = t.audits[0].changes as Record<string, unknown>;
        assert.equal(changes.entity, 'leaver');
        assert.equal(changes.scope, 'open');
        assert.equal(changes.leaverUserId, 42);
        assert.deepEqual(changes.owners, { leads: 'ravi', contacts: 'meena', activities: 'ravi' });
        assert.deepEqual(changes.modules, {
            leads: { succeeded: 2, skipped: 0, failed: 0 },
            contacts: { succeeded: 1, skipped: 0, failed: 0 },
            activities: { succeeded: 2, skipped: 0, failed: 0 },
        });
        assert.equal((t.audits[1].changes as Record<string, unknown>).runId, 'run-1');

        assert.deepEqual(
            t.notices.map((n) => [n.username, n.count, n.breakdown, n.leaverName]),
            [
                ['ravi', 4, '2 leads, 2 activities', 'Asha Rao'],
                ['meena', 1, '1 contact', 'Asha Rao'],
            ],
        );
    });

    it('runs for a Users-area admin without the Data area, and fails only the module they can no longer edit', async () => {
        const t = setup({
            ids: ['leads:l1', 'contacts:c1'],
            tables: { leads: { l1: { id: 'l1', name: 'Alpha', assignedTo: 'asha' } }, contacts: { c1: { id: 'c1', firstName: 'Kiran', assignedTo: 'asha' } } },
        });
        t.deps.loadActor = async () => ({ ...ADMIN, role: 'HR No Contacts' });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.succeeded, run.skipped, run.failed], [1, 0, 1]);
        assert.deepEqual(await detailsOf(t.store), [{ id: 'c1', label: 'c1', reason: 'You no longer have edit rights on contacts.', kind: 'failed', module: 'contacts' }]);
        assert.deepEqual(t.notices.map((n) => n.username), ['ravi']);
    });

    it('stops when the admin no longer holds the Users area', async () => {
        const t = setup({ ids: ['leads:l1'], tables: { leads: { l1: { id: 'l1', name: 'Alpha', assignedTo: 'asha' } } } });
        t.deps.loadActor = async () => ({ ...ADMIN, role: 'Data Admin' });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'failed');
        assert.match(run.message ?? '', /can no longer manage users/);
        assert.equal(t.updates.length, 0);
        assert.equal(t.notices.length, 0);
    });

    it('skips records someone else took over, records already with the new owner, and series that ended', async () => {
        const t = setup({
            ids: ['leads:l1', 'leads:l2', 'leads:l3', 'activity-series:s1', 'activity-series:s2', 'activity-series:s3'],
            tables: {
                leads: {
                    l1: { id: 'l1', name: 'Taken', assignedTo: 'kumar' },
                    l2: { id: 'l2', name: 'Done', assignedTo: 'Ravi' },
                    l3: { id: 'l3', name: 'Gone', assignedTo: 'asha', isDeleted: true },
                },
            },
            refuse: {},
            series: async (id) => {
                if (id === 's1') return { result: 'gone', subject: '', owner: 'asha' };
                if (id === 's2') return { result: 'changed', subject: 'Standup', owner: 'kumar' };
                throw new HttpError('This Google Meet link needs Ravi’s calendar.', 409, { code: 'VIDEO_PROVIDER_NOT_CONNECTED' });
            },
        });
        await runMassAction('run-1', t.deps);
        assert.equal(t.updates.length, 0);
        assert.deepEqual(
            (await detailsOf(t.store)).map((d) => [d.id, d.kind, d.reason, d.module]),
            [
                ['l1', 'skipped', 'Now assigned to kumar', 'leads'],
                ['l2', 'skipped', 'Already assigned to Ravi Kumar', 'leads'],
                ['l3', 'skipped', 'Already deleted', 'leads'],
                ['s1', 'skipped', 'The series has ended or was deleted.', 'activities'],
                ['s2', 'skipped', 'Now assigned to kumar', 'activities'],
                ['s3', 'failed', 'This Google Meet link needs Ravi’s calendar.', 'activities'],
            ],
        );
        assert.deepEqual(t.invalidated, []);
        assert.equal(t.notices.length, 0);
    });

    it('keeps an organization without an owner (the creator shows as owner) movable', async () => {
        const t = setup({
            ids: ['organizations:o1'],
            params: { ...PARAMS, parts: [{ module: 'organizations', assignTo: 'ravi', assignToName: 'Ravi Kumar' }] },
            tables: { organizations: { o1: { id: 'o1', accountCode: 'AC-1', organizationName: 'Acme', assignedTo: '', createdBy: 'asha' } } },
        });
        await runMassAction('run-1', t.deps);
        assert.deepEqual(t.updates.map((u) => u.patch), [{ assignedTo: 'ravi' }]);
    });

    it('fails a run whose parameters are not a leaver transfer', async () => {
        const t = setup({ ids: ['leads:l1'], tables: { leads: {} }, run: { paramsJson: JSON.stringify({ assignTo: 'ravi' }) } });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal(run.status, 'failed');
        assert.match(run.message ?? '', /incomplete/);
    });

    it('resumes with the per-module counts of the part done before', async () => {
        const ids = ['leads:l1', 'leads:l2', 'contacts:c1'];
        const before: MassDetail[] = [{ id: 'l2', label: 'Beta', reason: 'Already deleted', kind: 'skipped', module: 'leads' }];
        assert.deepEqual(leaverModuleCounts(ids, 2, before), { leads: { succeeded: 1, skipped: 1, failed: 0 } });
        const t = setup({
            ids,
            tables: { contacts: { c1: { id: 'c1', firstName: 'Kiran', assignedTo: 'asha' } } },
            run: { status: 'running', heartbeatAt: new Date(NOW.getTime() - 10 * 60 * 1000), processed: 2, succeeded: 1, skipped: 1, detailsJson: JSON.stringify(before) },
        });
        await runMassAction('run-1', t.deps);
        assert.deepEqual((t.audits[0].changes as Record<string, unknown>).modules, {
            leads: { succeeded: 1, skipped: 1, failed: 0 },
            contacts: { succeeded: 1, skipped: 0, failed: 0 },
        });
        assert.deepEqual(
            t.notices.map((n) => [n.username, n.count]),
            [
                ['ravi', 1],
                ['meena', 1],
            ],
        );
    });
});
