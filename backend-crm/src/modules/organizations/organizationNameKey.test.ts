import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import type { AuditEntry } from '../../services/audit.service.js';
import { companyNameKey } from '../duplicates/match/normalise.js';
import { backfillOrganizationNameKeys, NAME_KEY_BATCH, parseNameKeyArgs, planNameKeyBatch, type NameKeyDelegate, type NameKeyRow } from './orgNameKeyBackfill.js';
import { toOrganizationData } from './organization.service.js';
import type { OrganizationWriteInput } from './organization.validator.js';
import { ORG_NAME_KEY_MAX, organizationNameKeys } from './organizationNameKey.js';

/**
 * DAT-02 PR 1: `Organization.nameKey` / `tradeNameKey` (the duplicate finder's "Same company name" groups). Every save
 * writes them through `toOrganizationData`; `npm run orgs:namekeys` fills older rows.
 */

const extras = { parentOrganizationId: null, verification: { verifiedAt: null, verifiedBy: null }, assignedTo: 'asha' };
const input = (fields: Partial<OrganizationWriteInput>) => ({ accountStatus: 'Active', customerType: 'Customer', ...fields }) as OrganizationWriteInput;

describe('organization name keys', () => {
    it('are the duplicate rules\' own company-name keys, null for a blank name', () => {
        assert.deepEqual(organizationNameKeys('ABC Pvt Ltd', 'ABC Traders'), { nameKey: companyNameKey('ABC Pvt Ltd'), tradeNameKey: companyNameKey('ABC Traders') });
        assert.equal(organizationNameKeys('ABC Pvt Ltd', null).nameKey, organizationNameKeys('abc private limited', null).nameKey);
        assert.deepEqual(organizationNameKeys('  ', '   '), { nameKey: null, tradeNameKey: null });
    });

    it('never outgrow their columns, though a key can be longer than its 200-character name', () => {
        const ampersands = 'A&'.repeat(100);
        const techs = 'TECH '.repeat(40).trim();
        assert.ok(companyNameKey(ampersands).length > ORG_NAME_KEY_MAX, 'the uncapped key is longer than the column');
        for (const name of [ampersands, techs, '&'.repeat(200)]) {
            const keys = organizationNameKeys(name, name);
            assert.ok(keys.nameKey!.length <= ORG_NAME_KEY_MAX, `${keys.nameKey!.length}`);
            assert.ok(keys.tradeNameKey!.length <= ORG_NAME_KEY_MAX);
            assert.ok(companyNameKey(name).startsWith(keys.nameKey!), 'the cut keeps the start of the key');
            // The backfill recomputes the same capped key, so it never rewrites (or fails on) these rows.
            assert.deepEqual(organizationNameKeys(name, name), keys);
        }
        // A short name keeps its whole key.
        assert.equal(organizationNameKeys('ABC Pvt Ltd', null).nameKey, companyNameKey('ABC Pvt Ltd'));
    });

    it('toOrganizationData writes both keys with the names they come from (the trade name follows the name until set)', () => {
        const own = toOrganizationData(input({ organizationName: 'ABC Pvt Ltd', tradeName: 'ABC Traders' }), extras);
        assert.equal(own.nameKey, companyNameKey('ABC Pvt Ltd'));
        assert.equal(own.tradeNameKey, companyNameKey('ABC Traders'));
        const followed = toOrganizationData(input({ organizationName: 'ABC Pvt Ltd' }), extras);
        assert.equal(followed.tradeName, 'ABC Pvt Ltd');
        assert.equal(followed.tradeNameKey, companyNameKey('ABC Pvt Ltd'));
    });
});

