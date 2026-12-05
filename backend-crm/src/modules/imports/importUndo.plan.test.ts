import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import {
    addUndoDetail,
    buildUndoItems,
    detailKey,
    finalUndoStatus,
    IMPORT_UNDO_DETAILS_MAX,
    importUndoAvailability,
    parseUndoItem,
    undoExpiresAt,
    undoRefusal,
    type UndoDetail,
} from './importUndo.items.js';
import { IMPORT_UNDO_LINKS, linkCountsSql, linkReasons } from './importUndo.links.js';
import { buildUndoPlan, classifyCreated, deletesCategory, primaryDemotionOf, PRIMARY_KEPT, recordStatesSql, undoGuard, undoPermissionGap } from './importUndo.plan.js';
import { MASS_MODULES } from '../mass-actions/massAction.modules.js';
import { entry, finishedRun, live, NO_DELETE_ADMIN, NOW, OWN_DELETE_ADMIN, T0, UNDO_ADMIN, UNDO_ROLES, world } from './testing/importUndo.js';

/** DAT-04 PR D: the items, refusals, links and plan of "Undo this import". */

before(() => setSnapshotForTests(UNDO_ROLES));
after(() => setSnapshotForTests(null));

const DAY = 24 * 60 * 60_000;

describe('undo items (spec §5.1)', () => {
    it('reverts updates of records the import did not create, newest first, then deletes its own records', () => {
        const items = buildUndoItems(
            [
                entry(1, 'CREATE', 'Lead', 'l1'),
                entry(2, 'CREATE', 'Activity', 'a1'), // the lead's follow-up activity: a side create
                entry(3, 'UPDATE', 'Lead', 'l1'), // a later write of the created lead: deleted with it
                entry(4, 'UPDATE', 'Opportunity', 'o1'),
                entry(5, 'STATUS_CHANGE', 'Opportunity', 'o1'),
                entry(6, 'CREATE', 'Lead', 'l2'),
                entry(7, 'UPDATE', 'FormField', 'f1'), // not a CRM record
            ],
            'Lead',
        );
        assert.deepEqual(items.items, ['u:5', 'u:4', 'c:l1:1', 'c:l2:6']);
        assert.deepEqual(items.sideCreates.map((e) => e.entityId), ['a1']);
        assert.deepEqual(parseUndoItem('c:l1:1'), { kind: 'c', recordId: 'l1', auditId: '1' });
        assert.deepEqual(parseUndoItem('u:5'), { kind: 'u', auditId: '5' });
        assert.equal(parseUndoItem('x:1'), null);
        assert.equal(detailKey('c:l1:1'), 'c:l1');
    });

    it('keeps the kept / partial / failed details once the list is full', () => {
        const details: UndoDetail[] = [];
        for (let i = 0; i < IMPORT_UNDO_DETAILS_MAX; i++) addUndoDetail(details, { item: `c:${i}`, label: null, outcome: 'deleted', reason: null });
        addUndoDetail(details, { item: 'c:late', label: null, outcome: 'deleted', reason: null });
        addUndoDetail(details, { item: 'c:kept', label: null, outcome: 'kept', reason: 'Has 1 activity added since' });
        assert.equal(details.length, IMPORT_UNDO_DETAILS_MAX);
        assert.equal(details.some((d) => d.item === 'c:late'), false);
        assert.equal(details[details.length - 1].item, 'c:kept');
        assert.equal(details[0].item, 'c:1');
    });

    it('ends undone only when nothing was kept, partial or failed', () => {
        assert.equal(finalUndoStatus({ deleted: 3, reverted: 1, partial: 0, kept: 0, already: 2, failed: 0 }), 'undone');
        assert.equal(finalUndoStatus({ deleted: 3, reverted: 0, partial: 1, kept: 0, already: 0, failed: 0 }), 'partly_undone');
        assert.equal(finalUndoStatus({ deleted: 0, reverted: 0, partial: 0, kept: 1, already: 0, failed: 0 }), 'partly_undone');
    });
});

