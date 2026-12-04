import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuditEntry } from '../../services/audit.service.js';
import {
    addBatch,
    emptyReport,
    normalizeStoredPhones,
    parsePhoneBackfillArgs,
    PHONE_TABLES,
    phoneVerdict,
    planPhoneBatch,
    SAMPLE_SIZE,
    summaryEntry,
    type PhoneDelegate,
    type PhoneTable,
} from './phoneBackfill.js';

/** DAT-01 PR B: the phone backfill (what it rewrites, lists and audits; the apply loop on in-memory tables). */

type Row = Record<string, unknown> & { id: string; updatedAt: Date };

/**
 * In-memory tables for the backfill's reads and guarded updates. `beforeUpdate` runs before each update (a user's save
 * in between, or a failure).
 */
function phoneDb(tables: Partial<Record<PhoneTable['model'], Row[]>>, beforeUpdate?: (model: PhoneTable['model'], id: string) => void) {
    const updates: { model: string; id: string }[] = [];
    const audits: AuditEntry[] = [];
    const delegate = (model: PhoneTable['model']): PhoneDelegate => ({
        async findMany(args: object) {
            const { where, take } = args as { where: { id?: { gt: string } }; take: number };
            const rows = (tables[model] ?? []).filter((r) => !where.id || r.id > where.id.gt).sort((a, b) => a.id.localeCompare(b.id));
            return rows.slice(0, take).map((r) => ({ ...r }));
        },
        async updateMany(args: object) {
            const { where, data } = args as { where: Record<string, unknown>; data: Record<string, unknown> };
            beforeUpdate?.(model, String(where.id));
            const row = (tables[model] ?? []).find((r) =>
                Object.entries(where).every(([k, v]) => (v instanceof Date ? (r[k] as Date).getTime() === v.getTime() : r[k] === v)),
            );
            if (!row) return { count: 0 };
            Object.assign(row, data);
            updates.push({ model, id: row.id });
            return { count: 1 };
        },
    });
    return { deps: { delegate, writeAudit: async (entry: AuditEntry) => void audits.push(entry) }, updates, audits };
}

const at = (n: number) => new Date(Date.UTC(2026, 0, 1, 0, 0, n));
const changes = (entry: AuditEntry) => entry.changes as Record<string, unknown>;