describe('orgs:namekeys backfill', () => {
    const row = (id: string, organizationName: string, tradeName: string | null, keys: Partial<NameKeyRow> = {}): NameKeyRow => ({
        id,
        organizationName,
        tradeName,
        nameKey: null,
        tradeNameKey: null,
        updatedAt: new Date('2026-11-01T10:00:00Z'),
        ...keys,
    });

    function memoryTable(rows: NameKeyRow[]) {
        const updates: { where: Record<string, unknown>; data: Record<string, unknown> }[] = [];
        const delegate: NameKeyDelegate = {
            async findMany(args: object) {
                const { where, take } = args as { where: { id?: { gt: string } }; take: number };
                return rows
                    .filter((r) => !where.id || r.id > where.id.gt)
                    .sort((a, b) => a.id.localeCompare(b.id))
                    .slice(0, take)
                    .map((r) => ({ ...r }));
            },
            async updateMany(args: object) {
                const { where, data } = args as { where: Record<string, unknown>; data: Record<string, unknown> };
                updates.push({ where, data });
                const target = rows.find((r) => r.id === where.id);
                if (!target || target.organizationName !== where.organizationName || target.tradeName !== where.tradeName || target.updatedAt.getTime() !== (where.updatedAt as Date).getTime()) return { count: 0 };
                Object.assign(target, data);
                return { count: 1 };
            },
        };
        return { delegate, updates };
    }

    it('plans only rows whose stored keys differ from their names', () => {
        const done = organizationNameKeys('Done Ltd', null);
        const plan = planNameKeyBatch([row('a', 'ABC Pvt Ltd', null), row('b', 'Done Ltd', null, done), row('c', 'Stale Ltd', null, { nameKey: 'stale', tradeNameKey: null })]);
        assert.deepEqual(plan.map((p) => p.id), ['a', 'c']);
        assert.deepEqual(plan[0].data, organizationNameKeys('ABC Pvt Ltd', null));
    });

    it('is a dry run unless --apply', () => {
        assert.deepEqual(parseNameKeyArgs([]), { dryRun: true });
        assert.deepEqual(parseNameKeyArgs(['--dry-run']), { dryRun: true });
        assert.deepEqual(parseNameKeyArgs(['--apply']), { dryRun: false });
        assert.throws(() => parseNameKeyArgs(['--apply', '--dry-run']));
    });

    it('dry run: counts in batches of 500, writes and audits nothing', async () => {
        const rows = Array.from({ length: NAME_KEY_BATCH + 3 }, (_, i) => row(`o${String(i).padStart(4, '0')}`, `Org ${i} Pvt Ltd`, null));
        const { delegate, updates } = memoryTable(rows);
        const audits: AuditEntry[] = [];
        const report = await backfillOrganizationNameKeys({ dryRun: true, runId: 'run1' }, { delegate, writeAudit: async (e) => void audits.push(e) });
        assert.deepEqual([report.checked, report.toRewrite, report.rewritten, report.sample.length], [NAME_KEY_BATCH + 3, NAME_KEY_BATCH + 3, 0, 50]);
        assert.equal(updates.length, 0);
        assert.equal(audits.length, 0);
    });

    it('apply: writes the keys, keeps updatedAt, skips rows saved meanwhile, and writes one audit entry', async () => {
        const rows = [row('a', 'ABC Pvt Ltd', 'ABC Traders'), row('b', 'Busy Ltd', null), row('c', 'Done Ltd', null, organizationNameKeys('Done Ltd', null))];
        const { delegate, updates } = memoryTable(rows);
        // `b` is saved by a user between the read and the write.
        const realUpdate = delegate.updateMany.bind(delegate);
        delegate.updateMany = async (args: object) => {
            const target = rows.find((r) => r.id === 'b')!;
            target.updatedAt = new Date('2026-12-04T10:00:00Z');
            return realUpdate(args);
        };
        const audits: AuditEntry[] = [];
        const report = await backfillOrganizationNameKeys({ dryRun: false, runId: 'run2' }, { delegate, writeAudit: async (e) => void audits.push(e) });
        assert.deepEqual([report.checked, report.toRewrite, report.rewritten, report.changedMeanwhile, report.failed], [3, 2, 1, 1, 0]);
        assert.deepEqual({ nameKey: rows[0].nameKey, tradeNameKey: rows[0].tradeNameKey }, organizationNameKeys('ABC Pvt Ltd', 'ABC Traders'));
        assert.deepEqual(updates[0].data.updatedAt, new Date('2026-11-01T10:00:00Z'));
        assert.equal(audits.length, 1);
        assert.deepEqual([audits[0].entityType, audits[0].action, audits[0].entityId, audits[0].changedBy], ['MassAction', 'MASS_ACTION', 'run2', 'system']);
        assert.equal((audits[0].changes as Record<string, unknown>).rewritten, 1);
        // Running again changes nothing (b is still to fill: its save in this fake didn't write keys).
        const again = await backfillOrganizationNameKeys({ dryRun: false, runId: 'run3' }, { delegate: memoryTable(rows).delegate, writeAudit: async () => undefined });
        assert.deepEqual([again.toRewrite, again.rewritten], [1, 1]);
        assert.equal(planNameKeyBatch(rows).length, 0);
    });
});