describe('undo refusals (spec §3.2)', () => {
    const run = (over: Record<string, unknown> = {}) =>
        ({ entity: 'leads', status: 'completed', createdAt: T0, finishedAt: T0, undoStatus: null, undoHeartbeatAt: null, undoRequestedAt: null, ...over }) as Parameters<typeof undoRefusal>[0];

    it('refuses user imports, running imports, running / finished undos and imports older than 30 days', () => {
        assert.equal(undoRefusal(run({ entity: 'users' }), NOW)?.code, 'IMPORT_UNDO_NOT_SUPPORTED');
        assert.equal(undoRefusal(run({ status: 'running' }), NOW)?.code, 'IMPORT_STILL_RUNNING');
        assert.equal(undoRefusal(run({ status: 'queued' }), NOW)?.code, 'IMPORT_STILL_RUNNING');
        assert.equal(undoRefusal(run({ undoStatus: 'running', undoHeartbeatAt: new Date(NOW.getTime() - 10_000) }), NOW)?.code, 'IMPORT_UNDO_RUNNING');
        assert.equal(undoRefusal(run({ undoStatus: 'undone' }), NOW)?.code, 'IMPORT_ALREADY_UNDONE');
        assert.equal(undoRefusal(run({ finishedAt: new Date(NOW.getTime() - 31 * DAY) }), NOW)?.code, 'IMPORT_UNDO_EXPIRED');
        assert.equal(undoExpiresAt(run()).toISOString(), new Date(T0.getTime() + 30 * DAY).toISOString());
    });

    it('allows interrupted, cancelled and failed imports, a partly undone one again, and a stale undo to resume', () => {
        assert.equal(undoRefusal(run({ status: 'interrupted', finishedAt: null }), NOW), null);
        assert.equal(undoRefusal(run({ status: 'cancelled' }), NOW), null);
        assert.equal(undoRefusal(run({ undoStatus: 'partly_undone' }), NOW), null);
        assert.equal(undoRefusal(run({ undoStatus: 'undo_failed' }), NOW), null);
        assert.equal(undoRefusal(run({ undoStatus: 'running', undoHeartbeatAt: new Date(NOW.getTime() - 5 * 60_000) }), NOW), null);
        // A queued undo never claimed waits its turn while another undo runs (queueBusy); a claimed one goes by its heartbeat.
        const waiting = run({ undoStatus: 'queued', undoHeartbeatAt: null, undoRequestedAt: new Date(NOW.getTime() - 5 * 60_000) });
        assert.equal(undoRefusal(waiting, NOW), null);
        assert.equal(undoRefusal(waiting, NOW, true)?.code, 'IMPORT_UNDO_RUNNING');
        assert.equal(importUndoAvailability('imp-1', waiting, NOW, true).available, false);
        assert.equal(undoRefusal(run({ undoStatus: 'running', undoHeartbeatAt: new Date(NOW.getTime() - 5 * 60_000) }), NOW, true), null);
    });

    it('offers Undo import on the audit entry by the same rules', () => {
        assert.deepEqual(importUndoAvailability('imp-1', run(), NOW), { importId: 'imp-1', available: true });
        assert.match(importUndoAvailability('imp-1', run({ undoStatus: 'undone' }), NOW).reason ?? '', /already undone/);
        assert.match(importUndoAvailability('imp-1', null, NOW).reason ?? '', /before Import history/);
    });
});

describe('created records (spec §5.3)', () => {
    const base = { survivor: false, linkReason: undefined, changed: false, canDelete: true };
    it('checks deleted, merged, converted, access, links and later changes in that order', () => {
        assert.equal(classifyCreated({ ...base, state: undefined }).category, 'alreadyDeleted');
        assert.equal(classifyCreated({ ...base, state: live('l1', { isDeleted: true, mergedIntoId: 'l9' }) }).category, 'merged');
        assert.equal(classifyCreated({ ...base, state: live('l1', { isDeleted: true }) }).category, 'alreadyDeleted');
        assert.equal(classifyCreated({ ...base, state: live('l1'), survivor: true }).category, 'merged');
        assert.equal(classifyCreated({ ...base, state: live('l1', { converted: true }), canDelete: false }).category, 'converted');
        assert.equal(classifyCreated({ ...base, state: live('l1'), canDelete: false, changed: true }).category, 'noAccess');
        assert.deepEqual(classifyCreated({ ...base, state: live('l1'), linkReason: 'Has 2 activities added since', changed: true }), { category: 'linkedSince', reason: 'Has 2 activities added since' });
        assert.equal(classifyCreated({ ...base, state: live('l1'), changed: true }).category, 'changedSince');
        assert.deepEqual(classifyCreated({ ...base, state: live('l1') }), { category: 'ready', reason: null });
    });

    it('deletes changed records only when asked, and linked ones never', () => {
        assert.equal(deletesCategory('ready', false), true);
        assert.equal(deletesCategory('changedSince', false), false);
        assert.equal(deletesCategory('changedSince', true), true);
        assert.equal(deletesCategory('linkedSince', true), false);
        assert.equal(deletesCategory('merged', true), false);
    });
});

