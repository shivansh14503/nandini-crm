import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { IMPORT_MATCH_KEYS, matchKeysText, newMatchFileState, resolveMatches, rowKey, type RowMatch } from './importMatch.js';
import type { ImportRow } from './import.processor.js';

/** DAT-04 PR B: the one existing record each update row matches. */

type Rec = Record<string, unknown>;

/** A fake Prisma reading `where: { col: { in } }`, `isDeleted`, `status: { not }`, `id: { in }` and entityEmail joins. */
function fakeDb(tables: Record<string, Rec[]>, emails: { email: string; lead?: string; contact?: string }[] = []) {
    const calls: { model: string; where: Rec }[] = [];
    const matches = (row: Rec, where: Rec): boolean =>
        Object.entries(where).every(([key, cond]) => {
            if (cond && typeof cond === 'object' && 'in' in (cond as Rec)) return ((cond as { in: unknown[] }).in as unknown[]).some((v) => String(v).toLowerCase() === String(row[key] ?? '').toLowerCase());
            if (cond && typeof cond === 'object' && 'not' in (cond as Rec)) return row[key] !== (cond as { not: unknown }).not;
            return row[key] === cond;
        });
    const model = (name: string) => ({
        findMany: async ({ where }: { where: Rec }) => {
            calls.push({ model: name, where });
            return (tables[name] ?? []).filter((row) => matches(row, where));
        },
    });
    const db = {
        lead: model('lead'),
        contact: model('contact'),
        entityEmail: {
            findMany: async ({ where }: { where: Rec }) => {
                calls.push({ model: 'entityEmail', where });
                const wanted = (where.email as { in: string[] }).in;
                const relation = Object.keys(where).find((k) => k !== 'email') as 'lead' | 'contact';
                const ownerWhere = (where[relation] as { is: Rec }).is;
                return emails
                    .filter((e) => wanted.includes(e.email) && e[relation])
                    .map((e) => ({ email: e.email, [relation]: (tables[relation] ?? []).find((r) => r.id === e[relation] && matches(r, ownerWhere)) ?? null }));
            },
        },
    };
    return { db: db as unknown as typeof prisma, calls };
}

const admin: AuthUser = { id: 1, username: 'admin', role: 'Admin' };
const own: AuthUser = { id: 2, username: 'palak', role: 'Sales' };
const rows = (...values: Record<string, string>[]): ImportRow[] => values.map((v, i) => ({ rowNumber: i + 2, values: v }));
const kinds = (m: Map<number, RowMatch>) => [...m.values()].map((x) => (x.kind === 'one' ? `one:${x.record.id}` : `${x.kind}:${x.reason}`));

const lead = (id: string, extra: Rec = {}): Rec => ({ id, leadCode: `LD-${id}`, name: `Lead ${id}`, assignedTo: 'palak', createdBy: 'palak', isDeleted: false, mergedIntoId: null, status: 'New', mobile: null, ...extra });

describe('rowKey', () => {
    it('normalises numbers, emails and mobiles', () => {
        assert.equal(rowKey('number', { recordNumber: '  LD-0005 ' }), 'ld-0005');
        assert.equal(rowKey('email', { emailAddress: 'Ravi@Example.com; other@x.in' }), 'ravi@example.com');
        assert.equal(rowKey('mobile', { mobile: '98112 34567' }), '+919811234567');
        assert.equal(rowKey('mobile', { mobile: '12345' }), null);
        assert.equal(rowKey('number', {}), '');
    });
});

describe('IMPORT_MATCH_KEYS', () => {
    it('keeps quotations, activities, sub-opportunities and documents create-only and explains each module', () => {
        assert.deepEqual(IMPORT_MATCH_KEYS.quotations, []);
        assert.deepEqual(IMPORT_MATCH_KEYS.activities, []);
        assert.deepEqual(IMPORT_MATCH_KEYS['sub-opportunities'], []);
        assert.deepEqual(IMPORT_MATCH_KEYS.documents, []);
        assert.equal(matchKeysText('leads', 'Leads'), 'Leads can be matched by Lead Number, Email or Mobile.');
        assert.equal(matchKeysText('quotations', 'Quotations'), "Quotations can't be updated by import, only added.");
    });
});

