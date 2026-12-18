import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { DuplicateMatchDto } from '../duplicates/duplicate.types.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { bulkActionShown, bulkActionsOf, bulkActionsSchemaFor } from '../form-configs/bulkActions.setting.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { bulkUpdateFields } from './massAction.fields.js';
import { runMassAction, type MassDetail, type MassRecordService, type MassRunnerDeps } from './massAction.runner.js';
import { createMassActionService, type MassServiceDeps } from './massAction.service.js';
import { memoryStore } from './testing/memoryStore.js';

/** A list's Bulk update (Jira CRM-467) and Form Builder › Bulk Actions (CRM-468). */

const FULL = { view: 'all', create: 'all', edit: 'all', delete: 'all', export: 'all', import: 'all', bulk: 'all' };
const SALES = { id: 11, username: 'ravi', role: 'Sales' };
const OTHER = { id: 12, username: 'meena', role: 'Sales' };
const VIEWER = { id: 13, username: 'kiran', role: 'Viewer' };
const NO_BULK = { id: 14, username: 'asha', role: 'NoBulk' };

const field = (over: Partial<FormFieldDefinitionDto> & Pick<FormFieldDefinitionDto, 'fieldKey' | 'fieldType'>) =>
    ({
        label: over.fieldKey,
        isSystem: true,
        isActive: true,
        isVisibleInForm: true,
        isDeleted: false,
        isRequired: false,
        dropdownCategoryId: null,
        dropdownCategoryKey: null,
        validationRules: null,
        tabKey: 'details',
        sectionKey: 'basic',
        sectionLabel: 'Basic Information',
        sortOrder: 0,
        ...over,
    }) as FormFieldDefinitionDto;

const configs = (moduleSettings: FormConfigsPayload['moduleSettings'] = {}) =>
    ({
        fieldsByModule: {
            leads: [
                field({ fieldKey: 'leadCode', fieldType: 'text', label: 'Lead ID', sortOrder: 1 }),
                field({ fieldKey: 'assignedTo', fieldType: 'lookup', label: 'Assigned To', sortOrder: 9 }),
                field({ fieldKey: 'leadType', fieldType: 'select', label: 'Lead Type', isRequired: true, dropdownCategoryId: 'cat-type', sortOrder: 3 }),
                field({ fieldKey: 'status', fieldType: 'select', label: 'Status', sortOrder: 2 }),
                field({ fieldKey: 'industry', fieldType: 'text', label: 'Industry', sortOrder: 4, sectionKey: 'company', sectionLabel: 'Company' }),
                field({ fieldKey: 'budget_note', fieldType: 'text', label: 'Budget Note', isSystem: false, sortOrder: 5, sectionKey: 'company', sectionLabel: 'Company' }),
            ],
            products: [field({ fieldKey: 'manufacturer', fieldType: 'text', label: 'Manufacturer' })],
        },
        categories: [{ id: 'cat-type', key: 'lead_type', options: [{ value: 'Hot', label: 'Hot', isActive: true }, { value: 'Cold', label: 'Cold', isActive: true }] }],
        moduleTabs: { leads: [{ key: 'details', label: 'Details' }] },
        moduleSettings,
    }) as unknown as FormConfigsPayload;

function service(opts: { settings?: FormConfigsPayload['moduleSettings']; rows?: Parameters<typeof memoryStore>[0] } = {}) {
    const store = memoryStore(opts.rows ?? []);
    const dispatched: string[] = [];
    const deps: MassServiceDeps = {
        store,
        configs: async () => configs(opts.settings),
        select: async () => ({ problems: [], total: 0, ids: [] }),
        rows: async () => [],
        assertAssignee: async (username) => {
            if (username === 'boss') throw new HttpError('You can assign records only to your team.', 400, { code: 'ASSIGNEE_NOT_ALLOWED' });
            return username.toLowerCase();
        },
        userNames: async (names) => new Map(names.map((n) => [n.toLowerCase(), n === 'asha' ? 'Asha Rao' : n])),
        dispatch: async (id) => {
            dispatched.push(id);
        },
        audit: async () => undefined,
        origin: () => ({ requestId: 'req-1', source: 'UI', route: '/api/mass-actions/bulk-update' }),
        today: () => '2026-12-14',
        now: () => new Date('2026-12-14T10:00:00.000Z'),
    };
    return { svc: createMassActionService(deps), store, dispatched };
}

