import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import { binModule, BIN_MODULES, inBinWhere, type BinModule } from './recycleBin.modules.js';
import { purgeOnce, type PurgeDeps } from './recycleBin.purge.js';
import { binWhere, toBinItem } from './recycleBin.service.js';
import { recycleBinSettingsSchema } from './recycleBin.setting.js';

/** DAT-06: the recycle bin. */

const leads = binModule('leads') as BinModule;
const tickets = binModule('tickets') as BinModule;

describe('recycle bin rows', () => {
    it('lists deleted records that were not merged away', () => {
        assert.deepEqual(inBinWhere(leads), { isDeleted: true, mergedIntoId: null });
        assert.deepEqual(inBinWhere(tickets), { isDeleted: true });
        assert.equal(BIN_MODULES.length, 11);
    });

    it('searches name, number and second line, and filters by who deleted', () => {
        assert.deepEqual(binWhere(leads, 'asha', 'ravi'), {
            isDeleted: true,
            mergedIntoId: null,
            updatedBy: 'ravi',
            OR: [{ name: { contains: 'asha' } }, { leadCode: { contains: 'asha' } }, { organizationName: { contains: 'asha' } }],
        });
    });

    it('shows who deleted it and when it goes for good', () => {
        const item = toBinItem(leads, { id: 'l1', leadCode: 'LD-7', name: ' ', organizationName: 'Acme', assignedTo: 'asha', updatedBy: 'ravi', deletedAt: new Date('2026-12-01T00:00:00Z') }, 30);
        assert.deepEqual(item, {
            id: 'l1',
            module: 'leads',
            code: 'LD-7',
            name: 'LD-7',
            secondary: 'Acme',
            owner: 'asha',
            deletedAt: '2026-12-01T00:00:00.000Z',
            deletedBy: 'ravi',
            purgeAt: '2026-12-31T00:00:00.000Z',
        });
        assert.equal(toBinItem(leads, { id: 'l1', deletedAt: new Date() }, null).purgeAt, null);
    });

    it('keeps records at least 7 days, or never purges', () => {
        assert.equal(recycleBinSettingsSchema.safeParse({ purgeAfterDays: null }).success, true);
        assert.equal(recycleBinSettingsSchema.safeParse({ purgeAfterDays: 30 }).success, true);
        assert.equal(recycleBinSettingsSchema.safeParse({ purgeAfterDays: 3 }).success, false);
    });
});

describe('recycle bin purge', () => {
    function fakeDeps(days: number | null, blocked = new Set<string>(), survivors: string[] = []) {
        const now = new Date('2026-12-05T00:00:00Z');
        const old = new Date('2026-10-01T00:00:00Z');
        const recent = new Date('2026-12-04T00:00:00Z');
        const tables = new Map<string, Record<string, unknown>[]>(
            BIN_MODULES.map((m) => [m.key, m.key === 'leads' ? [
                { id: 'a', isDeleted: true, mergedIntoId: null, deletedAt: old, name: 'A', leadCode: 'LD-1' },
                { id: 'b', isDeleted: true, mergedIntoId: null, deletedAt: old, name: 'B', leadCode: 'LD-2' },
                { id: 'c', isDeleted: true, mergedIntoId: null, deletedAt: old, name: 'C', leadCode: 'LD-3' },
                { id: 'm', isDeleted: true, mergedIntoId: 'x', deletedAt: old, name: 'M', leadCode: 'LD-4' },
                { id: 'n', isDeleted: true, mergedIntoId: null, deletedAt: recent, name: 'N', leadCode: 'LD-5' },
            ] : []]),
        );
        const delegateFor = (key: string) => ({
            findMany: async ({ where, skip = 0 }: { where: Record<string, unknown>; skip?: number }) => {
                const lt = (where.deletedAt as { lt: Date }).lt;
                return (tables.get(key) ?? [])
                    .filter((r) => r.isDeleted && (!('mergedIntoId' in where) || r.mergedIntoId === null) && (r.deletedAt as Date) < lt)
                    .slice(skip);
            },
            count: async () => 0,
            delete: async () => undefined,
        });
        const db = Object.fromEntries(
            [['lead', 'leads'], ['contact', 'contacts'], ['organization', 'organizations'], ['opportunity', 'opportunities'], ['quotation', 'quotations'], ['product', 'products'], ['ticket', 'tickets'], ['contract', 'contracts'], ['activity', 'activities'], ['partnerCompany', 'partner-companies'], ['referral', 'referrals']].map(([d, k]) => [d, delegateFor(k)]),
        );
        const audits: AuditEntry[] = [];
        const deps: PurgeDeps = {
            db: { ...db, recordMerge: { findMany: async () => survivors.map((survivorId) => ({ survivorId })) } } as unknown as PurgeDeps['db'],
            loadSettings: async () => ({ purgeAfterDays: days }),
            purgeOne: async (module, id, entry) => {
                if (blocked.has(id)) throw new Error('FK');
                const rows = tables.get(module.key) ?? [];
                rows.splice(rows.findIndex((r) => r.id === id), 1);
                audits.push(entry);
            },
            invalidate: async () => undefined,
            claim: async () => true,
            now: () => now,
        };
        return { deps, audits, tables };
    }

    it('does nothing while the setting is Never', async () => {
        const { deps, audits } = fakeDeps(null);
        assert.deepEqual(await purgeOnce(deps), { claimed: false, purged: 0, skipped: 0 });
        assert.equal(audits.length, 0);
    });

    it('purges old deleted records, skips linked ones and merge survivors, keeps recent and merged ones', async () => {
        const { deps, audits, tables } = fakeDeps(30, new Set(['b']), ['c']);
        const result = await purgeOnce(deps);
        assert.deepEqual(result, { claimed: true, purged: 1, skipped: 2 });
        assert.deepEqual(
            tables.get('leads')?.map((r) => r.id),
            ['b', 'c', 'm', 'n'],
        );
        assert.equal(audits[0].action, 'PURGE');
        assert.deepEqual(audits[0].changes, { recycleBin: true, purgeAfterDays: 30, code: 'LD-1', name: 'A', deletedAt: '2026-10-01T00:00:00.000Z', deletedBy: null });
    });
});