describe('phone backfill', () => {
    it('rewrites only values that read as a valid number in another form', () => {
        assert.deepEqual(phoneVerdict('9811234567'), { kind: 'rewrite', to: '+919811234567' });
        assert.deepEqual(phoneVerdict('+91 98112-34567'), { kind: 'rewrite', to: '+919811234567' });
        assert.deepEqual(phoneVerdict('09811234567'), { kind: 'rewrite', to: '+919811234567' });
        assert.deepEqual(phoneVerdict('919811234567'), { kind: 'rewrite', to: '+919811234567' });
        assert.deepEqual(phoneVerdict('+919811234567'), { kind: 'unchanged' });
        assert.deepEqual(phoneVerdict('  '), { kind: 'blank' });
        assert.deepEqual(phoneVerdict(null), { kind: 'blank' });
        assert.deepEqual(phoneVerdict('12345'), { kind: 'unparseable' });
        assert.deepEqual(phoneVerdict('call reception'), { kind: 'unparseable' });
    });

    it('plans a batch: each row once with every column to rewrite and the value it must still hold; lists the unparseable', () => {
        const plan = planPhoneBatch(
            [
                { id: 'c1', mobile: '9811234567', officePhone: '+919822222222', phone3: '022 2345', phone4: null, phone5: '0 98333 33333' },
                { id: 'c2', mobile: '+919811234567', officePhone: null, phone3: null, phone4: null, phone5: null },
            ],
            PHONE_TABLES[1].columns,
        );
        assert.deepEqual(plan.rewrites, [{ id: 'c1', data: { mobile: '+919811234567', phone5: '+919833333333' }, expected: { mobile: '9811234567', phone5: '0 98333 33333' } }]);
        assert.deepEqual(plan.unparseable, [{ id: 'c1', column: 'phone3', value: '022 2345' }]);
    });

    it('covers the columns of the spec', () => {
        assert.deepEqual(
            PHONE_TABLES.map((t) => [t.table, t.columns]),
            [
                ['Lead', ['mobile', 'otherPhone']],
                ['Contact', ['mobile', 'officePhone', 'phone3', 'phone4', 'phone5']],
                ['Referral', ['mobile']],
            ],
        );
    });

    it('counts batches, keeps samples short, and audits one MassAction entry per table', () => {
        const report = emptyReport(PHONE_TABLES[0]);
        const rows = Array.from({ length: SAMPLE_SIZE + 5 }, (_, i) => ({ id: `l${i}`, mobile: `98${String(i).padStart(8, '0')}`, otherPhone: 'x' }));
        addBatch(report, rows.length, planPhoneBatch(rows, PHONE_TABLES[0].columns), true);
        assert.equal(report.checked, SAMPLE_SIZE + 5);
        assert.equal(report.rowsToRewrite, SAMPLE_SIZE + 5);
        assert.equal(report.unparseableCount, SAMPLE_SIZE + 5);
        assert.equal(report.unparseable.length, SAMPLE_SIZE);
        assert.equal(report.sample.length, SAMPLE_SIZE);
        const entry = summaryEntry('run-1', { ...report, rewritten: 3, valuesRewritten: 4 });
        assert.equal(entry.entityType, 'MassAction');
        assert.equal(entry.action, 'MASS_ACTION');
        assert.equal(entry.changedBy, 'system');
        assert.deepEqual((entry.changes as Record<string, unknown>).entity, 'leads');
        assert.equal((entry.changes as Record<string, unknown>).rewritten, 3);
        assert.equal((entry.changes as Record<string, unknown>).values, 4);
        assert.equal((entry.changes as Record<string, unknown>).valuesPlanned, report.valuesToRewrite);
        const failed = summaryEntry('run-1', report, new Error('Lock request time out period exceeded.')).changes as Record<string, unknown>;
        assert.deepEqual([failed.outcome, failed.error], ['failed', 'Lock request time out period exceeded.']);
    });

    it('is a dry run unless --apply', () => {
        assert.deepEqual(parsePhoneBackfillArgs([]), { dryRun: true });
        assert.deepEqual(parsePhoneBackfillArgs(['--dry-run']), { dryRun: true });
        assert.deepEqual(parsePhoneBackfillArgs(['--apply']), { dryRun: false });
        assert.throws(() => parsePhoneBackfillArgs(['--apply', '--dry-run']));
    });

    it('apply: skips a row whose updatedAt changed since the read (any save in between wins) and keeps updatedAt on the rest', async () => {
        const tables = {
            lead: [
                { id: 'l1', updatedAt: at(1), mobile: '9811111111', otherPhone: null },
                { id: 'l2', updatedAt: at(2), mobile: '9822222222', otherPhone: '09833333333' },
            ],
        };
        // The lead ageing job rates l1 between the read and its update: only updatedAt changes.
        const { deps, updates, audits } = phoneDb(tables, (_model, id) => {
            if (id === 'l1') tables.lead[0].updatedAt = at(99);
        });
        const run = await normalizeStoredPhones({ dryRun: false, runId: 'run-1' }, deps);
        const leads = run.tables[0];
        assert.equal(leads.changedMeanwhile, 1);
        assert.equal(leads.rewritten, 1);
        assert.deepEqual(updates, [{ model: 'lead', id: 'l2' }]);
        assert.equal(tables.lead[0].mobile, '9811111111');
        assert.deepEqual(tables.lead[1], { id: 'l2', updatedAt: at(2), mobile: '+919822222222', otherPhone: '+919833333333' });
        // The entry counts the values written, not the values planned.
        assert.equal(audits.length, PHONE_TABLES.length);
        assert.equal(changes(audits[0]).values, 2);
        assert.equal(changes(audits[0]).valuesPlanned, 3);
        assert.equal(changes(audits[0]).outcome, 'completed');
        assert.deepEqual(changes(audits[0]).sample, ['l2']);
    });

    it('apply: counts a row whose update fails and goes on', async () => {
        const tables = { contact: [{ id: 'c1', updatedAt: at(1), mobile: '9811111111' }, { id: 'c2', updatedAt: at(2), mobile: '9822222222' }] };
        const { deps, audits } = phoneDb(tables, (_model, id) => {
            if (id === 'c1') throw new Error('Lock request time out period exceeded.');
        });
        const run = await normalizeStoredPhones({ dryRun: false, runId: 'run-2' }, deps);
        const contacts = run.tables[1];
        assert.deepEqual([contacts.rewritten, contacts.failed, contacts.failedIds], [1, 1, ['c1']]);
        assert.equal(tables.contact[1].mobile, '+919822222222');
        assert.equal(changes(audits[1]).failed, 1);
        assert.equal(changes(audits[1]).outcome, 'completed');
    });

    it('apply: a run that stops partway still audits the table it stopped in (failed, with what was rewritten)', async () => {
        const contacts = Array.from({ length: 501 }, (_, i) => ({ id: `c${String(i).padStart(4, '0')}`, updatedAt: at(i), mobile: '9811111111' }));
        const { deps, audits } = phoneDb({ contact: contacts });
        const reads = deps.delegate('contact');
        let calls = 0;
        const failing = {
            ...deps,
            delegate: (model: PhoneTable['model']): PhoneDelegate =>
                model === 'contact'
                    ? {
                          ...reads,
                          findMany: async (args: object) => {
                              if (++calls === 2) throw new Error('Connection lost');
                              return reads.findMany(args);
                          },
                      }
                    : deps.delegate(model),
        };
        await assert.rejects(normalizeStoredPhones({ dryRun: false, runId: 'run-3' }, failing), /Connection lost/);
        // Leads (nothing to do) and the partial Contact entry; Referral never started.
        assert.deepEqual(audits.map((a) => changes(a).entity), ['leads', 'contacts']);
        const partial = changes(audits[1]);
        assert.equal(partial.outcome, 'failed');
        assert.equal(partial.error, 'Connection lost');
        assert.equal(partial.rewritten, 500);
        assert.equal(partial.values, 500);
        assert.equal(audits[1].entityId, 'run-3');
    });

    it('dry run: reads and counts, never writes or audits', async () => {
        const tables = { referral: [{ id: 'r1', updatedAt: at(1), mobile: '9811111111' }] };
        const { deps, updates, audits } = phoneDb(tables);
        const run = await normalizeStoredPhones({ dryRun: true }, deps);
        assert.deepEqual([run.tables[2].rowsToRewrite, run.tables[2].rewritten], [1, 0]);
        assert.deepEqual([updates.length, audits.length], [0, 0]);
    });
});
