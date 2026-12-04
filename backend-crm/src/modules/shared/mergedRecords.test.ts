import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { contactService } from '../contacts/contact.service.js';
import { organizationService } from '../organizations/organization.service.js';
import { assertRestorableRow, RESTORE_SELECT } from './mergedRecords.js';

/**
 * DAT-02 PR 1: a lead, contact or organization merged into another (`mergedIntoId`) never comes back through a plain
 * restore (Admin › Audit Log Restore, the future recycle bin): 409 RECORD_MERGED_USE_UNDO. Only the merge's undo may.
 */

const admin: AuthUser = { id: 1, username: 'root', role: 'Super Admin' };

const isMergedRefusal = (code: string | null) => (err: unknown) => {
    assert.ok(err instanceof HttpError);
    assert.equal(err.statusCode, 409);
    assert.equal(err.code, 'RECORD_MERGED_USE_UNDO');
    assert.equal(err.message, `This record was merged ${code ? `into ${code}` : 'into another record'}. Undo the merge instead.`);
    return true;
};

/** A transaction client whose `model` holds `rows` by id; `update` calls are recorded. */
function fakeTx(model: 'lead' | 'contact' | 'organization', rows: Record<string, Record<string, unknown>>) {
    const updates: unknown[] = [];
    const delegate = {
        async findUnique(args: { where: { id: string }; select?: Record<string, boolean> }) {
            const row = rows[args.where.id];
            if (!row) return null;
            return args.select ? Object.fromEntries(Object.keys(args.select).map((k) => [k, row[k] ?? null])) : { ...row };
        },
        async update(args: unknown) {
            updates.push(args);
            return {};
        },
    };
    const tx = { [model]: delegate, $queryRaw: async () => [{ result: 0 }] } as unknown as TransactionClient;
    return { tx, updates };
}

describe('assertRestorableRow', () => {
    it('404 without a row, 409 when it is not deleted, the row when it is a plain deleted record', async () => {
        const { tx } = fakeTx('lead', {});
        await assert.rejects(assertRestorableRow(tx, 'lead', null, 'Lead'), (err: unknown) => err instanceof HttpError && err.statusCode === 404);
        await assert.rejects(assertRestorableRow(tx, 'lead', { isDeleted: false, mergedIntoId: null }, 'Lead'), (err: unknown) => err instanceof HttpError && err.statusCode === 409 && err.code !== 'RECORD_MERGED_USE_UNDO');
        assert.deepEqual(await assertRestorableRow(tx, 'lead', { isDeleted: true, mergedIntoId: null }, 'Lead'), { isDeleted: true, mergedIntoId: null });
    });

    it("409 RECORD_MERGED_USE_UNDO for a merged record, naming the survivor's code", async () => {
        const leads = fakeTx('lead', { s1: { leadCode: 'LD-0007' } });
        await assert.rejects(assertRestorableRow(leads.tx, 'lead', { isDeleted: true, mergedIntoId: 's1' }, 'Lead'), isMergedRefusal('LD-0007'));
        const contacts = fakeTx('contact', { s2: { contactCode: 'CON-0003' } });
        await assert.rejects(assertRestorableRow(contacts.tx, 'contact', { isDeleted: true, mergedIntoId: 's2' }, 'Contact'), isMergedRefusal('CON-0003'));
        const orgs = fakeTx('organization', { s3: { accountCode: 'ORG-0009' } });
        await assert.rejects(assertRestorableRow(orgs.tx, 'organization', { isDeleted: true, mergedIntoId: 's3' }, 'Organization'), isMergedRefusal('ORG-0009'));
        // A survivor that is gone (hard-deleted) still refuses, without a code.
        await assert.rejects(assertRestorableRow(orgs.tx, 'organization', { isDeleted: true, mergedIntoId: 'gone' }, 'Organization'), isMergedRefusal(null));
    });
});

describe('restore of a merged record', () => {
    const real = new Map<string, unknown>();
    function stub(name: string, fake: unknown) {
        const client = prisma as unknown as Record<string, unknown>;
        if (!real.has(name)) real.set(name, client[name]);
        Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
    }
    afterEach(() => {
        for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
        real.clear();
        mock.restoreAll();
    });

    for (const [label, model, restore, code] of [
        ['contacts', 'contact', (id: string) => contactService.restore(id, admin, '41'), 'contactCode'],
        ['organizations', 'organization', (id: string) => organizationService.restore(id, admin, '41'), 'accountCode'],
    ] as const) {
        it(`${label}: 409 RECORD_MERGED_USE_UNDO before any duplicate check or write`, async () => {
            const { tx, updates } = fakeTx(model, { m1: { isDeleted: true, mergedIntoId: 's1' }, s1: { [code]: 'X-0001' } });
            stub('$transaction', async (fn: (tx: TransactionClient) => Promise<unknown>) => fn(tx));
            const audit = mock.method(auditService, 'record', async () => undefined);
            await assert.rejects(restore('m1'), isMergedRefusal('X-0001'));
            assert.equal(updates.length, 0);
            assert.equal(audit.mock.callCount(), 0);
        });
    }

    it('every merge module reads mergedIntoId and refuses a merged row before its duplicate check (leads, contacts, organizations)', () => {
        for (const file of ['../leads/lead.service.ts', '../contacts/contact.service.ts', '../organizations/organization.service.ts']) {
            const source = readFileSync(fileURLToPath(new URL(file, import.meta.url)), 'utf8');
            const body = source.slice(source.indexOf('async restore('));
            const guard = body.indexOf('assertRestorableRow(');
            assert.ok(guard > 0, `${file}: restore() calls assertRestorableRow`);
            assert.ok(body.slice(guard, guard + 200).includes('RESTORE_SELECT'), `${file}: reads RESTORE_SELECT`);
            assert.ok(guard < body.indexOf('enforceDuplicateRules('), `${file}: guard before the duplicate check`);
        }
        assert.deepEqual(RESTORE_SELECT, { isDeleted: true, mergedIntoId: true });
    });
});
