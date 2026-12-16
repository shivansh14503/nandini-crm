import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { defaultRulesFor, type DuplicateRule } from './core/rules.js';
import { SCAN_UNSUPPORTED } from './duplicate.engine.js';
import { duplicateFinderService, everyPairDismissed, MAX_SCAN_ROUNDS, pairsOf, valueHash, valueKeyOf, type FinderDeps } from './duplicate.finder.js';
import { memoryDb, type MemoryRow, type MemoryTables, type RawHandler } from './testing/fakes.js';

/**
 * DAT-02 PR 1: the duplicate finder service (Admin › Data › Duplicates only, owner decision 2026-12-04). The scan SQL is
 * answered by a fake `$queryRawUnsafe` (its text is covered by duplicate.scan.test.ts); records, dismissals and users
 * live in memory.
 */

const dataAdmin: AuthUser = { id: 1, username: 'asha', role: 'Data Admin' };
const superAdmin: AuthUser = { id: 2, username: 'root', role: 'Super Admin' };
const salesManager: AuthUser = { id: 3, username: 'ravi', role: 'Sales Manager' };

beforeEach(() => {
    setSnapshotForTests([
        { name: 'Super Admin', adminPanel: true, permissions: {} },
        // Data admin area, but only their own leads in the Leads module (row access still applies to what they see).
        { name: 'Data Admin', adminPanel: true, adminAreas: ['data'], permissions: { leads: { view: 'own', edit: 'own' } } },
        // Every lead, but no Data admin area: no finder at all.
        { name: 'Sales Manager', adminPanel: false, permissions: { leads: { view: 'all', create: 'all', edit: 'all', delete: 'all' }, contacts: { view: 'all', edit: 'all' } } },
    ]);
});
afterEach(() => setSnapshotForTests(null));

const lead = (id: string, assignedTo: string, createdAt: number, extra: Record<string, unknown> = {}): MemoryRow => ({
    id,
    leadCode: `LD-${id}`,
    name: `Lead ${id}`,
    organizationName: null,
    assignedTo,
    createdBy: assignedTo,
    status: 'New',
    createdAt: new Date(Date.UTC(2026, 0, createdAt)),
    mobile: null,
    otherPhone: null,
    gstNumber: null,
    isDeleted: false,
    convertedContactId: null,
    convertedOrganizationId: null,
    emailAddress: [],
    ...extra,
});

interface Fixture {
    tables: MemoryTables;
    raw?: RawHandler;
    rules?: DuplicateRule[];
}

function setup({ tables, raw, rules }: Fixture) {
    const audits: AuditEntry[] = [];
    const db = memoryDb(tables, { raw, users: [{ username: 'asha', fullName: 'Asha K' }, { username: 'meena', fullName: 'Meena R' }] });
    const deps: FinderDeps = {
        db: db.tx,
        rules: async (module) => rules ?? defaultRulesFor(module),
        transaction: (fn) => fn(db.tx),
        audit: async (_tx: TransactionClient, entry: AuditEntry) => {
            audits.push(entry);
        },
    };
    return { ...db, deps, audits };
}

const isForbidden = (err: unknown) => err instanceof HttpError && err.statusCode === 403;

/** Answers scan pages from `groups` (key order, after the cursor) and member reads from `members`. */
function scanAnswers(groups: { k: string; n: number; v?: number }[], members: Record<string, { id: string; assignedTo: string }[]>): RawHandler {
    return (sql, params) => {
        if (sql.includes('ROW_NUMBER()')) {
            const keys = params.filter((p): p is string => typeof p === 'string' && p in members);
            return keys.flatMap((k) => members[k].map((m) => ({ k, id: m.id, assignedTo: m.assignedTo, createdBy: m.assignedTo })));
        }
        if (sql.includes('TOP (1000)')) return [{ n: 0 }];
        const take = Number(/TOP \((\d+)\)/.exec(sql)?.[1]);
        return groups.filter((g) => g.k > String(params[0])).slice(0, take);
    };
}