async function rejects(promise: Promise<unknown>, status: number, code: string, path?: (string | number)[]) {
    await assert.rejects(promise, (err: unknown) => {
        assert.ok(err instanceof HttpError, String(err));
        assert.equal(err.statusCode, status);
        assert.equal(err.code, code);
        if (path) assert.deepEqual(err.errors?.[0]?.path, path);
        return true;
    });
}

describe('bulk update: dialog fields', () => {
    it('offers the owner and the mass-settable fields in form order, with sections, never record numbers or side-effect fields', () => {
        const fields = bulkUpdateFields('leads', configs(), true, new Set(['industry']));
        assert.deepEqual(
            fields.map((f) => [f.key, f.fieldType, f.sectionLabel, f.hidden]),
            [
                ['leadType', 'select', 'Basic Information', false],
                ['industry', 'text', 'Company', true],
                ['budget_note', 'text', 'Company', false],
                ['assignedTo', 'user', 'Basic Information', false],
            ],
        );
        assert.equal(fields.find((f) => f.key === 'budget_note')?.isCustom, true);
        // No owner for products.
        assert.deepEqual(bulkUpdateFields('products', configs(), false, new Set()).map((f) => f.key), ['manufacturer']);
    });
});

describe('bulk update: start checks', () => {
    beforeEach(() =>
        setSnapshotForTests([
            { name: 'Sales', adminPanel: false, adminAreas: [], permissions: { leads: FULL, products: FULL } },
            { name: 'Viewer', adminPanel: false, adminAreas: [], permissions: { leads: { ...FULL, edit: 'none' } } },
            { name: 'NoBulk', adminPanel: false, adminAreas: [], permissions: { leads: { ...FULL, bulk: 'none' } } },
        ]),
    );
    afterEach(() => setSnapshotForTests(null));

    it('needs Edit on the module', async () => {
        const { svc } = service();
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { leadType: 'Hot' } }, VIEWER), 403, 'FORBIDDEN');
    });

    it('needs Bulk action on the module (CRM-490), for the dialog fields too', async () => {
        const { svc } = service();
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { leadType: 'Hot' } }, NO_BULK), 403, 'FORBIDDEN');
        await rejects(svc.bulkFields({ module: 'leads' }, NO_BULK), 403, 'FORBIDDEN');
    });

    it('is refused when an admin switched Bulk update off for the form', async () => {
        const { svc } = service({ settings: { leads: { bulkActions: { actions: [{ id: 'update', shown: false }], hiddenFields: [] } } } });
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { leadType: 'Hot' } }, SALES), 403, 'FORBIDDEN');
        assert.equal((await svc.bulkFields({ module: 'leads' }, SALES)).enabled, false);
    });

    it('takes only fields the dialog offers, checked like the form', async () => {
        const { svc } = service({ settings: { leads: { bulkActions: { actions: [], hiddenFields: ['industry'] } } } });
        // Side-effect field, record number, hidden by the admin, unknown option, required cleared.
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { status: 'Closed' } }, SALES), 400, 'VALIDATION_ERROR', ['values', 'status']);
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { leadCode: 'X' } }, SALES), 400, 'VALIDATION_ERROR', ['values', 'leadCode']);
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { industry: 'IT' } }, SALES), 400, 'VALIDATION_ERROR', ['values', 'industry']);
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { leadType: 'Warm' } }, SALES), 400, 'VALIDATION_ERROR', ['values', 'leadType']);
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { leadType: null } }, SALES), 400, 'VALIDATION_ERROR', ['values', 'leadType']);
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: { assignedTo: 'boss' } }, SALES), 400, 'ASSIGNEE_NOT_ALLOWED');
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['a'], values: {} }, SALES), 400, 'VALIDATION_ERROR', ['values']);
    });

    it('starts a list run of the selected ids with every change, beside a running admin run', async () => {
        const { svc, store, dispatched } = service({ rows: [{ id: 'admin-run', status: 'running', heartbeatAt: new Date('2026-12-14T09:59:30.000Z') }] });
        const run = await svc.startBulkUpdate({ module: 'leads', ids: ['a', 'b', 'a'], values: { leadType: 'Hot', budget_note: ' tight ', assignedTo: 'Asha' } }, SALES);
        assert.equal(run.source, 'list');
        assert.equal(run.total, 2);
        assert.equal(run.summary, 'Bulk update of 2 leads: Lead Type to Hot, Budget Note to tight, Assigned To to Asha Rao');
        assert.deepEqual(dispatched, [run.id]);
        const row = (await store.get(run.id))!;
        assert.deepEqual(JSON.parse(row.idsJson), ['a', 'b']);
        assert.deepEqual(JSON.parse(row.paramsJson), {
            changes: [
                { fieldKey: 'leadType', fieldType: 'select', isCustom: false, value: 'Hot' },
                { fieldKey: 'budget_note', fieldType: 'text', isCustom: true, value: 'tight' },
            ],
            assignTo: 'asha',
            assignToName: 'Asha Rao',
        });
        // One of the user's own at a time; another user may start theirs.
        await rejects(svc.startBulkUpdate({ module: 'leads', ids: ['c'], values: { leadType: 'Cold' } }, SALES), 409, 'MASS_ACTION_RUNNING');
        const other = await svc.startBulkUpdate({ module: 'leads', ids: ['c'], values: { leadType: 'Cold' } }, OTHER);
        assert.equal(other.status, 'queued');
    });

    it('serves a run, and its duplicate matches, to the requester only', async () => {
        const matches = [{ module: 'leads', id: 'x', name: 'Existing', visible: true }] as unknown as DuplicateMatchDto[];
        const details: MassDetail[] = [{ id: 'a', label: 'LD-1', reason: 'Duplicate', kind: 'failed', matches }];
        const { svc } = service({ rows: [{ id: 'r1', source: 'list', requestedById: SALES.id, requestedBy: 'ravi', status: 'completed', detailsJson: JSON.stringify(details) }] });
        assert.deepEqual((await svc.getOwn({ id: 'r1' }, SALES)).details[0].matches, matches);
        await rejects(svc.getOwn({ id: 'r1' }, OTHER), 404, 'NOT_FOUND');
    });
});

