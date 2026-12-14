import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { StatusChangeResult } from '../user-admin/userAdmin.service.js';
import type { LeaverModuleKey } from './leaver.items.js';
import { leaverSelectSql, leaverSeriesSql, MAX_LEAVER_RECORDS, openSql, ownerSql, type Leaver } from './leaver.selection.js';
import { createLeaverService, leaverSummary, type LeaverServiceDeps } from './leaver.service.js';
import type { LeaverParams } from './massAction.runner.js';
import { memoryStore } from './testing/memoryStore.js';

const FULL = { view: 'all', create: 'all', edit: 'all', delete: 'all', export: 'all', import: 'all', bulk: 'all' };
const MODULES = ['leads', 'contacts', 'organizations', 'opportunities', 'quotations', 'contracts', 'tickets', 'referrals', 'activities', 'products'];
const HR: AuthUser = { id: 7, username: 'hr', role: 'HR Admin' };
const LEAVER = { id: 42, username: 'asha', fullName: 'Asha Rao', role: 'Sales', isActive: false };
const BOSS = { id: 1, username: 'root', fullName: 'Root', role: 'Super Admin', isActive: false };

const SELECTED_AT = new Date('2026-12-02T09:30:00.000Z');

function setup(opts: { active?: boolean; ids?: string[]; target?: typeof LEAVER; takenNames?: string[]; noRecords?: boolean } = {}) {
    const store = memoryStore(opts.active ? [{ id: 'busy', status: 'running', heartbeatAt: new Date() }] : []);
    const dispatched: string[] = [];
    const audits: AuditEntry[] = [];
    const deactivated: number[] = [];
    const removed: number[] = [];
    const selected: { scope: string; modules: LeaverModuleKey[]; leaver: Leaver }[] = [];
    const counted: Leaver[] = [];
    let target = opts.target ?? LEAVER;
    const deps: LeaverServiceDeps = {
        store,
        loadUser: async (id) => (id === target.id ? target : id === BOSS.id ? BOSS : null),
        assertMayManage: async (actor, role) => {
            if (role === 'Super Admin' && actor.role !== 'Super Admin') throw new HttpError('Only a Super Admin can do that.', 403, { code: 'SUPER_ADMIN_ONLY' });
        },
        assertAssignee: async (username, _actor, module) => {
            if (username === 'gone') throw new HttpError('"gone" is not an active user.', 400, { code: 'BAD_REQUEST', errors: [{ message: 'Select an active user.', path: ['owners', module] }] });
            return username.toLowerCase();
        },
        userNames: async (names) => new Map(names.map((n) => [n.toLowerCase(), n === 'ravi' ? 'Ravi Kumar' : n === 'meena' ? 'Meena Iyer' : n])),
        nameTaken: async (_userId, name) => (opts.takenNames ?? []).some((n) => n.toLowerCase() === name.toLowerCase()),
        counts: async (leaver) => {
            counted.push(leaver);
            if (opts.noRecords) return [{ module: 'leads', all: 0, open: 0 }, { module: 'activities', all: 0, open: 0, series: 0 }];
            return [
            { module: 'leads', all: 40, open: 12 },
            { module: 'contacts', all: 3, open: 3 },
            { module: 'activities', all: 0, open: 0, series: 2 },
            { module: 'tickets', all: 0, open: 0 },
            ];
        },
        select: async (leaver, scope, modules) => {
            selected.push({ scope, modules, leaver });
            return { ids: opts.ids ?? ['leads:l1', 'leads:l2', 'contacts:c1'], selectedAt: SELECTED_AT };
        },
        dispatch: async (id) => {
            dispatched.push(id);
        },
        resumeStale: async () => undefined,
        cancel: async (runId) => {
            await store.cancelQueued(runId, 'Cancelled by hr.', new Date());
            const row = (await store.get(runId))!;
            return { id: row.id, status: row.status } as never;
        },
        deactivate: async (_actor, id) => {
            deactivated.push(id);
            target = { ...target, isActive: false };
            return { id, username: target.username, signedOutSessions: 1 } as unknown as StatusChangeResult;
        },
        remove: async (_actor, id) => {
            removed.push(id);
            return { id, username: target.username };
        },
        audit: async (entry) => {
            audits.push(entry);
        },
        origin: () => ({ requestId: 'req-1', source: 'UI', route: '/api/admin/users/42/transfer' }),
    };
    return { service: createLeaverService(deps), store, dispatched, audits, deactivated, removed, selected, counted };
}

