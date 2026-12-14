import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Prisma } from '../../generated/prisma/client.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import type { AuditEntry } from '../../services/audit.service.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { criteriaProblems, optionsField, textField, type SqlFilterField } from '../shared/listQuery/criteriaSql.js';
import { runMassAction, type LeaverParams, type MassRunnerDeps, type OwnerNotice } from './massAction.runner.js';
import { createMassActionService, type MassServiceDeps } from './massAction.service.js';
import { MAX_MASS_RECORDS } from './massAction.validator.js';
import { memoryStore } from './testing/memoryStore.js';

const ADMIN = { id: 7, username: 'asha', role: 'Data Admin' };
const FULL = { view: 'all', create: 'all', edit: 'all', delete: 'all', export: 'all', import: 'all', bulk: 'all' };
const ctx = { today: '2026-12-02', timeZone: 'Asia/Kolkata' };
const FILTER_FIELDS = new Map<string, SqlFilterField>([
    ['status', optionsField('status', { scalar: Prisma.raw('[l].[status]') })],
    ['name', textField('name', { scalar: Prisma.raw('[l].[name]') })],
]);

const field = (over: Partial<FormFieldDefinitionDto> & Pick<FormFieldDefinitionDto, 'fieldKey' | 'fieldType'>) =>
    ({ label: over.fieldKey, isSystem: true, isActive: true, isVisibleInForm: true, isDeleted: false, isRequired: false, dropdownCategoryId: null, dropdownCategoryKey: null, validationRules: null, ...over }) as FormFieldDefinitionDto;

const CONFIGS = {
    fieldsByModule: {
        leads: [
            field({ fieldKey: 'assignedTo', fieldType: 'lookup', label: 'Assigned To' }),
            field({ fieldKey: 'leadType', fieldType: 'select', label: 'Lead Type', isRequired: true, dropdownCategoryId: 'cat-type' }),
            field({ fieldKey: 'designation', fieldType: 'select', label: 'Designation', dropdownCategoryId: 'cat-desig' }),
        ],
        products: [field({ fieldKey: 'manufacturer', fieldType: 'select', label: 'Manufacturer' })],
    },
    categories: [
        { id: 'cat-type', key: 'lead_type', options: [{ value: 'Hot', label: 'Hot', isActive: true }, { value: 'Cold', label: 'Cold', isActive: true }] },
        { id: 'cat-desig', key: 'lead_designation', options: [{ value: 'CEO', label: 'Chief Executive', isActive: true }] },
    ],
    moduleTabs: {},
    moduleSettings: {},
} as unknown as FormConfigsPayload;

function setup(opts: { matches?: number; active?: boolean; idsFound?: number } = {}) {
    const store = memoryStore(opts.active ? [{ id: 'busy', status: 'running', heartbeatAt: new Date('2026-12-02T09:59:30.000Z') }] : []);
    const dispatched: { id: string; resume?: boolean }[] = [];
    const audits: AuditEntry[] = [];
    const notices: OwnerNotice[] = [];
    const invalidated: string[] = [];
    const matches = opts.matches ?? 3;
    const deps: MassServiceDeps = {
        store,
        configs: async () => CONFIGS,
        select: async (_module, criteria, _user, take) => {
            const problems = criteriaProblems(criteria, FILTER_FIELDS, ctx);
            // `idsFound`: the id query saw a record more or fewer than the COUNT beside it.
            const ids = Array.from({ length: Math.min(opts.idsFound ?? matches, take) }, (_, i) => `id-${i + 1}`);
            return problems.length ? { problems, total: 0, ids: [] } : { problems, total: matches, ids };
        },
        rows: async (_module, ids) => ids.map((id, i) => ({ id, leadCode: `LD-${i + 1}`, name: `Lead ${i + 1}`, assignedTo: 'meena' })),
        assertAssignee: async (username) => {
            if (username === 'gone') throw HttpError.badRequest('"gone" is not an active user.', [{ message: 'Select an active user.', path: ['assignTo'] }]);
            if (username === 'boss') throw new HttpError('You can assign records only to your team.', 400, { code: 'ASSIGNEE_NOT_ALLOWED' });
            return username.toLowerCase();
        },
        userNames: async (usernames) => new Map(usernames.map((u) => [u.toLowerCase(), u === 'ravi' ? 'Ravi Kumar' : u === 'meena' ? 'Meena Iyer' : u])),
        dispatch: async (id, resume) => {
            dispatched.push({ id, resume });
        },
        audit: async (entry) => {
            audits.push(entry);
        },
        notifyOwners: async (list) => {
            notices.push(...list);
        },
        invalidate: async (module) => {
            invalidated.push(module);
        },
        origin: () => ({ requestId: 'req-1', source: 'UI', route: '/api/admin/mass-actions/' }),
        today: () => '2026-12-02',
        now: () => new Date('2026-12-02T10:00:00.000Z'),
    };
    return { service: createMassActionService(deps), store, dispatched, audits, notices, invalidated };
}