// ── Static check: every write that can change a name builds its data with toOrganizationData ──────────────────

const SRC = fileURLToPath(new URL('../../', import.meta.url));
const ROOT = path.resolve(SRC, '..');

function sourceFiles(dir: string): string[] {
    return readdirSync(dir).flatMap((name) => {
        const full = path.join(dir, name);
        if (statSync(full).isDirectory()) return name === 'generated' || name === 'node_modules' ? [] : sourceFiles(full);
        return name.endsWith('.ts') && !name.endsWith('.test.ts') && !full.includes(`${path.sep}testing${path.sep}`) ? [full] : [];
    });
}

/** The text between the `(` at `open` and its matching `)`. */
function argumentOf(text: string, open: number): string {
    let depth = 0;
    for (let i = open; i < text.length; i++) {
        if (text[i] === '(') depth++;
        else if (text[i] === ')' && --depth === 0) return text.slice(open + 1, i);
    }
    return text.slice(open + 1);
}

/** Data helpers that never carry a name (soft delete, restore), spread or as the whole `data`. */
const NAMELESS_SPREAD = /\.\.\.(softDeleteData|restoreData)\([^)]*\)/g;
const NAMELESS_DATA = /\b(softDeleteData|restoreData)\([^)]*\)/g;

describe('organization name keys: static caller check', () => {
    it('every organization create / createMany / update / updateMany / upsert that can change a name goes through toOrganizationData', () => {
        const files = [...sourceFiles(SRC), ...sourceFiles(path.join(ROOT, 'scripts')), path.join(ROOT, 'prisma', 'seed.ts')];
        const calls: string[] = [];
        for (const file of files) {
            let text: string;
            try {
                text = readFileSync(file, 'utf8');
            } catch {
                continue;
            }
            for (const m of text.matchAll(/\.organization\.(create|createMany|update|updateMany|upsert)\(/g)) {
                const at = m.index! + m[0].length - 1;
                const arg = argumentOf(text, at);
                const where = `${path.relative(ROOT, file)}:${text.slice(0, at).split('\n').length}`;
                calls.push(where);
                if (arg.includes('toOrganizationData(')) continue;
                let rest = arg.replace(NAMELESS_SPREAD, '').replace(NAMELESS_DATA, '{}');
                // Array literals (`[...a, ...b]` inside a JSON column) are values, not data keys.
                for (let prev = ''; prev !== rest; ) [prev, rest] = [rest, rest.replace(/\[[^[\]]*\]/g, '[]')];
                assert.equal(/\.\.\./.test(rest), false, `${where}: spreads data that may hold a name; build it with toOrganizationData`);
                assert.equal(/\b(organizationName|tradeName|nameKey|tradeNameKey)\s*:/.test(rest), false, `${where}: writes a name or key without toOrganizationData`);
                // `data` built elsewhere (a variable, `row.data`): the code just before the call must build it with toOrganizationData.
                const literal = /\bdata\s*:\s*\{/.test(rest);
                if (!literal && /\bdata\b/.test(rest)) {
                    const before = text.slice(0, at).split('\n').slice(-60).join('\n');
                    assert.ok(before.includes('toOrganizationData('), `${where}: data built elsewhere; build it with toOrganizationData`);
                }
            }
        }
        // The check found the known writers (create, update, import), so it is looking in the right place.
        assert.ok(calls.some((c) => c.startsWith(path.join('src', 'modules', 'organizations', 'organization.import.ts'))), calls.join('\n'));
        assert.ok(calls.filter((c) => c.startsWith(path.join('src', 'modules', 'organizations', 'organization.service.ts'))).length >= 4, calls.join('\n'));
    });

    it('only the name key helper and the backfill write the keys', () => {
        const writers = sourceFiles(SRC)
            .filter((file) => /\b(nameKey|tradeNameKey)\s*:\s*(?!string|true)/.test(readFileSync(file, 'utf8')))
            .map((file) => path.relative(SRC, file))
            .sort();
        assert.deepEqual(writers, [path.join('modules', 'organizations', 'orgNameKeyBackfill.ts'), path.join('modules', 'organizations', 'organizationNameKey.ts')].sort());
    });
});