async function rejects(promise: Promise<unknown>, status: number, code: string, path?: string[]) {
    await assert.rejects(promise, (err: unknown) => {
        assert.ok(err instanceof HttpError, String(err));
        assert.equal(err.statusCode, status);
        assert.equal(err.code, code);
        if (path) assert.deepEqual(err.errors?.[0]?.path, path);
        return true;
    });
}

describe('leaver record transfer: service', () => {
    beforeEach(() =>
        setSnapshotForTests([
            { name: 'HR Admin', adminPanel: true, adminAreas: ['users'], permissions: Object.fromEntries(MODULES.map((m) => [m, FULL])) },
            {
                name: 'HR Leads Only',
                adminPanel: true,
                adminAreas: ['users'],
                permissions: Object.fromEntries(MODULES.map((m) => [m, m === 'leads' ? FULL : { ...FULL, edit: 'none' }])),
            },
        ]),
    );
    afterEach(() => setSnapshotForTests(null));

    it('lists every module with counts and what the admin may move', async () => {
        const { service } = setup();
        const result = await service.records({ ...HR, role: 'HR Leads Only' }, 42);
        assert.equal(result.username, 'asha');
        assert.equal(result.latestTransfer, null);
        assert.deepEqual(
            result.modules.map((m) => [m.module, m.label, m.all, m.open, m.canTransfer, m.reason]),
            [
                ['leads', 'Leads', 40, 12, true, null],
                ['contacts', 'Contacts', 3, 3, false, 'Needs edit rights on Contacts'],
                ['activities', 'Activities', 0, 0, false, 'Needs edit rights on Activities'],
                ['tickets', 'Tickets', 0, 0, false, 'Needs edit rights on Tickets'],
            ],
        );
        const all = await setup().service.records(HR, 42);
        // Activities with only repeating series can be moved; a module with nothing can't (no reason).
        assert.deepEqual(
            all.modules.map((m) => [m.module, m.canTransfer, m.reason]),
            [
                ['leads', true, null],
                ['contacts', true, null],
                ['activities', true, null],
                ['tickets', false, null],
            ],
        );
        await rejects(setup().service.records(HR, 99), 404, 'NOT_FOUND');
    });

    it('starts one leaver run with the frozen ids, the parts in module order, a User audit entry and the dispatch', async () => {
        const t = setup();
        const dto = await t.service.transfer(HR, 42, { scope: 'open', owners: { contacts: 'Meena', leads: 'ravi' } });
        assert.equal(dto.module, 'leaver');
        assert.equal(dto.status, 'queued');
        assert.equal(dto.total, 3);
        assert.equal(dto.subjectUserId, 42);
        assert.equal(dto.summary, "Move Asha Rao's open records (2 modules)");
        assert.deepEqual(t.selected, [{ scope: 'open', modules: ['leads', 'contacts'], leaver: { id: 42, username: 'asha', fullName: 'Asha Rao' } }]);
        assert.deepEqual(t.dispatched, [dto.id]);
        const row = (await t.store.get(dto.id))!;
        assert.equal(row.subjectUserId, 42);
        assert.deepEqual(JSON.parse(row.idsJson), ['leads:l1', 'leads:l2', 'contacts:c1']);
        assert.deepEqual(JSON.parse(row.paramsJson) as LeaverParams, {
            kind: 'leaver',
            leaverUserId: 42,
            leaver: 'asha',
            leaverName: 'Asha Rao',
            scope: 'open',
            parts: [
                { module: 'leads', assignTo: 'ravi', assignToName: 'Ravi Kumar' },
                { module: 'contacts', assignTo: 'meena', assignToName: 'Meena Iyer' },
            ],
            ownerNames: ['asha', 'Asha Rao'],
            selectedAt: SELECTED_AT.toISOString(),
        });
        assert.deepEqual(
            t.audits.map((a) => [a.entityType, a.entityId, a.action, a.changedBy, (a.changes as Record<string, unknown>).outcome]),
            [['User', '42', 'MASS_ACTION', 'hr', 'queued']],
        );
        // The latest run of the user, and its cancel.
        assert.equal((await t.service.latest(42)).id, dto.id);
        assert.equal((await t.service.cancelLatest(HR, 42)).status, 'cancelled');
        await rejects(t.service.latest(1), 404, 'NOT_FOUND');
    });

    it('matches the full name only when no other user has it as username or full name', async () => {
        // A leaver "Ravi" (username ravi.k) and a colleague whose username is "ravi": only ravi.k's records are theirs.
        const ravi = { ...LEAVER, username: 'ravi.k', fullName: 'Ravi' };
        const clash = setup({ target: ravi, takenNames: ['ravi'], ids: ['leads:l1'] });
        await clash.service.records(HR, 42);
        assert.deepEqual(clash.counted, [{ id: 42, username: 'ravi.k', fullName: '' }]);
        const dto = await clash.service.transfer(HR, 42, { scope: 'all', owners: { leads: 'meena' } });
        assert.equal(clash.selected[0].leaver.fullName, '');
        const params = JSON.parse((await clash.store.get(dto.id))!.paramsJson) as LeaverParams;
        assert.deepEqual(params.ownerNames, ['ravi.k']);
        // The name is still shown.
        assert.equal(params.leaverName, 'Ravi');
        assert.equal(dto.summary, "Move Ravi's records (1 module)");

        // No other user has it: the full name counts.
        const free = setup({ target: ravi });
        await free.service.records(HR, 42);
        assert.deepEqual(free.counted, [{ id: 42, username: 'ravi.k', fullName: 'Ravi' }]);
    });

    it('checks the body, the user, the owners and the admin’s rights before anything starts', async () => {
        const { service, dispatched } = setup();
        await assert.rejects(service.transfer(HR, 42, { scope: 'open', owners: {} }), (err: Error) => err.name === 'ZodError');
        await assert.rejects(service.transfer(HR, 42, { scope: 'open', owners: { products: 'ravi' } }), (err: Error) => err.name === 'ZodError');
        await assert.rejects(service.transfer(HR, 42, { scope: 'some', owners: { leads: 'ravi' } }), (err: Error) => err.name === 'ZodError');
        await assert.rejects(service.transfer(HR, 42, { scope: 'open', owners: { leads: 'ravi' }, extra: 1 }), (err: Error) => err.name === 'ZodError');
        await rejects(service.transfer(HR, 99, { scope: 'open', owners: { leads: 'ravi' } }), 404, 'NOT_FOUND');
        await rejects(service.transfer({ ...HR, id: 42 }, 42, { scope: 'open', owners: { leads: 'ravi' } }), 400, 'VALIDATION_ERROR');
        await rejects(service.transfer(HR, 1, { scope: 'open', owners: { leads: 'ravi' } }), 403, 'SUPER_ADMIN_ONLY');
        await rejects(service.transfer(HR, 42, { scope: 'all', owners: { leads: 'gone' } }), 400, 'BAD_REQUEST', ['owners', 'leads']);
        await rejects(service.transfer(HR, 42, { scope: 'all', owners: { leads: 'ASHA' } }), 400, 'VALIDATION_ERROR', ['owners', 'leads']);
        await rejects(service.transfer({ ...HR, role: 'HR Leads Only' }, 42, { scope: 'all', owners: { leads: 'ravi', contacts: 'ravi' } }), 403, 'FORBIDDEN', ['owners', 'contacts']);
        assert.deepEqual(dispatched, []);
    });

    it('needs an inactive user, something to move, and no other mass run', async () => {
        await rejects(setup({ target: { ...LEAVER, isActive: true } }).service.transfer(HR, 42, { scope: 'open', owners: { leads: 'ravi' } }), 400, 'VALIDATION_ERROR');
        await rejects(setup({ ids: [] }).service.transfer(HR, 42, { scope: 'open', owners: { leads: 'ravi' } }), 400, 'MASS_ACTION_NOTHING');
        await rejects(setup({ active: true }).service.transfer(HR, 42, { scope: 'open', owners: { leads: 'ravi' } }), 409, 'MASS_ACTION_RUNNING');
    });

    it('deactivates without a body exactly as before', async () => {
        const t = setup({ target: { ...LEAVER, isActive: true } });
        const result = await t.service.deactivate(HR, 42, undefined);
        assert.deepEqual(t.deactivated, [42]);
        assert.equal(result.transfer, null);
        assert.equal(result.transferError, null);
        assert.equal(result.signedOutSessions, 1);
        await t.service.deactivate(HR, 42, {});
        assert.equal(t.dispatched.length, 0);
    });

    it('deactivates and starts the transfer; a bad owner stops both; a run that can’t start keeps the deactivation', async () => {
        const ok = setup({ target: { ...LEAVER, isActive: true } });
        const result = await ok.service.deactivate(HR, 42, { transfer: { scope: 'all', owners: { leads: 'ravi' } } });
        assert.deepEqual(ok.deactivated, [42]);
        assert.equal(result.transfer?.module, 'leaver');
        assert.equal(result.transferError, null);
        assert.equal(ok.dispatched.length, 1);

        const bad = setup({ target: { ...LEAVER, isActive: true } });
        await rejects(bad.service.deactivate(HR, 42, { transfer: { scope: 'all', owners: { leads: 'gone' } } }), 400, 'BAD_REQUEST', ['owners', 'leads']);
        assert.deepEqual(bad.deactivated, []);

        const busy = setup({ target: { ...LEAVER, isActive: true }, active: true });
        const later = await busy.service.deactivate(HR, 42, { transfer: { scope: 'open', owners: { leads: 'ravi' } } });
        assert.deepEqual(busy.deactivated, [42]);
        assert.equal(later.transfer, null);
        assert.equal(later.transferError?.code, 'MASS_ACTION_RUNNING');

        // Already inactive: the deactivation is a no-op and the transfer still starts.
        const again = setup();
        assert.equal((await again.service.deactivate(HR, 42, { transfer: { scope: 'open', owners: { leads: 'ravi' } } })).transfer?.status, 'queued');
    });

    it('words the summary', () => {
        assert.equal(leaverSummary('Asha Rao', 'open', 3), "Move Asha Rao's open records (3 modules)");
        assert.equal(leaverSummary('Ravi Das', 'all', 1), "Move Ravi Das' records (1 module)");
    });
});