const byStatus = { conditions: { status: { op: 'in', values: ['New'] } } };

/** Asserts a rejected promise is an HttpError with this status and code. */
async function rejects(promise: Promise<unknown>, status: number, code: string, path?: string[]) {
    await assert.rejects(promise, (err: unknown) => {
        assert.ok(err instanceof HttpError, String(err));
        assert.equal(err.statusCode, status);
        assert.equal(err.code, code);
        if (path) assert.deepEqual(err.errors?.[0]?.path, path);
        return true;
    });
}

describe('mass update: start checks', () => {
    beforeEach(() =>
        setSnapshotForTests([
            { name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: { leads: FULL, products: FULL } },
            { name: 'Lead Editor', adminPanel: true, adminAreas: ['data'], permissions: { leads: { ...FULL, delete: 'none' } } },
        ]),
    );
    afterEach(() => setSnapshotForTests(null));

    it('needs the module permission for the action', async () => {
        const { service } = setup();
        const editor = { ...ADMIN, role: 'Lead Editor' };
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'delete', confirmCount: 3 }, editor), 403, 'FORBIDDEN');
        await rejects(service.start({ module: 'contacts', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, editor), 403, 'FORBIDDEN');
    });

    it('refuses a new owner for products, and an inactive or not-allowed assignee', async () => {
        const { service } = setup();
        await rejects(service.start({ module: 'products', criteria: { conditions: {} }, action: 'transfer', assignTo: 'ravi' }, ADMIN), 400, 'BAD_REQUEST');
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'transfer' }, ADMIN), 400, 'VALIDATION_ERROR', ['assignTo']);
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'gone' }, ADMIN), 400, 'BAD_REQUEST', ['assignTo']);
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'boss' }, ADMIN), 400, 'ASSIGNEE_NOT_ALLOWED');
    });

    it('refuses unknown or incomplete conditions instead of widening the selection', async () => {
        const { service } = setup();
        await rejects(
            service.start({ module: 'leads', criteria: { conditions: { deletedField: { op: 'in', values: ['x'] } } }, action: 'transfer', assignTo: 'ravi' }, ADMIN),
            400,
            'VALIDATION_ERROR',
            ['criteria', 'conditions', 'deletedField'],
        );
        await rejects(
            service.start({ module: 'leads', criteria: { conditions: { status: { op: 'in', values: [] } } }, action: 'transfer', assignTo: 'ravi' }, ADMIN),
            400,
            'VALIDATION_ERROR',
            ['criteria', 'conditions', 'status'],
        );
        await rejects(service.preview({ module: 'leads', criteria: { conditions: { name: { op: 'contains', value: '  ' } } } }, ADMIN), 400, 'VALIDATION_ERROR');
        // A delete needs at least one condition; a transfer may run on every record the admin sees.
        await rejects(service.start({ module: 'leads', criteria: { conditions: {} }, action: 'delete', confirmCount: 3 }, ADMIN), 400, 'VALIDATION_ERROR', ['criteria']);
        const ok = await service.start({ module: 'leads', criteria: { conditions: {} }, action: 'transfer', assignTo: 'ravi' }, ADMIN);
        assert.equal(ok.status, 'queued');
    });

    it('refuses nothing to change, too many records, and a delete whose typed count is stale', async () => {
        await rejects(setup({ matches: 0 }).service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN), 400, 'MASS_ACTION_NOTHING');
        await assert.rejects(
            setup({ matches: MAX_MASS_RECORDS + 1 }).service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN),
            (err: unknown) => err instanceof HttpError && err.code === 'MASS_ACTION_TOO_MANY' && /10,001 records match\. A run can change at most 10,000/.test(err.message),
        );
        await rejects(setup().service.start({ module: 'leads', criteria: byStatus, action: 'delete', confirmCount: 2 }, ADMIN), 400, 'MASS_ACTION_CONFIRM', ['confirmCount']);
        await rejects(setup().service.start({ module: 'leads', criteria: byStatus, action: 'delete' }, ADMIN), 400, 'MASS_ACTION_CONFIRM');
    });

    it('takes the total from the frozen ids, and confirms a delete against them', async () => {
        // A record saved between the COUNT and the id query: 3 counted, 4 ids frozen.
        await rejects(setup({ idsFound: 4 }).service.start({ module: 'leads', criteria: byStatus, action: 'delete', confirmCount: 3 }, ADMIN), 400, 'MASS_ACTION_CONFIRM');
        const { service, store } = setup({ idsFound: 4 });
        const run = await service.start({ module: 'leads', criteria: byStatus, action: 'delete', confirmCount: 4 }, ADMIN);
        assert.deepEqual([run.total, run.summary], [4, 'Delete 4 leads']);
        assert.equal(JSON.parse((await store.get(run.id))!.idsJson).length, 4);
        // The other way round: 3 counted, 2 ids left.
        const fewer = await setup({ idsFound: 2 }).service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN);
        assert.equal(fewer.total, 2);
        await rejects(setup({ matches: 1, idsFound: 0 }).service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN), 400, 'MASS_ACTION_NOTHING');
    });

    it('checks the field and its value once at the start', async () => {
        const { service } = setup();
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'update', fieldKey: 'assignedTo', value: 'x' }, ADMIN), 400, 'VALIDATION_ERROR', ['fieldKey']);
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'update', fieldKey: 'leadType', value: null }, ADMIN), 400, 'VALIDATION_ERROR', ['value']);
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'update', fieldKey: 'leadType', value: 'Warm' }, ADMIN), 400, 'VALIDATION_ERROR', ['value']);
    });

    it('allows one active run at a time and resumes a stale one first', async () => {
        const { service, dispatched, store } = setup({ active: true });
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN), 409, 'MASS_ACTION_RUNNING');
        assert.deepEqual(dispatched, []);
        store.put({ ...(await store.get('busy'))!, heartbeatAt: new Date('2026-12-02T09:00:00.000Z') });
        await rejects(service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN), 409, 'MASS_ACTION_RUNNING');
        assert.deepEqual(dispatched, [{ id: 'busy', resume: true }]);
    });

    it('freezes the matching ids, describes the run and hands it to the queue', async () => {
        const { service, store, dispatched } = setup();
        const run = await service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'Ravi' }, ADMIN);
        assert.equal(run.summary, 'Change Assigned To to Ravi Kumar on 3 leads');
        assert.deepEqual([run.status, run.total, run.processed, run.requestedBy], ['queued', 3, 0, 'asha']);
        assert.deepEqual(run.criteria, byStatus);
        const row = (await store.get(run.id))!;
        assert.deepEqual(JSON.parse(row.idsJson), ['id-1', 'id-2', 'id-3']);
        assert.deepEqual(JSON.parse(row.paramsJson), { assignTo: 'ravi', assignToName: 'Ravi Kumar' });
        assert.equal(JSON.parse(row.originJson!).requestId, 'req-1');
        assert.deepEqual(dispatched, [{ id: run.id, resume: undefined }]);

        const set = setup();
        const update = await set.service.start({ module: 'leads', criteria: byStatus, action: 'update', fieldKey: 'designation', value: 'CEO' }, ADMIN);
        assert.equal(update.summary, 'Set Designation to Chief Executive on 3 leads');
        const clear = setup();
        assert.equal((await clear.service.start({ module: 'leads', criteria: byStatus, action: 'update', fieldKey: 'designation', value: null }, ADMIN)).summary, 'Clear Designation on 3 leads');
        const del = setup();
        assert.equal((await del.service.start({ module: 'leads', criteria: byStatus, action: 'delete', confirmCount: 3 }, ADMIN)).summary, 'Delete 3 leads');
    });
});