describe('linked since (IMPORT_UNDO_LINKS)', () => {
    it('counts live children not created by the import, by id in one JSON parameter', () => {
        const { sql, params } = linkCountsSql('organizations', ['o1', 'o2'], 'imp-1', T0)!;
        assert.deepEqual(params, [JSON.stringify(['o1', 'o2']), 'imp-1', T0]);
        assert.match(sql, /FROM \[dbo\]\.\[Contact\] t WHERE t\.\[organizationId\] IN \(SELECT \[value\] FROM OPENJSON\(@P1\)\) AND t\.\[isDeleted\] = 0 AND NOT EXISTS/);
        assert.match(sql, /a\.\[requestId\] = @P2 AND a\.\[action\] = N'CREATE' AND a\.\[entityId\] = t\.\[id\]/);
        // Leads name their organization: only newer than the import count.
        assert.match(sql, /JOIN \[dbo\]\.\[Lead\] t ON t\.\[organizationName\] = p\.\[organizationName\] WHERE p\.\[id\] IN .* AND t\.\[createdAt\] > @P3/);
        // Follow-up activities go with their record.
        assert.match(sql, /t\.\[relatedModule\] = N'organizations' AND t\.\[origin\] <> N'followup'/);
        assert.equal(sql.split('UNION ALL').length, IMPORT_UNDO_LINKS.organizations.length);
    });

    it('checks line items through their opportunity / quotation, and has nothing for activities', () => {
        const { sql } = linkCountsSql('products', ['p1'], 'imp-1', T0)!;
        assert.match(sql, /FROM \[dbo\]\.\[QuotationLineItem\] t JOIN \[dbo\]\.\[Quotation\] v ON v\.\[id\] = t\.\[quotationId\] WHERE .* v\.\[isDeleted\] = 0 AND NOT EXISTS .*a\.\[entityId\] = v\.\[id\]/);
        assert.equal(linkCountsSql('activities', ['a1'], 'imp-1', T0), null);
        assert.equal(linkCountsSql('leads', [], 'imp-1', T0), null);
    });

    it('words the reason per record', () => {
        const reasons = linkReasons('organizations', [
            { k: 'Contact.organizationId', id: 'o1', n: 3n },
            { k: 'Opportunity.organizationId', id: 'o1', n: 1 },
            { k: 'Activity.organizationId', id: 'o2', n: 1 },
            { k: 'Activity.relatedId', id: 'o2', n: 1 },
            { k: 'Ticket.organizationId', id: 'o3', n: 0 },
        ]);
        assert.equal(reasons.get('o1'), 'Has 3 contacts and 1 opportunity added since');
        assert.equal(reasons.get('o2'), 'Has 2 activities added since');
        assert.equal(reasons.has('o3'), false);
    });

    it('reads raw states with the columns each table has', () => {
        assert.match(recordStatesSql('leads', ['l1']).sql, /t\.\[mergedIntoId\].*t\.\[status\] = N'Converted'.*t\.\[assignedTo\]/);
        assert.match(recordStatesSql('products', ['p1']).sql, /NULL AS \[mergedIntoId\], 0 AS \[converted\], NULL AS \[assignedTo\]/);
    });
});