describe('leaver: delete user (CRM-465)', () => {
    beforeEach(() =>
        setSnapshotForTests([{ name: 'HR Admin', adminPanel: true, adminAreas: ['users'], permissions: Object.fromEntries(MODULES.map((m) => [m, FULL])) }]),
    );
    afterEach(() => setSnapshotForTests(null));

    it('deletes a deactivated user who owns no records', async () => {
        const { service, removed } = setup({ noRecords: true });
        assert.deepEqual(await service.remove(HR, LEAVER.id), { id: LEAVER.id, username: 'asha' });
        assert.deepEqual(removed, [LEAVER.id]);
    });

    it('refuses while they own records (a repeating series counts), naming them', async () => {
        const { service, removed } = setup();
        await assert.rejects(service.remove(HR, LEAVER.id), (err: unknown) => {
            assert.ok(err instanceof HttpError);
            assert.equal(err.statusCode, 409);
            assert.equal(err.code, 'USER_HAS_RECORDS');
            assert.match(err.message, /Asha Rao still owns records \(40 leads, 3 contacts, 2 activities\)/);
            return true;
        });
        assert.deepEqual(removed, []);
    });

    it('refuses while their transfer still runs', async () => {
        const { service, store, removed } = setup({ noRecords: true });
        store.put({ id: 'run-1', status: 'running', heartbeatAt: new Date(), subjectUserId: LEAVER.id });
        await rejects(service.remove(HR, LEAVER.id), 409, 'MASS_ACTION_RUNNING');
        assert.deepEqual(removed, []);
    });

    it('checks the admin may manage them', async () => {
        const { service, removed } = setup({ noRecords: true, target: { ...LEAVER, role: 'Super Admin' } });
        await rejects(service.remove(HR, LEAVER.id), 403, 'SUPER_ADMIN_ONLY');
        assert.deepEqual(removed, []);
    });

    it('leaves an active user to the account check (USER_ACTIVE there), without counting records', async () => {
        const { service, removed, counted } = setup({ target: { ...LEAVER, isActive: true } });
        await service.remove(HR, LEAVER.id);
        assert.deepEqual(removed, [LEAVER.id]);
        assert.equal(counted.length, 0);
    });

    it('404 for an unknown user', async () => {
        const { service } = setup();
        await assert.rejects(service.remove(HR, 999), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
    });
});

describe('leaver record transfer: selection SQL', () => {
    const leaver = { id: 42, username: 'asha', fullName: 'Asha Rao' };
    const ctx = { closingStatuses: ['Converted', 'Unqualified / Lost'], closedQuoteStages: ['Confirmed', 'Closed Lost', 'Revised'], today: '2026-12-02', now: new Date('2026-12-02T10:00:00.000Z') };
    const flat = (sql: { sql: string }) => sql.sql.replace(/\s+/g, ' ');

    it('matches the owner exactly by username or full name, never with LIKE', () => {
        const sql = ownerSql('leads', leaver, ctx);
        assert.match(flat(sql), /LTRIM\(RTRIM\(\[l\]\.\[assignedTo\]\)\) COLLATE DATABASE_DEFAULT IN \(\?,\?\)/);
        assert.deepEqual(sql.values, ['asha', 'Asha Rao']);
        assert.doesNotMatch(flat(sql), /LIKE/);
        assert.match(flat(sql), /\[l\]\.\[isDeleted\] = 0/);
        // A full name equal to the username (any case) is one name.
        assert.deepEqual(ownerSql('contacts', { ...leaver, fullName: 'ASHA' }, ctx).values, ['asha']);
    });

    it('counts organizations without an owner as their creator’s', () => {
        const sql = flat(ownerSql('organizations', leaver, ctx));
        assert.match(sql, /IS NULL OR LTRIM\(RTRIM\(\[org\]\.\[assignedTo\]\)\) = ''\) AND LTRIM\(RTRIM\(\[org\]\.\[createdBy\]\)\)/);
        assert.doesNotMatch(flat(ownerSql('leads', leaver, ctx)), /createdBy/);
    });

    it('leaves follow-ups, outside meetings and the occurrences a series item moves out of activities', () => {
        const sql = flat(ownerSql('activities', leaver, ctx));
        assert.match(sql, /ISNULL\(\[a\]\.\[origin\], ''\) <> 'followup'/);
        assert.match(sql, /\[a\]\.\[externalOrganizer\] = 0/);
        assert.match(sql, /\[a\]\.\[seriesException\] = 0 AND \[a\]\.\[status\] = \? AND \[a\]\.\[startAt\] >= \?/);
        // Live series, and ended ones (last occurrence created) that still hold a future Planned occurrence.
        assert.match(sql, /\[s\]\.\[isDeleted\] = 0 AND .* AND \(\[s\]\.\[endedAt\] IS NULL OR EXISTS \( SELECT 1 FROM \[dbo\]\.\[Activity\] AS \[fa\]/);
        assert.match(sql, /\[fa\]\.\[seriesException\] = 0 AND \[fa\]\.\[status\] = \? AND \[fa\]\.\[externalOrganizer\] = 0 AND \[fa\]\.\[startAt\] >= \?/);
        const series = leaverSeriesSql(leaver, ctx, 10);
        assert.match(flat(series), /SELECT TOP \(\?\) \[s\]\.\[id\] AS \[id\] FROM \[dbo\]\.\[ActivitySeries\] AS \[s\] WHERE .*\[fa\]\.\[startAt\] >= \?/);
        // The series items and the occurrences left out of the activity items use the same cut-off.
        assert.ok(series.values.some((v) => v instanceof Date && v.getTime() === ctx.now.getTime()));
        assert.equal(ownerSql('activities', leaver, ctx).values.filter((v) => v instanceof Date && v.getTime() === ctx.now.getTime()).length, 2);
    });

    it('defines open per module', () => {
        const open = (module: LeaverModuleKey) => openSql(module, ctx);
        assert.match(flat(open('leads')), /ISNULL\(NULLIF\(LTRIM\(RTRIM\(\[l\]\.\[status\]\)\), ''\), 'New'\) NOT IN \(\?,\?\)/);
        assert.deepEqual(open('leads').values, ['Converted', 'Unqualified / Lost']);
        assert.deepEqual(open('opportunities').values, ['Closed Won', 'Closed Lost']);
        assert.deepEqual(open('quotations').values, ['Confirmed', 'Closed Lost', 'Revised']);
        assert.deepEqual(open('tickets').values, ['Resolved', 'Closed']);
        assert.match(flat(open('contracts')), /COLLATE Latin1_General_CS_AS <> \? AND \(\[ct\]\.\[endDate\] IS NULL OR \[ct\]\.\[endDate\] >= CAST\(\? AS DATE\)\)/);
        assert.deepEqual(open('contracts').values, ['Expired', '2026-12-02']);
        assert.match(flat(open('organizations')), /'Active'\) = 'Active'/);
        assert.match(flat(open('referrals')), /\[r\]\.\[status\]/);
        assert.deepEqual(open('activities').values, ['Planned']);
        assert.equal(flat(open('contacts')), '1 = 1');
        // No closing statuses configured: every lead is open.
        assert.equal(flat(openSql('leads', { ...ctx, closingStatuses: [] })), '1 = 1');
        // Renamed Quote Stages (CRM-239) come from the context; none left: every quotation is open.
        assert.deepEqual(openSql('quotations', { ...ctx, closedQuoteStages: ['Won', 'Lost'] }).values, ['Won', 'Lost']);
        assert.equal(flat(openSql('quotations', { ...ctx, closedQuoteStages: [] })), '1 = 1');
    });

    it('selects ids ascending, open records only when asked, at most the cap', () => {
        const open = flat(leaverSelectSql('tickets', leaver, 'open', ctx, MAX_LEAVER_RECORDS + 1));
        assert.match(open, /^SELECT TOP \(\?\) \[t\]\.\[id\] AS \[id\] FROM \[dbo\]\.\[Ticket\] AS \[t\] WHERE .* NOT IN .* ORDER BY \[t\]\.\[id\] ASC$/);
        assert.doesNotMatch(flat(leaverSelectSql('tickets', leaver, 'all', ctx, 10)), /NOT IN/);
    });
});