describe('mass update: preview, history and cancel', () => {
    beforeEach(() => setSnapshotForTests([{ name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: { leads: FULL } }]));
    afterEach(() => setSnapshotForTests(null));

    it('previews the count and the first records with their owner’s name', async () => {
        const preview = await setup({ matches: 25 }).service.preview({ module: 'leads', criteria: byStatus }, ADMIN);
        assert.equal(preview.total, 25);
        assert.equal(preview.max, MAX_MASS_RECORDS);
        assert.equal(preview.sample.length, 10);
        assert.deepEqual(preview.sample[0], { id: 'id-1', label: 'Lead 1', code: 'LD-1', owner: 'Meena Iyer' });
    });

    it('lists runs without details and serves one with them', async () => {
        const { service, store } = setup();
        store.put({ id: 'old', status: 'completed', createdAt: new Date('2026-12-01'), detailsJson: '[{"id":"x","label":"X","reason":"No","kind":"failed"}]', requestedBy: 'ravi' });
        const { data } = await service.list({ limit: 99 });
        assert.equal(data.length, 1);
        assert.deepEqual(data[0].details, []);
        assert.equal(data[0].requestedByName, 'Ravi Kumar');
        assert.deepEqual((await service.get({ id: 'old' })).details, [{ id: 'x', label: 'X', reason: 'No', kind: 'failed' }]);
        await rejects(service.get({ id: 'nope' }), 404, 'NOT_FOUND');
    });

    it('cancels a queued run at once, asks a running one to stop, and refuses a finished one', async () => {
        const { service, store } = setup();
        store.put({ id: 'q', status: 'queued' });
        assert.equal((await service.cancel({ id: 'q' }, ADMIN)).status, 'cancelled');
        store.put({ id: 'r', status: 'running', heartbeatAt: new Date('2026-12-02T09:59:50.000Z') });
        const running = await service.cancel({ id: 'r' }, ADMIN);
        assert.deepEqual([running.status, running.cancelRequested, running.message], ['running', true, 'Cancelled by asha.']);
        store.put({ id: 'done', status: 'completed' });
        await rejects(service.cancel({ id: 'done' }, ADMIN), 409, 'MASS_ACTION_FINISHED');
    });

    it('ends a running run nobody processes (stale heartbeat) at once, with its summary entry and its caches dropped', async () => {
        const { service, store, audits, invalidated } = setup();
        store.put({ id: 'orphan', status: 'running', module: 'leads', action: 'transfer', total: 10, processed: 4, succeeded: 3, skipped: 1, heartbeatAt: new Date('2026-12-02T09:50:00.000Z') });
        const run = await service.cancel({ id: 'orphan' }, ADMIN);
        assert.deepEqual([run.status, run.message, run.processed], ['cancelled', 'Cancelled by asha.', 4]);
        assert.ok(run.finishedAt);
        assert.equal(audits.length, 1);
        assert.deepEqual(audits[0].changes, { entity: 'leads', action: 'transfer', summary: '', outcome: 'cancelled', total: 10, processed: 4, succeeded: 3, skipped: 1, failed: 0, message: 'Cancelled by asha.' });
        // It changed 3 leads: the lead lists refresh, as when its runner ends it.
        assert.deepEqual(invalidated, ['leads']);
        // A new run can start now.
        assert.equal((await service.start({ module: 'leads', criteria: byStatus, action: 'transfer', assignTo: 'ravi' }, ADMIN)).status, 'queued');
    });

    const LEAVER_PARAMS: LeaverParams = {
        kind: 'leaver',
        leaverUserId: 42,
        leaver: 'asha.r',
        leaverName: 'Asha Rao',
        scope: 'open',
        parts: [
            { module: 'leads', assignTo: 'ravi', assignToName: 'Ravi Kumar' },
            { module: 'contacts', assignTo: 'meena', assignToName: 'Meena Iyer' },
        ],
        ownerNames: ['asha.r', 'Asha Rao'],
    };
    const leaverRun = (over: Record<string, unknown>) => ({
        module: 'leaver',
        action: 'transfer',
        summary: "Move Asha Rao's open records (2 modules)",
        paramsJson: JSON.stringify(LEAVER_PARAMS),
        idsJson: JSON.stringify(['leads:l1', 'leads:l2', 'leads:l3', 'contacts:c1']),
        total: 4,
        subjectUserId: 42,
        requestedBy: 'hr',
        ...over,
    });

    it('a leaver run nobody processes, cancelled: audits on both trails, drops caches and tells the new owners', async () => {
        const { service, store, audits, notices, invalidated } = setup();
        store.put(
            leaverRun({
                id: 'dead',
                status: 'running',
                processed: 3,
                succeeded: 2,
                skipped: 1,
                heartbeatAt: new Date('2026-12-02T09:50:00.000Z'),
                moduleCountsJson: JSON.stringify({ leads: { succeeded: 2, skipped: 1, failed: 0 } }),
            }),
        );
        assert.equal((await service.cancel({ id: 'dead' }, ADMIN)).status, 'cancelled');
        assert.deepEqual(
            audits.map((a) => [a.entityType, a.entityId, (a.changes as Record<string, unknown>).outcome]),
            [
                ['MassAction', 'dead', 'cancelled'],
                ['User', '42', 'cancelled'],
            ],
        );
        assert.deepEqual((audits[0].changes as Record<string, unknown>).modules, { leads: { succeeded: 2, skipped: 1, failed: 0 } });
        assert.deepEqual(invalidated.sort(), ['contacts', 'leads']);
        // As the runner's end: from the requester, one per owner who received records.
        assert.deepEqual(
            notices.map((n) => [n.runId, n.username, n.count, n.breakdown, n.leaverName, n.actor]),
            [['dead', 'ravi', 2, '2 leads', 'Asha Rao', 'hr']],
        );
    });

    it('a cancelled leaver run whose only moves were occurrences moved one by one still drops caches and tells the owner', async () => {
        const { service, store, notices, invalidated } = setup();
        const params: LeaverParams = { ...LEAVER_PARAMS, parts: [{ module: 'activities', assignTo: 'ravi', assignToName: 'Ravi Kumar' }] };
        store.put(
            leaverRun({
                id: 'dead',
                status: 'running',
                paramsJson: JSON.stringify(params),
                idsJson: JSON.stringify(['activity-series:s1', 'activity-series:s2']),
                total: 2,
                processed: 1,
                failed: 1,
                heartbeatAt: new Date('2026-12-02T09:50:00.000Z'),
                moduleCountsJson: JSON.stringify({ activities: { succeeded: 0, skipped: 0, failed: 1, moved: 3 } }),
            }),
        );
        assert.equal((await service.cancel({ id: 'dead' }, ADMIN)).status, 'cancelled');
        assert.deepEqual(invalidated, ['activities']);
        assert.deepEqual(
            notices.map((n) => [n.username, n.count, n.breakdown]),
            [['ravi', 3, '3 activities']],
        );
    });

    it('a stale run that changed nothing drops no caches; one of an unknown module still gets its entry', async () => {
        const { service, store, audits, invalidated } = setup();
        const stale = new Date('2026-12-02T09:50:00.000Z');
        store.put({ id: 'idle', status: 'running', module: 'contacts', total: 5, processed: 2, skipped: 1, failed: 1, heartbeatAt: stale });
        store.put({ id: 'odd', status: 'running', module: 'gadgets', total: 1, processed: 1, succeeded: 1, heartbeatAt: stale });
        await service.cancel({ id: 'idle' }, ADMIN);
        await service.cancel({ id: 'odd' }, ADMIN);
        assert.deepEqual(
            audits.map((a) => [a.entityId, (a.changes as Record<string, unknown>).outcome]),
            [
                ['idle', 'cancelled'],
                ['odd', 'cancelled'],
            ],
        );
        assert.deepEqual(invalidated, []);
    });

    it('a stale run cancelled here is never ended twice: a resume or a runner believed dead writes nothing more', async () => {
        const { service, store, audits, invalidated } = setup();
        store.put({ id: 'orphan', status: 'running', module: 'leads', total: 4, processed: 2, succeeded: 2, idsJson: '["a","b","c","d"]', claimToken: 'old-runner', heartbeatAt: new Date('2026-12-02T09:50:00.000Z') });
        await service.cancel({ id: 'orphan' }, ADMIN);
        assert.equal(audits.length, 1);
        assert.deepEqual(invalidated, ['leads']);
        // The runner that was only slow can't write its outcome (it then stops without an entry or a cache drop) …
        assert.equal(await store.finish('orphan', { processed: 3, succeeded: 3, skipped: 0, failed: 0, detailsJson: '[]', heartbeatAt: new Date(), status: 'completed', message: null, finishedAt: new Date() }, 'old-runner'), false);
        // … and the resume sweep's runner can't claim it.
        const runnerAudits: unknown[] = [];
        const runnerDeps: MassRunnerDeps = {
            store,
            services: () => assert.fail('a cancelled run is not processed'),
            loadActor: async () => ({ ...ADMIN, isActive: true }),
            loadRoles: async () => true,
            audit: async (entry) => void runnerAudits.push(entry),
            invalidate: async (module) => void invalidated.push(module),
            now: () => new Date('2026-12-02T10:00:01.000Z'),
        };
        await runMassAction('orphan', runnerDeps);
        assert.deepEqual(runnerAudits, []);
        assert.deepEqual(invalidated, ['leads']);
        assert.equal((await store.get('orphan'))!.status, 'cancelled');
        // A second cancel finds it finished.
        await rejects(service.cancel({ id: 'orphan' }, ADMIN), 409, 'MASS_ACTION_FINISHED');
        assert.equal(audits.length, 1);
    });

    it('a run cancelled while queued logs its end (a leaver run on the User trail too) and drops no caches', async () => {
        const { service, store, audits, notices, invalidated } = setup();
        store.put(leaverRun({ id: 'waiting', status: 'queued' }));
        assert.equal((await service.cancel({ id: 'waiting' }, ADMIN)).status, 'cancelled');
        assert.deepEqual(
            audits.map((a) => [a.entityType, a.entityId, (a.changes as Record<string, unknown>).outcome, (a.changes as Record<string, unknown>).processed]),
            [
                ['MassAction', 'waiting', 'cancelled', 0],
                ['User', '42', 'cancelled', 0],
            ],
        );
        assert.equal(notices.length, 0);
        store.put({ id: 'plain', status: 'queued', module: 'leads', total: 3 });
        await service.cancel({ id: 'plain' }, ADMIN);
        assert.deepEqual(
            audits.slice(2).map((a) => [a.entityType, a.entityId, (a.changes as Record<string, unknown>).outcome, (a.changes as Record<string, unknown>).processed]),
            [['MassAction', 'plain', 'cancelled', 0]],
        );
        assert.deepEqual(invalidated, []);
    });
});

describe('criteriaProblems', () => {
    it('lists unknown keys and incomplete conditions; complete ones pass', () => {
        assert.deepEqual(
            criteriaProblems(
                {
                    conditions: {
                        status: { op: 'in', values: ['New'] },
                        name: { op: 'contains', value: '' },
                        ghost: { op: 'in', values: ['x'] },
                    },
                },
                FILTER_FIELDS,
                ctx,
            ),
            [
                { key: 'name', reason: 'incomplete' },
                { key: 'ghost', reason: 'unknown' },
            ],
        );
        assert.deepEqual(criteriaProblems({ conditions: { status: { op: 'in', values: ['  '] } } }, FILTER_FIELDS, ctx), [{ key: 'status', reason: 'incomplete' }]);
        assert.deepEqual(criteriaProblems(null, FILTER_FIELDS, ctx), []);
    });
});
