import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { Prisma } from '../../generated/prisma/client.js';
import type { FormConfigsPayload, FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { criteriaProblems, optionsField, textField, type SqlFilterField } from '../shared/listQuery/criteriaSql.js';
import { createMassActionService, type MassServiceDeps } from './massAction.service.js';
import { MAX_MASS_RECORDS } from './massAction.validator.js';
import { memoryStore } from './testing/memoryStore.js';

const ADMIN = { id: 7, username: 'asha', role: 'Data Admin' };
const FULL = { view: 'all', create: 'all', edit: 'all', delete: 'all', export: 'all', import: 'all' };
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

function setup(opts: { matches?: number; active?: boolean } = {}) {
    const store = memoryStore(opts.active ? [{ id: 'busy', status: 'running', heartbeatAt: new Date('2026-12-02T09:59:30.000Z') }] : []);
    const dispatched: { id: string; resume?: boolean }[] = [];
    const matches = opts.matches ?? 3;
    const deps: MassServiceDeps = {
        store,
        configs: async () => CONFIGS,
        select: async (_module, criteria, _user, take) => {
            const problems = criteriaProblems(criteria, FILTER_FIELDS, ctx);
            const ids = Array.from({ length: Math.min(matches, take) }, (_, i) => `id-${i + 1}`);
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
        origin: () => ({ requestId: 'req-1', source: 'UI', route: '/api/admin/mass-actions/' }),
        today: () => '2026-12-02',
        now: () => new Date('2026-12-02T10:00:00.000Z'),
    };
    return { service: createMassActionService(deps), store, dispatched };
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
        store.put({ id: 'r', status: 'running', heartbeatAt: new Date() });
        const running = await service.cancel({ id: 'r' }, ADMIN);
        assert.deepEqual([running.status, running.cancelRequested, running.message], ['running', true, 'Cancelled by asha.']);
        store.put({ id: 'done', status: 'completed' });
        await rejects(service.cancel({ id: 'done' }, ADMIN), 409, 'MASS_ACTION_FINISHED');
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