describe('resolveMatches', () => {
    afterEach(() => setSnapshotForTests(null));

    it('matches by number in any case, and names deleted and merged records', async () => {
        const { db } = fakeDb({ lead: [lead('1'), lead('2', { isDeleted: true }), lead('3', { isDeleted: true, mergedIntoId: '4' }), lead('4')] });
        const out = await resolveMatches(db, rows({ recordNumber: 'ld-1' }, { recordNumber: 'LD-2' }, { recordNumber: 'LD-3' }, { recordNumber: 'LD-99' }), { entity: 'leads', by: 'number', user: admin }, newMatchFileState());
        assert.deepEqual(kinds(out), [
            'one:1',
            'fail:LD-2 was deleted: restore it first.',
            'fail:LD-3 was merged into LD-4: use LD-4.',
            'fail:No lead has the Lead Number LD-99.',
        ]);
    });

    it('matches by email among live, open leads; no match is "none"; several matches fail', async () => {
        const { db } = fakeDb(
            { lead: [lead('1'), lead('2'), lead('3'), lead('5', { status: 'Converted' })] },
            [
                { email: 'a@x.in', lead: '1' },
                { email: 'b@x.in', lead: '2' },
                { email: 'b@x.in', lead: '3' },
                { email: 'c@x.in', lead: '5' },
            ],
        );
        const out = await resolveMatches(db, rows({ emailAddress: 'A@x.in' }, { emailAddress: 'b@x.in' }, { emailAddress: 'c@x.in' }), { entity: 'leads', by: 'email', user: admin, plural: 'leads' }, newMatchFileState());
        assert.deepEqual(kinds(out), ['one:1', 'fail:Several leads have this Email. Use the Lead Number instead.', 'none:No lead has this Email.']);
    });

    it('matches a mobile in any stored form, and refuses an invalid one', async () => {
        const { db, calls } = fakeDb({ contact: [{ id: 'c1', contactCode: 'CON-1', name: 'Ravi', assignedTo: 'palak', createdBy: 'palak', isDeleted: false, mergedIntoId: null, mobile: '9811234567' }] });
        const out = await resolveMatches(db, rows({ mobile: '+91 98112 34567' }, { mobile: '123' }), { entity: 'contacts', by: 'mobile', user: admin }, newMatchFileState());
        assert.deepEqual(kinds(out), ['one:c1', "fail:Mobile '123' isn't a valid phone number."]);
        assert.equal(calls.length, 1);
    });

    it('refuses converted leads by number, and records the importer cannot open or edit', async () => {
        setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: { leads: { view: 'own', edit: 'own', import: 'all' } } }]);
        const { db } = fakeDb({ lead: [lead('1', { status: 'Converted' }), lead('2', { assignedTo: 'nupur', createdBy: 'nupur' }), lead('3')] });
        const out = await resolveMatches(db, rows({ recordNumber: 'LD-1' }, { recordNumber: 'LD-2' }, { recordNumber: 'LD-3' }), { entity: 'leads', by: 'number', user: own }, newMatchFileState());
        assert.deepEqual(kinds(out), ['fail:LD-1 was converted: update its contact or opportunity instead.', "fail:This Lead Number belongs to a record you can't open.", 'one:3']);
    });

    it('fails a key or record used by an earlier row of the file, across chunks', async () => {
        const { db } = fakeDb({ lead: [lead('1')] }, [{ email: 'a@x.in', lead: '1' }]);
        const state = newMatchFileState();
        await resolveMatches(db, rows({ recordNumber: 'LD-1' }), { entity: 'leads', by: 'number', user: admin }, state);
        const again = await resolveMatches(db, [{ rowNumber: 9, values: { recordNumber: 'ld-1' } }], { entity: 'leads', by: 'number', user: admin }, state);
        assert.deepEqual(kinds(again), ['fail:Same Lead Number as row 2: one row per record.']);
        const byEmail = newMatchFileState();
        byEmail.recordToRow.set('1', 4);
        const other = await resolveMatches(db, rows({ emailAddress: 'a@x.in' }), { entity: 'leads', by: 'email', user: admin }, byEmail);
        assert.deepEqual(kinds(other), ['fail:Row 4 already updates this lead: one row per record.']);
    });

    it('gives blank keys their own kind and refuses keys a module does not offer', async () => {
        const { db } = fakeDb({ lead: [lead('1')] });
        const out = await resolveMatches(db, rows({ recordNumber: 'ld-1' }, { recordNumber: '' }), { entity: 'leads', by: 'number', user: admin }, newMatchFileState());
        assert.deepEqual(kinds(out), ['one:1', 'blank:No Lead Number given.']);
        const refused = await resolveMatches(db, rows({ emailAddress: 'a@x.in' }), { entity: 'quotations', by: 'email', user: admin, plural: 'Quotations' }, newMatchFileState());
        assert.equal([...refused.values()][0].kind, 'fail');
    });
});