describe('bulk update: the run', () => {
    beforeEach(() => setSnapshotForTests([{ name: 'Sales', adminPanel: false, adminAreas: [], permissions: { leads: FULL } }]));
    afterEach(() => setSnapshotForTests(null));

    it('writes only what each record lacks in one save, as the user without the Data area, and keeps duplicate matches', async () => {
        const records: Record<string, Record<string, unknown>> = {
            a: { id: 'a', leadCode: 'LD-1', name: 'Alpha', status: 'New', leadType: 'Cold', assignedTo: 'meena', customFields: { budget_note: 'x', other: 1 } },
            b: { id: 'b', leadCode: 'LD-2', name: 'Beta', status: 'New', leadType: 'Hot', assignedTo: 'asha', customFields: { budget_note: 'tight' } },
            c: { id: 'c', leadCode: 'LD-3', name: 'Gamma', status: 'New', leadType: 'Cold', assignedTo: 'meena' },
        };
        const matches = [{ module: 'leads', id: 'z', name: 'Zeta', visible: true }] as unknown as DuplicateMatchDto[];
        const patches: Record<string, Record<string, unknown>> = {};
        const svc: MassRecordService = {
            getById: async (id) => ({ ...records[id] }),
            update: async (id, patch) => {
                if (id === 'c') throw new HttpError('Possible duplicate.', 409, { code: 'DUPLICATE_RECORD', duplicates: { ackToken: null, expiresAt: null, matches, moreCount: 0 } });
                patches[id] = patch;
                return { ...records[id], ...patch };
            },
            bulkRemove: async () => ({ deleted: 0, ids: [], notFound: [], skipped: [] }),
        };
        const store = memoryStore([
            {
                id: 'run-1',
                module: 'leads',
                action: 'update',
                source: 'list',
                requestedById: SALES.id,
                requestedBy: 'ravi',
                idsJson: JSON.stringify(['a', 'b', 'c']),
                total: 3,
                paramsJson: JSON.stringify({
                    changes: [
                        { fieldKey: 'leadType', fieldType: 'select', isCustom: false, value: 'Hot' },
                        { fieldKey: 'budget_note', fieldType: 'text', isCustom: true, value: 'tight' },
                    ],
                    assignTo: 'asha',
                    assignToName: 'Asha Rao',
                }),
            },
        ]);
        const deps: MassRunnerDeps = {
            store,
            services: () => svc,
            loadActor: async () => ({ ...SALES, isActive: true }),
            loadRoles: async () => true,
            audit: async () => undefined,
            invalidate: async () => undefined,
            now: () => new Date(),
        };
        await runMassAction('run-1', deps);
        const run = (await store.get('run-1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.succeeded, run.skipped, run.failed], [1, 1, 1]);
        // The lead keeps its own status; the other custom fields are sent back.
        assert.deepEqual(patches.a, { assignedTo: 'asha', leadType: 'Hot', customFields: { budget_note: 'tight', other: 1 }, status: 'New' });
        const details = JSON.parse(run.detailsJson) as MassDetail[];
        assert.deepEqual(details.map((d) => [d.id, d.kind, d.reason]), [
            ['b', 'skipped', 'Already set'],
            ['c', 'failed', 'Possible duplicate.'],
        ]);
        assert.deepEqual(details[1].matches, matches);
    });
});

describe('Form Builder › Bulk Actions setting', () => {
    it('offers each form its own actions, shown until an admin hides one', () => {
        assert.deepEqual(bulkActionsOf('organizations'), ['update', 'markActive', 'markInactive', 'runWorkflow', 'delete']);
        assert.deepEqual(bulkActionsOf('development-projects'), ['runWorkflow', 'delete']);
        assert.equal(bulkActionShown({}, 'leads', 'update'), true);
        assert.equal(bulkActionShown({}, 'leads', 'markActive'), false);
        assert.equal(bulkActionShown({ leads: { bulkActions: { actions: [{ id: 'delete', shown: false }] } } }, 'leads', 'delete'), false);
    });

    it('refuses actions a form lacks and repeats', () => {
        const schema = bulkActionsSchemaFor('leads');
        assert.equal(schema.safeParse({ actions: [{ id: 'markActive', shown: true }], hiddenFields: [] }).success, false);
        assert.equal(schema.safeParse({ actions: [{ id: 'delete', shown: true }, { id: 'delete', shown: false }], hiddenFields: [] }).success, false);
        assert.deepEqual(schema.parse({ actions: [{ id: 'delete', shown: true }, { id: 'update', shown: false }], hiddenFields: ['a', 'a'] }), {
            actions: [{ id: 'delete', shown: true }, { id: 'update', shown: false }],
            hiddenFields: ['a'],
        });
    });
});

describe('undo this bulk update (CRM-469)', () => {
    beforeEach(() =>
        setSnapshotForTests([
            { name: 'Sales', adminPanel: false, adminAreas: [], permissions: { leads: FULL } },
            { name: 'Viewer', adminPanel: false, adminAreas: [], permissions: { leads: { ...FULL, edit: 'none' } } },
            { name: 'NoBulk', adminPanel: false, adminAreas: [], permissions: { leads: { ...FULL, bulk: 'none' } } },
        ]),
    );
    afterEach(() => setSnapshotForTests(null));

    const ended = { id: 'r1', module: 'leads', action: 'update', source: 'list', requestedById: SALES.id, requestedBy: 'ravi', status: 'completed', succeeded: 2, summary: 'Bulk update of 2 leads: Lead Type to Hot' };

    function undoService(rows: Parameters<typeof memoryStore>[0], entries = ['101', '102']) {
        const t = service({ rows });
        const deps = t as unknown as { svc: ReturnType<typeof createMassActionService> };
        // Rebuild with runEntries (service() leaves it out).
        const store = t.store;
        const dispatched: string[] = [];
        const svc = createMassActionService({
            store,
            configs: async () => configs(),
            select: async () => ({ problems: [], total: 0, ids: [] }),
            rows: async () => [],
            assertAssignee: async (u) => u,
            userNames: async (names) => new Map(names.map((n) => [n.toLowerCase(), n])),
            runEntries: async () => entries,
            dispatch: async (id) => {
                dispatched.push(id);
            },
            audit: async () => undefined,
            origin: () => undefined,
            today: () => '2026-12-14',
            now: () => new Date('2026-12-14T10:00:00.000Z'),
        });
        void deps;
        return { svc, store, dispatched };
    }

    it('starts an undo run over the entries the run wrote, once, for its requester', async () => {
        const { svc, store, dispatched } = undoService([ended]);
        const before = await svc.getOwn({ id: 'r1' }, SALES);
        assert.equal(before.canUndo, true);
        await rejects(svc.startUndo({ id: 'r1' }, OTHER), 404, 'NOT_FOUND');
        const undo = await svc.startUndo({ id: 'r1' }, SALES);
        assert.equal(undo.action, 'undo');
        assert.equal(undo.undoOfId, 'r1');
        assert.equal(undo.source, 'list');
        assert.equal(undo.summary, 'Undo: Bulk update of 2 leads: Lead Type to Hot');
        assert.deepEqual(JSON.parse((await store.get(undo.id))!.idsJson), ['101', '102']);
        assert.deepEqual(dispatched, [undo.id]);
        const after = await svc.getOwn({ id: 'r1' }, SALES);
        assert.equal(after.canUndo, false);
        assert.deepEqual(after.undoneBy, { id: undo.id, status: 'queued' });
        // Not twice, and an undo is never undone itself.
        await store.put({ ...(await store.get(undo.id))!, status: 'completed', succeeded: 2 });
        await rejects(svc.startUndo({ id: 'r1' }, SALES), 409, 'MASS_ACTION_UNDONE');
        await rejects(svc.startUndo({ id: undo.id }, SALES), 400, 'MASS_ACTION_NOT_UNDOABLE');
    });

    it('refuses a run still going, one that changed nothing, and a user without Edit', async () => {
        const { svc } = undoService([
            { ...ended, id: 'going', status: 'running', heartbeatAt: new Date('2026-12-14T09:59:50.000Z') },
            { ...ended, id: 'none', succeeded: 0 },
            { ...ended, id: 'viewer', requestedById: VIEWER.id, requestedBy: 'kiran' },
        ]);
        await rejects(svc.startUndo({ id: 'going' }, SALES), 400, 'MASS_ACTION_NOT_UNDOABLE');
        await rejects(svc.startUndo({ id: 'none' }, SALES), 400, 'MASS_ACTION_NOT_UNDOABLE');
        await rejects(svc.startUndo({ id: 'viewer' }, VIEWER), 403, 'FORBIDDEN');
    });

    it("refuses undoing one's own list run without Bulk action (CRM-490); Admin › Data › Mass Update keeps its access", async () => {
        const { svc } = undoService([{ ...ended, id: 'mine', requestedById: NO_BULK.id, requestedBy: 'asha' }]);
        await rejects(svc.startUndo({ id: 'mine' }, NO_BULK), 403, 'FORBIDDEN');
        assert.equal((await svc.startUndo({ id: 'mine' }, NO_BULK, { admin: true })).action, 'undo');
    });

    it('a failed undo can be tried again', async () => {
        const { svc } = undoService([ended, { id: 'u0', module: 'leads', action: 'undo', undoOfId: 'r1', status: 'failed', source: 'list', requestedById: SALES.id }]);
        assert.equal((await svc.getOwn({ id: 'r1' }, SALES)).canUndo, true);
        assert.equal((await svc.startUndo({ id: 'r1' }, SALES)).status, 'queued');
    });

    it('the runner puts back each entry through undoEntry, as the user', async () => {
        const store = memoryStore([
            { id: 'u1', module: 'leads', action: 'undo', source: 'list', requestedById: SALES.id, requestedBy: 'ravi', undoOfId: 'r1', idsJson: JSON.stringify(['101', '102']), total: 2, paramsJson: JSON.stringify({ undoAction: 'update' }) },
        ]);
        const seen: [string, string][] = [];
        await runMassAction('u1', {
            store,
            services: () => {
                throw new Error('not used');
            },
            loadActor: async () => ({ ...SALES, isActive: true }),
            loadRoles: async () => true,
            audit: async () => undefined,
            invalidate: async () => undefined,
            undoEntry: async (_module, entryId, user) => {
                seen.push([entryId, user.username]);
                return entryId === '101' ? { kind: 'succeeded', label: 'LD-1' } : { kind: 'skipped', label: 'LD-2', reason: 'Changed again since the bulk update, so left as it is: Lead Type.' };
            },
            now: () => new Date(),
        });
        const run = (await store.get('u1'))!;
        assert.equal(run.status, 'completed');
        assert.deepEqual([run.succeeded, run.skipped], [1, 1]);
        assert.deepEqual(seen, [
            ['101', 'ravi'],
            ['102', 'ravi'],
        ]);
    });
});

// Keep the AuthUser shape honest for the fake users above.
const _users: AuthUser[] = [SALES, OTHER, VIEWER];
void _users;