describe('duplicate finder: admin panel only', () => {
    it('refuses every finder call without the Data admin area, whatever the module permissions', async () => {
        const { deps } = setup({ tables: { lead: [lead('l1', 'ravi', 1), lead('l2', 'ravi', 2)] } });
        await assert.rejects(duplicateFinderService.finderRules({ module: 'leads' }, salesManager, deps), isForbidden);
        await assert.rejects(duplicateFinderService.listGroups({ module: 'leads', ruleId: 'leads.mobile' }, salesManager, deps), isForbidden);
        await assert.rejects(duplicateFinderService.dismiss({ module: 'leads', kind: 'pair', ids: ['l1', 'l2'] }, salesManager, deps), isForbidden);
        await assert.rejects(duplicateFinderService.listDismissals({}, salesManager, deps), isForbidden);
        await assert.rejects(duplicateFinderService.undismiss('dd1', salesManager, deps), isForbidden);
    });

    it('lets a Data admin in without any module permission, and always answers the admin view', async () => {
        const { deps } = setup({ tables: {}, raw: scanAnswers([], {}) });
        const page = await duplicateFinderService.listGroups({ module: 'contacts', ruleId: 'contacts.mobile' }, dataAdmin, deps);
        assert.deepEqual(page, { groups: [], nextCursor: null, hiddenByDismissal: 0, view: 'admin' });
    });
});

describe('duplicate finder: finder-rules', () => {
    it('lists every rule, disabled ones too, with whether it can group and why not', async () => {
        const rules: DuplicateRule[] = [
            ...defaultRulesFor('organizations').map((r) => (r.id === 'organizations.pan' ? { ...r, enabled: false } : r)),
            { ...defaultRulesFor('organizations')[0], id: 'r_similar001', label: 'Similar name', method: 'fuzzyName', locked: undefined, builtIn: false },
        ];
        const { deps } = setup({ tables: {}, rules, raw: () => [{ n: 0 }] });
        const { rules: listed, phoneBackfillPending } = await duplicateFinderService.finderRules({ module: 'organizations' }, dataAdmin, deps);
        const byId = Object.fromEntries(listed.map((r) => [r.id, r]));
        assert.deepEqual([byId['organizations.legalName'].supported, byId['organizations.legalName'].reason], [false, SCAN_UNSUPPORTED.uniqueName]);
        assert.deepEqual([byId['r_similar001'].supported, byId['r_similar001'].reason], [false, SCAN_UNSUPPORTED.fuzzyName]);
        assert.equal(byId['organizations.name'].supported, true);
        assert.equal(byId['organizations.gstNumber'].supported, true);
        assert.deepEqual([byId['organizations.pan'].supported, byId['organizations.pan'].enabled], [true, false]);
        // Organizations have no phone columns.
        assert.equal(phoneBackfillPending, 0);
    });

    it('counts the phone numbers not in international format yet, at most 1,000', async () => {
        const { deps, rawCalls } = setup({ tables: {}, raw: (sql) => (sql.includes('TOP (1000)') ? [{ n: 7 }] : []) });
        const { phoneBackfillPending } = await duplicateFinderService.finderRules({ module: 'leads' }, dataAdmin, deps);
        assert.equal(phoneBackfillPending, 7);
        assert.match(rawCalls[0].sql, /FROM \[dbo\]\.\[Lead\] o WHERE o\.\[isDeleted\] = 0/);
        assert.match(rawCalls[0].sql, /NOT LIKE N'\+%'/);
    });

    it('sends each rule its targets, and counts organizations whose name keys are not stored yet', async () => {
        const { deps, rawCalls } = setup({ tables: {}, raw: (sql) => (sql.includes('[nameKey] IS NULL') ? [{ n: 4 }] : [{ n: 0 }]) });
        const result = await duplicateFinderService.finderRules({ module: 'organizations' }, dataAdmin, deps);
        assert.equal(result.nameKeyBackfillPending, 4);
        assert.deepEqual(result.rules.find((r) => r.id === 'organizations.name')?.targets, defaultRulesFor('organizations').find((r) => r.id === 'organizations.name')?.targets);
        const sql = rawCalls.map((c) => c.sql).find((s) => s.includes('[nameKey] IS NULL')) ?? '';
        assert.match(sql, /TOP \(1000\)/);
        assert.match(sql, /o\.\[isDeleted\] = 0/);
        assert.match(sql, /o\.\[tradeNameKey\] IS NULL/);
    });

    it('asks no name key count outside organizations', async () => {
        const { deps, rawCalls } = setup({ tables: {}, raw: () => [{ n: 0 }] });
        const { nameKeyBackfillPending } = await duplicateFinderService.finderRules({ module: 'contacts' }, dataAdmin, deps);
        assert.equal(nameKeyBackfillPending, 0);
        assert.ok(rawCalls.every((c) => !c.sql.includes('nameKey')));
    });

    it('refuses a module that cannot be merged', async () => {
        const { deps } = setup({ tables: {} });
        await assert.rejects(duplicateFinderService.finderRules({ module: 'products' }, dataAdmin, deps));
    });
});