describe('the plan (spec §5.7)', () => {
    /** A leads import: four created leads in every state, an updated lead, a moved opportunity, two follow-ups. */
    function scenario() {
        const w = world();
        w.audit.push(
            entry(1, 'CREATE', 'Lead', 'l1', { entityCode: 'LD-1' }),
            entry(2, 'CREATE', 'Activity', 'f1'),
            entry(3, 'CREATE', 'Lead', 'l2'),
            entry(4, 'CREATE', 'Activity', 'f2'),
            entry(5, 'CREATE', 'Lead', 'l3'),
            entry(6, 'CREATE', 'Lead', 'l4'),
            entry(7, 'UPDATE', 'Lead', 'u1', { changesJson: JSON.stringify({ status: { from: 'New', to: 'Hot' }, city: { from: 'Pune', to: 'Delhi' } }) }),
            entry(8, 'UPDATE', 'Opportunity', 'o1', { changesJson: JSON.stringify({ salesStage: { from: 'Qualification', to: 'Proposal' } }) }),
        );
        w.states.set('l1', live('l1'));
        w.states.set('l2', live('l2'));
        w.states.set('l3', live('l3', { assignedTo: 'ravi', createdBy: 'ravi' }));
        w.states.set('l4', live('l4', { isDeleted: true }));
        w.changed.add('l2');
        w.links.set('l3', 'Has 1 activity added since');
        w.records.set('Lead:u1', { status: 'Hot', city: 'Mumbai' });
        w.records.set('Opportunity:o1', { salesStage: 'Proposal' });
        w.followUps.push({ id: 'f1', relatedId: 'l1', open: true }, { id: 'f2', relatedId: 'l2', open: true });
        return w;
    }

    it('counts every created state, updated records, side reverts and follow-ups, with visible samples', async () => {
        const w = scenario();
        const { row } = await finishedRun();
        const run = row('imp-1');
        const items = buildUndoItems(await w.reader.entries('imp-1'), 'Lead');
        const plan = await buildUndoPlan(run, UNDO_ADMIN, w.reader, items);
        assert.equal(plan.canUndo, true);
        assert.deepEqual(plan.created, { total: 4, ready: 1, changedSince: 1, linkedSince: 1, merged: 0, converted: 0, alreadyDeleted: 1, noAccess: 0 });
        // u1: Status still holds the imported value (ready), City was changed since (conflict).
        assert.deepEqual(plan.updated, { records: 1, ready: 1, conflicts: 1, already: 0, noAccess: 0 });
        assert.deepEqual(plan.side, { followUpsCancelled: 1, followUpsKept: 1, otherReverts: 1 });
        assert.deepEqual(plan.samples.changedSince, [{ id: 'l2', code: null, name: 'L2', reason: 'Changed since the import' }]);
        assert.equal(plan.samples.linkedSince?.[0].reason, 'Has 1 activity added since');
        assert.match(plan.samples.conflicts?.[0].reason ?? '', /city/);
        assert.equal(plan.expiresAt, new Date(T0.getTime() + 30 * DAY).toISOString());
        assert.ok(plan.notUndone.length >= 2);
    });

    it('counts records the admin may not delete as noAccess (own-only Delete)', async () => {
        const w = scenario();
        const { row } = await finishedRun();
        const plan = await buildUndoPlan(row('imp-1'), OWN_DELETE_ADMIN, w.reader, buildUndoItems(await w.reader.entries('imp-1'), 'Lead'));
        assert.equal(plan.created.noAccess, 3);
        assert.equal(plan.created.ready, 0);
    });

    it('says there is nothing to undo once everything is done or kept', async () => {
        const w = world();
        w.audit.push(entry(1, 'CREATE', 'Lead', 'l1'));
        w.states.set('l1', live('l1', { isDeleted: true }));
        const { row } = await finishedRun();
        const plan = await buildUndoPlan(row('imp-1'), UNDO_ADMIN, w.reader, buildUndoItems(await w.reader.entries('imp-1'), 'Lead'));
        assert.equal(plan.canUndo, false);
        assert.equal(plan.refusal?.code, 'IMPORT_UNDO_NOTHING');
    });

    it('counts other-module changes only while they can still be put back', async () => {
        const w = world();
        w.audit.push(
            entry(1, 'CREATE', 'Lead', 'l1'),
            entry(2, 'STATUS_CHANGE', 'Opportunity', 'o1', { changesJson: JSON.stringify({ salesStage: { from: 'Qualification', to: 'Proposal' } }) }),
        );
        w.states.set('l1', live('l1'));
        w.links.set('l1', 'Has 1 activity added since');
        w.records.set('Opportunity:o1', { salesStage: 'Proposal' });
        const { row } = await finishedRun();
        const plan = async () => buildUndoPlan(row('imp-1'), UNDO_ADMIN, w.reader, buildUndoItems(await w.reader.entries('imp-1'), 'Lead'));
        assert.equal((await plan()).side.otherReverts, 1);
        // Put back by an earlier undo run: nothing left to do.
        w.reversals.add('2');
        const done = await plan();
        assert.equal(done.side.otherReverts, 0);
        assert.equal(done.canUndo, false);
        assert.equal(done.refusal?.code, 'IMPORT_UNDO_NOTHING');
        // Not undone, but back as it was (or changed since): nothing to do either.
        w.reversals.delete('2');
        w.records.set('Opportunity:o1', { salesStage: 'Won' });
        assert.equal((await plan()).side.otherReverts, 0);
    });

    it('counts a primary contact demotion as kept unless the new primary goes with the undo', async () => {
        const w = world();
        w.audit.push(
            entry(1, 'CREATE', 'Contact', 'b1'),
            entry(2, 'UPDATE', 'Contact', 'c1', { changesJson: JSON.stringify({ isPrimaryContact: { from: true, to: false }, reason: 'Primary contact changed to b1' }) }),
        );
        w.states.set('b1', live('b1'));
        for (const id of ['b1', 'c1', 'd1']) w.contactOrg.set(id, 'o1');
        w.primary.add('b1');
        w.records.set('Contact:c1', { isPrimaryContact: false });
        const { row } = await finishedRun({ entity: 'contacts' });
        const plan = async () => buildUndoPlan(row('imp-1'), UNDO_ADMIN, w.reader, buildUndoItems(await w.reader.entries('imp-1'), 'Contact'));
        assert.deepEqual((await plan()).updated, { records: 1, ready: 1, conflicts: 0, already: 0, noAccess: 0 });
        // b1 is kept (linked since): the demotion stays.
        w.links.set('b1', 'Has 1 opportunity added since');
        const kept = await plan();
        assert.deepEqual(kept.updated, { records: 1, ready: 0, conflicts: 1, already: 0, noAccess: 0 });
        assert.equal(kept.samples.conflicts?.[0].reason, PRIMARY_KEPT.kept('B1'));
        // Another contact was made primary since.
        w.links.delete('b1');
        w.primary.delete('b1');
        w.primary.add('d1');
        assert.equal((await plan()).samples.conflicts?.[0].reason, PRIMARY_KEPT.changed);
        assert.equal(primaryDemotionOf({ entityType: 'Contact', action: 'UPDATE', changesJson: JSON.stringify({ isPrimaryContact: { from: false, to: true } }) }), null);
    });

    it('refuses by state, by module permission (403) and when the import touched nothing', async () => {
        const w = scenario();
        const { row, store } = await finishedRun();
        await assert.rejects(undoGuard(row('imp-1'), NO_DELETE_ADMIN, w.reader, NOW), (err: HttpError) => err.statusCode === 403 && /delete Leads/.test(err.message));
        assert.match(undoPermissionGap(NO_DELETE_ADMIN, MASS_MODULES.leads, { deletes: [], reverts: [] }) ?? 'none', /none/);
        // Edit on every module with updates to put back.
        assert.match(undoPermissionGap(NO_DELETE_ADMIN, MASS_MODULES.leads, { deletes: [], reverts: [entry(8, 'UPDATE', 'Opportunity', 'o1')] }) ?? '', /edit Opportunities/);
        const empty = world();
        await assert.rejects(undoGuard(row('imp-1'), UNDO_ADMIN, empty.reader, NOW), (err: HttpError) => err.code === 'IMPORT_UNDO_NOTHING');
        await store.undoQueue('imp-1', { requestId: 'u-1', originJson: null, optionsJson: '{}', items: ['c:l1:1'], requestedBy: 'meera' });
        await assert.rejects(undoGuard(row('imp-1'), UNDO_ADMIN, w.reader, NOW), (err: HttpError) => err.code === 'IMPORT_UNDO_RUNNING');
    });
});
