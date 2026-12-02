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
    ownerNames: ['asha', 'Asha Rao'],
    selectedAt: '2026-12-02T09:00:00.000Z',
};

function setup(opts: {
    ids: string[];
    tables: Partial<Record<MassModuleKey, Record<string, Record<string, unknown>>>>;
    refuse?: Record<string, Error>;
    series?: SeriesTransfer;
    leftovers?: Record<string, string[]>;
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
    const leftoverCalls: { seriesId: string; owners: readonly string[]; since: Date }[] = [];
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
        seriesLeftovers: async (seriesId, owners, since) => {
            leftoverCalls.push({ seriesId, owners, since });
            return opts.leftovers?.[seriesId] ?? [];
        },
        notifyOwners: async (list) => {
            notices.push(...list);
        },
        now: () => new Date((clock += 1000)),
        chunkRecords: 2,
    };
    return { store, deps, updates, audits, invalidated, notices, leftoverCalls, tables: opts.tables };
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
        const series: { id: string; assignTo: string; fromOwners: readonly string[]; since?: Date }[] = [];
        const t = setup({
            ids: ['leads:l1', 'leads:l2', 'contacts:c1', 'activities:a1', 'activity-series:s1'],
            tables: {
                leads: { l1: { id: 'l1', leadCode: 'LD-1', name: 'Alpha', assignedTo: 'asha', status: 'New' }, l2: { id: 'l2', leadCode: 'LD-2', name: 'Beta', assignedTo: 'Asha Rao', status: 'Qualified' } },
                contacts: { c1: { id: 'c1', contactCode: 'CT-1', firstName: 'Kiran', assignedTo: 'asha' } },
                activities: { a1: { id: 'a1', subject: 'Call', assignedTo: 'asha' } },
            },
            series: async (id, assignTo, _user, fromOwners, since) => {
                series.push({ id, assignTo, fromOwners, since });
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
        // The series moves its occurrences from the moment the records were picked.
        assert.deepEqual(series, [{ id: 's1', assignTo: 'ravi', fromOwners: ['asha', 'Asha Rao'], since: new Date(PARAMS.selectedAt!) }]);
        // A moved series leaves nothing to move one by one.
        assert.deepEqual(t.leftoverCalls, []);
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
                ['s1', 'skipped', 'The series was deleted.', 'activities'],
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

    it('moves the occurrences a series item could not take one by one, so none stays with the leaver', async () => {
        const calls: (Date | undefined)[] = [];
        const t = setup({
            ids: ['activity-series:s1', 'activity-series:s2', 'activity-series:s3', 'activity-series:s4'],
            tables: {
                activities: {
                    o1: { id: 'o1', subject: 'Weekly review', assignedTo: 'asha' },
                    o2: { id: 'o2', subject: 'Weekly review', assignedTo: 'Asha Rao' },
                    o3: { id: 'o3', subject: 'Standup', assignedTo: 'asha' },
                    o4: { id: 'o4', subject: 'Demo', assignedTo: 'asha' },
                    o5: { id: 'o5', subject: 'Demo', assignedTo: 'asha' },
                },
            },
            refuse: { 'activities:o5': new HttpError('You can’t edit this activity.', 403) },
            leftovers: { s1: ['o1', 'o2'], s2: ['o3'], s3: ['o4', 'o5'] },
            series: async (id, _assignTo, _user, _from, since) => {
                calls.push(since);
                if (id === 's1') return { result: 'gone', subject: '', owner: '' };
                if (id === 's2') return { result: 'changed', subject: 'Standup', owner: 'kumar' };
                if (id === 's3') throw new HttpError('Only the owner or the creator of this repeating activity can change its other events.', 403);
                return { result: 'same', subject: 'Plan', owner: 'ravi' };
            },
        });
        await runMassAction('run-1', t.deps);
        assert.deepEqual(
            t.updates.map((u) => [u.id, u.patch]),
            [
                ['o1', { assignedTo: 'ravi' }],
                ['o2', { assignedTo: 'ravi' }],
                ['o3', { assignedTo: 'ravi' }],
                ['o4', { assignedTo: 'ravi' }],
                ['o5', { assignedTo: 'ravi' }],
            ],
        );
        // Each looked for the leaver's occurrences from the selection time.
        assert.deepEqual(
            t.leftoverCalls.map((c) => [c.seriesId, c.owners, c.since.toISOString()]),
            ['s1', 's2', 's3', 's4'].map((id) => [id, ['asha', 'Asha Rao'], PARAMS.selectedAt]),
        );
        assert.ok(calls.every((since) => since?.toISOString() === PARAMS.selectedAt));
        assert.deepEqual(
            (await detailsOf(t.store)).map((d) => [d.id, d.kind, d.reason]),
            [
                ['s1', 'skipped', 'The series was deleted. 2 future events still with Asha Rao moved one by one.'],
                ['s2', 'skipped', 'Now assigned to kumar. 1 future event still with Asha Rao moved one by one.'],
                [
                    's3',
                    'failed',
                    'Only the owner or the creator of this repeating activity can change its other events. 1 future event still with Asha Rao moved one by one. 1 could not be moved: You can’t edit this activity.',
                ],
                ['s4', 'skipped', 'Already assigned to Ravi Kumar'],
            ],
        );
        // The 4 occurrences that changed owner count for the activities part (apart from the items), so the run drops
        // the caches, tells Ravi and audits them, although no item succeeded.
        const run = (await t.store.get('run-1'))!;
        assert.deepEqual([run.succeeded, run.skipped, run.failed], [0, 3, 1]);
        const counted = { activities: { succeeded: 0, skipped: 3, failed: 1, moved: 4 } };
        assert.deepEqual(JSON.parse(run.moduleCountsJson!), counted);
        assert.deepEqual((t.audits[0].changes as Record<string, unknown>).modules, counted);
        assert.deepEqual(t.invalidated.sort(), ['activities', 'contacts', 'leads']);
        assert.deepEqual(
            t.notices.map((n) => [n.username, n.count, n.breakdown]),
            [['ravi', 4, '4 activities']],
        );
    });

    it('counts the occurrences moved one by one next to the items of the same owner, in one notice', async () => {
        const t = setup({
            ids: ['leads:l1', 'activity-series:s1'],
            tables: { leads: { l1: { id: 'l1', name: 'Alpha', assignedTo: 'asha' } }, activities: { o1: { id: 'o1', subject: 'Demo', assignedTo: 'asha' }, o2: { id: 'o2', subject: 'Demo', assignedTo: 'asha' } } },
            leftovers: { s1: ['o1', 'o2'] },
            series: async () => {
                throw new HttpError('Only the owner or the creator of this repeating activity can change its other events.', 403);
            },
        });
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        // Every leftover moved: the item keeps its own failure, with what moved in its reason.
        assert.deepEqual([run.processed, run.succeeded, run.failed], [2, 1, 1]);
        assert.deepEqual(JSON.parse(run.moduleCountsJson!).activities, { succeeded: 0, skipped: 0, failed: 1, moved: 2 });
        assert.deepEqual(
            t.notices.map((n) => [n.username, n.count, n.breakdown]),
            [['ravi', 3, '1 lead, 2 activities']],
        );
    });

    it('moves only records held by the names the selection matched (a colleague’s username is not the leaver’s full name)', async () => {
        const t = setup({
            ids: ['leads:l1', 'leads:l2'],
            params: { ...PARAMS, leaver: 'ravi.k', leaverName: 'Ravi', ownerNames: ['ravi.k'], parts: [{ module: 'leads', assignTo: 'meena', assignToName: 'Meena Iyer' }] },
            tables: { leads: { l1: { id: 'l1', name: 'Mine', assignedTo: 'ravi.k' }, l2: { id: 'l2', name: 'Colleague’s', assignedTo: 'ravi' } } },
        });
        await runMassAction('run-1', t.deps);
        assert.deepEqual(t.updates.map((u) => u.id), ['l1']);
        assert.deepEqual((await detailsOf(t.store)).map((d) => [d.id, d.reason]), [['l2', 'Now assigned to ravi']]);
    });

    it('keeps the per-module counts exact past the kept details and across a resume', async () => {
        const leads = Array.from({ length: 510 }, (_, i) => `l${i + 1}`);
        const ids = [...leads.map((id) => `leads:${id}`), 'contacts:c1'];
        const refuse = Object.fromEntries(leads.map((id) => [`leads:${id}`, new HttpError('You can’t edit this lead.', 403)]));
        const table = () => Object.fromEntries(leads.map((id) => [id, { id, name: id, assignedTo: 'asha' }]));
        const t = setup({ ids, refuse, tables: { leads: table(), contacts: { c1: { id: 'c1', firstName: 'Kiran', assignedTo: 'asha' } } } });
        t.deps.chunkRecords = 100;
        await runMassAction('run-1', t.deps);
        const run = (await t.store.get('run-1'))!;
        assert.equal((await detailsOf(t.store)).length, 500);
        const exact = { leads: { succeeded: 0, skipped: 0, failed: 510 }, contacts: { succeeded: 1, skipped: 0, failed: 0 } };
        assert.deepEqual(JSON.parse(run.moduleCountsJson!), exact);
        assert.deepEqual((t.audits[0].changes as Record<string, unknown>).modules, exact);
        assert.deepEqual(t.notices.map((n) => [n.username, n.count]), [['meena', 1]]);

        // Interrupted after the leads: the resumed run carries on from the stored counts, not from the capped details.
        const details = (await detailsOf(t.store)).slice(0, 500);
        const resumed = setup({
            ids,
            tables: { contacts: { c1: { id: 'c1', firstName: 'Kiran', assignedTo: 'asha' } } },
            run: {
                status: 'running',
                heartbeatAt: new Date(NOW.getTime() - 10 * 60 * 1000),
                processed: 510,
                failed: 510,
                detailsJson: JSON.stringify(details),
                moduleCountsJson: JSON.stringify({ leads: { succeeded: 0, skipped: 0, failed: 510 } }),
            },
        });
        await runMassAction('run-1', resumed.deps);
        assert.deepEqual((resumed.audits[0].changes as Record<string, unknown>).modules, exact);
        assert.deepEqual(resumed.notices.map((n) => [n.username, n.count]), [['meena', 1]]);

        // A row without stored counts: the skips and failures past the kept details are never counted as moved.
        assert.deepEqual(leaverModuleCounts(ids, 510, details, { skipped: 0, failed: 510 }), { leads: { succeeded: 0, skipped: 0, failed: 510 } });
    });
});