describe('duplicate finder: groups', () => {
    it('lists members oldest first as read, redacting the ones the admin cannot open, and counts them', async () => {
        const tables = { lead: [lead('l3', 'asha', 3, { mobile: '+919811111111' }), lead('l1', 'meena', 1, { mobile: '+919811111111' }), lead('l2', 'asha', 2, { otherPhone: '+919811111111' })] };
        const raw = scanAnswers([{ k: '+919811111111', n: 3, v: 2 }], {
            '+919811111111': [
                { id: 'l1', assignedTo: 'meena' },
                { id: 'l2', assignedTo: 'asha' },
                { id: 'l3', assignedTo: 'asha' },
            ],
        });
        const { deps, rawCalls } = setup({ tables, raw });
        const page = await duplicateFinderService.listGroups({ module: 'leads', ruleId: 'leads.mobile' }, dataAdmin, deps);
        assert.equal(page.view, 'admin');
        assert.equal(page.groups.length, 1);
        const [group] = page.groups;
        assert.deepEqual([group.key, group.size, group.hiddenCount, group.oversized], ['+919811111111', 3, 1, false]);
        assert.deepEqual(group.members.map((m) => (m.visible ? m.id : 'hidden')), ['hidden', 'l2', 'l3']);
        // A hidden member carries nothing but `visible: false`.
        assert.deepEqual(group.members[0], { visible: false });
        assert.equal(group.members[1].ownerName, 'Asha K');
        // The scan counted the admin's own records (`v`) instead of filtering groups by them; members are read unscoped.
        assert.ok(rawCalls[0].sql.includes('AS [v]'));
        assert.equal(rawCalls[1].sql.includes('src.[assignedTo] IN'), false);
    });

    it('caps an oversized group at 50 members and flags it', async () => {
        const ids = Array.from({ length: 51 }, (_, i) => `l${String(i).padStart(2, '0')}`);
        const tables = { lead: ids.map((id, i) => lead(id, 'asha', i + 1)) };
        const raw = scanAnswers([{ k: '+919800000000', n: 60 }], { '+919800000000': ids.map((id) => ({ id, assignedTo: 'asha' })) });
        const { deps } = setup({ tables, raw });
        const [group] = (await duplicateFinderService.listGroups({ module: 'leads', ruleId: 'leads.mobile' }, superAdmin, deps)).groups;
        assert.equal(group.oversized, true);
        assert.equal(group.size, 60);
        assert.equal(group.members.length, 50);
        assert.equal(group.hiddenCount, 0);
    });

    it('drops a group only when every pair of its members is marked Not duplicates, and counts it', async () => {
        const tables: MemoryTables = {
            lead: ['a', 'b', 'c', 'd', 'e'].map((id, i) => lead(id, 'asha', i + 1)),
            duplicateDismissal: [
                { id: 'x1', module: 'leads', kind: 'pair', idLow: 'a', idHigh: 'b' },
                { id: 'x2', module: 'leads', kind: 'pair', idLow: 'c', idHigh: 'd' },
                // Another module's mark never hides a lead group.
                { id: 'x3', module: 'contacts', kind: 'pair', idLow: 'c', idHigh: 'e' },
            ],
        };
        const raw = scanAnswers(
            [
                { k: 'k1', n: 2 },
                { k: 'k2', n: 3 },
            ],
            {
                k1: [
                    { id: 'a', assignedTo: 'asha' },
                    { id: 'b', assignedTo: 'asha' },
                ],
                k2: [
                    { id: 'c', assignedTo: 'asha' },
                    { id: 'd', assignedTo: 'asha' },
                    { id: 'e', assignedTo: 'asha' },
                ],
            },
        );
        const { deps } = setup({ tables, raw });
        const page = await duplicateFinderService.listGroups({ module: 'leads', ruleId: 'leads.mobile', limit: 5 }, superAdmin, deps);
        assert.deepEqual(page.groups.map((g) => g.key), ['k2']);
        assert.equal(page.hiddenByDismissal, 1);
        assert.equal(page.nextCursor, null);
    });

    it(`refills a short page from the next scan page, at most ${MAX_SCAN_ROUNDS} rounds, keeping the cursor`, async () => {
        // Ten groups of two, every one dismissed: three rounds of two, then a short (empty) page with its cursor.
        const keys = Array.from({ length: 10 }, (_, i) => `k${i}`);
        const members = Object.fromEntries(keys.map((k) => [k, [{ id: `${k}a`, assignedTo: 'asha' }, { id: `${k}b`, assignedTo: 'asha' }]]));
        const tables: MemoryTables = {
            lead: keys.flatMap((k, i) => [lead(`${k}a`, 'asha', i), lead(`${k}b`, 'asha', i)]),
            duplicateDismissal: keys.map((k, i) => ({ id: `x${i}`, module: 'leads', kind: 'pair', idLow: `${k}a`, idHigh: `${k}b` })),
        };
        const { deps, rawCalls } = setup({ tables, raw: scanAnswers(keys.map((k) => ({ k, n: 2 })), members) });
        const page = await duplicateFinderService.listGroups({ module: 'leads', ruleId: 'leads.mobile', limit: 2 }, superAdmin, deps);
        assert.deepEqual(page.groups, []);
        assert.equal(page.hiddenByDismissal, 6);
        assert.equal(page.nextCursor, 'k5');
        assert.equal(rawCalls.filter((c) => !c.sql.includes('ROW_NUMBER()')).length, MAX_SCAN_ROUNDS);
    });

    it('answers 404 for an unknown rule and NOT_SUPPORTED for one that cannot group', async () => {
        const { deps } = setup({ tables: {} });
        await assert.rejects(duplicateFinderService.listGroups({ module: 'leads', ruleId: 'nope' }, superAdmin, deps), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
        await assert.rejects(
            duplicateFinderService.listGroups({ module: 'organizations', ruleId: 'organizations.legalName' }, superAdmin, deps),
            (err: unknown) => err instanceof HttpError && err.code === 'NOT_SUPPORTED',
        );
    });

    it('validates the page size (1–50)', async () => {
        const { deps } = setup({ tables: {} });
        for (const limit of [0, 51, 2.5]) await assert.rejects(duplicateFinderService.listGroups({ module: 'leads', ruleId: 'leads.mobile', limit }, superAdmin, deps));
    });
});

describe('duplicate finder: Not duplicates', () => {
    it('pure helpers: every pair once, sorted; all pairs dismissed; the value key and its hash', () => {
        assert.deepEqual(pairsOf(['b', 'a', 'c', 'a']), [
            ['a', 'b'],
            ['b', 'c'],
            ['a', 'c'],
        ]);
        assert.equal(everyPairDismissed(['a'], new Set()), false);
        assert.equal(everyPairDismissed(['a', 'b', 'c'], new Set(['a|b', 'b|c', 'a|c'])), true);
        assert.equal(everyPairDismissed(['a', 'b', 'c'], new Set(['a|b', 'b|c'])), false);
        const mobile = defaultRulesFor('leads').find((r) => r.id === 'leads.mobile')!;
        assert.equal(valueKeyOf(mobile, '98112 34567'), '+919811234567');
        assert.match(valueHash('+919811234567'), /^[0-9a-f]{12}$/);
    });

    it('writes every pair of the ids once, skips pairs marked already, and audits the ids', async () => {
        const tables: MemoryTables = {
            lead: [lead('a', 'meena', 1), lead('b', 'meena', 2), lead('c', 'asha', 3)],
            duplicateDismissal: [{ id: 'x1', module: 'leads', kind: 'pair', idLow: 'a', idHigh: 'b', dismissedBy: 'root', dismissedAt: new Date() }],
        };
        const { deps, audits, locks } = setup({ tables });
        // A Data admin may mark records they can't open (row access only redacts what they see).
        assert.deepEqual(await duplicateFinderService.dismiss({ module: 'leads', kind: 'pair', ids: ['c', 'b', 'a'], ruleId: 'leads.mobile' }, dataAdmin, deps), { created: 2 });
        const pairs = tables.duplicateDismissal!.map((d) => `${d.idLow}|${d.idHigh}`).sort();
        assert.deepEqual(pairs, ['a|b', 'a|c', 'b|c']);
        assert.ok(tables.duplicateDismissal!.every((d) => d.kind === 'pair' && d.module === 'leads'));
        assert.equal(audits.length, 1);
        assert.deepEqual([audits[0].entityType, audits[0].action], ['DuplicateDismissal', 'DUPLICATE_DISMISS']);
        assert.deepEqual(audits[0].changes, { module: 'leads', kind: 'pair', ids: ['c', 'b', 'a'], ruleId: 'leads.mobile', pairs: 2 });
        assert.deepEqual(locks, [['crm:duplicate-dismissal:leads']]);
        // Again: nothing new, no entry.
        assert.deepEqual(await duplicateFinderService.dismiss({ module: 'leads', kind: 'pair', ids: ['a', 'c'] }, dataAdmin, deps), { created: 0 });
        assert.equal(audits.length, 1);
    });

    it('refuses deleted (or merged) records and a single record', async () => {
        const tables: MemoryTables = { lead: [lead('a', 'asha', 1), lead('m', 'asha', 2, { isDeleted: true, mergedIntoId: 'a' })] };
        const { deps } = setup({ tables });
        await assert.rejects(duplicateFinderService.dismiss({ module: 'leads', kind: 'pair', ids: ['a', 'm'] }, superAdmin, deps), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
        await assert.rejects(duplicateFinderService.dismiss({ module: 'leads', kind: 'pair', ids: ['a', 'a'] }, superAdmin, deps), (err: unknown) => err instanceof HttpError && err.statusCode === 400);
    });

    it('ignores a value under the group\'s stored key, and never writes the value to the audit log', async () => {
        const tables: MemoryTables = {};
        const { deps, audits } = setup({ tables });
        assert.deepEqual(await duplicateFinderService.dismiss({ module: 'contacts', kind: 'value', ruleId: 'contacts.mobile', value: ' +919811234567 ' }, dataAdmin, deps), { created: 1 });
        assert.deepEqual(await duplicateFinderService.dismiss({ module: 'contacts', kind: 'value', ruleId: 'contacts.mobile', value: '+919811234567' }, dataAdmin, deps), { created: 0 });
        assert.equal(tables.duplicateDismissal!.length, 1);
        assert.deepEqual(
            { kind: tables.duplicateDismissal![0].kind, ruleId: tables.duplicateDismissal![0].ruleId, valueKey: tables.duplicateDismissal![0].valueKey },
            { kind: 'value', ruleId: 'contacts.mobile', valueKey: '+919811234567' },
        );
        assert.deepEqual(audits[0].changes, { module: 'contacts', kind: 'value', ruleId: 'contacts.mobile', valueHash: valueHash('+919811234567') });
        assert.equal(/9811234567|98112/.test(JSON.stringify(audits)), false);
        await assert.rejects(duplicateFinderService.dismiss({ module: 'contacts', kind: 'value', ruleId: 'nope', value: 'x' }, dataAdmin, deps), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
    });

    it('stores what the scan compares (not the match key), so the ignored group really drops out', async () => {
        const tables: MemoryTables = {};
        const { deps } = setup({ tables });
        // A legacy GST Number with an inner space: the scan groups on the trimmed stored text, not on the spaceless match key.
        assert.deepEqual(await duplicateFinderService.dismiss({ module: 'leads', kind: 'value', ruleId: 'leads.gstNumber', value: '27AAPFU 0939F1ZV' }, dataAdmin, deps), { created: 1 });
        // An unparseable phone is never rewritten by the backfill, so its stored text is a stable key.
        assert.deepEqual(await duplicateFinderService.dismiss({ module: 'leads', kind: 'value', ruleId: 'leads.mobile', value: '0000' }, dataAdmin, deps), { created: 1 });
        assert.deepEqual(tables.duplicateDismissal!.map((d) => d.valueKey).sort(), ['0000', '27aapfu 0939f1zv']);
    });

    it('refuses a phone not yet in E.164 form (the phone backfill would rewrite it) and writes nothing', async () => {
        const tables: MemoryTables = {};
        const { deps, audits } = setup({ tables });
        for (const value of ['09811234567', '98112 34567', '9999999999']) {
            await assert.rejects(
                duplicateFinderService.dismiss({ module: 'leads', kind: 'value', ruleId: 'leads.mobile', value }, dataAdmin, deps),
                (err: unknown) => err instanceof HttpError && err.statusCode === 400 && /phones:normalize/.test(err.message),
            );
        }
        assert.equal((tables.duplicateDismissal ?? []).length, 0);
        assert.equal(audits.length, 0);
    });

    it('lists marks newest first, records redacted where the admin cannot open them, and removes one with an audit entry', async () => {
        const tables: MemoryTables = {
            lead: [lead('a', 'asha', 1), lead('b', 'meena', 2)],
            duplicateDismissal: [
                { id: 'x1', module: 'leads', kind: 'pair', idLow: 'a', idHigh: 'b', ruleId: 'leads.mobile', valueKey: null, dismissedBy: 'asha', dismissedAt: new Date('2026-12-01T10:00:00Z') },
                { id: 'x2', module: 'leads', kind: 'value', idLow: null, idHigh: null, ruleId: 'leads.mobile', valueKey: '+919800000000', dismissedBy: 'meena', dismissedAt: new Date('2026-12-02T10:00:00Z') },
            ],
        };
        const { deps, audits } = setup({ tables });
        const { items, nextCursor } = await duplicateFinderService.listDismissals({ module: 'leads' }, dataAdmin, deps);
        assert.equal(nextCursor, null);
        assert.deepEqual(items.map((i) => i.id), ['x2', 'x1']);
        assert.deepEqual([items[0].kind, items[0].value, items[0].ruleLabel, items[0].dismissedByName], ['value', '+919800000000', 'Same mobile number', 'Meena R']);
        assert.deepEqual(items[1].records?.map((r) => (r.visible ? r.id : 'hidden')), ['a', 'hidden']);

        await duplicateFinderService.undismiss('x2', dataAdmin, deps);
        assert.deepEqual(tables.duplicateDismissal!.map((d) => d.id), ['x1']);
        assert.deepEqual([audits[0].action, audits[0].changes], ['DUPLICATE_UNDISMISS', { module: 'leads', kind: 'value', ruleId: 'leads.mobile', valueHash: valueHash('+919800000000') }]);
        await assert.rejects(duplicateFinderService.undismiss('x2', dataAdmin, deps), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
    });
});
