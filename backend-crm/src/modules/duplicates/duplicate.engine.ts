import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { PERMISSION_MODULE_BY_KEY } from '../roles/permissions.js';
import { canAccessRecord, canDo } from '../shared/accessControl.js';
import { gstinRegistrationSql } from '../shared/registrationType.js';
import { acquireLocks } from '../shared/transactions.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import { allowedTargetFields, FIELD_CATALOG, valueKindOf } from './core/catalog.js';
import type { DuplicateRule, DupModule } from './core/rules.js';
import { ackCoverage, matchRef } from './duplicateAck.js';
import { prismaCandidateSource, type CandidateRequest, type CandidateRow, type CandidateSource } from './duplicate.candidates.js';
import { duplicateError, matchContext, toAckEntries } from './duplicate.errors.js';
import { conversionLinksOf, loadRecordValues, subjectValues, type ConversionLinks } from './duplicate.fields.js';
import type { AckEntry, DuplicateHit } from './duplicate.types.js';
import { currentDuplicatePolicy, reportAcknowledged, type ResolvedPolicy } from './duplicatePolicy.js';
import { loadDuplicateRules } from './duplicateRules.setting.js';
import { decide } from './match/decide.js';
import { lockKeysFor, ruleValues, valueLockKeys, type NormalisedValue } from './match/normalise.js';
import { MODULE_TABLES, sqlLiteral, valueKeySql, valueSourceSql } from './match/valueSql.js';

import { permissionModuleOf } from './duplicate.types.js';
export type { AckEntry, DuplicateHit } from './duplicate.types.js';
export { DuplicateError, isDuplicateError } from './duplicate.errors.js';

/**
 * Duplicate rules engine (DAT-01, Jira CRM-258; docs/system-design.md §3.11). Every create, update and restore of a
 * lead, contact, organization, referral or product calls `enforceDuplicateRules` inside its write
 * transaction, after the code counter (lock order: code counter → duplicate locks → record writes):
 *
 *   1. load the rules (fail closed: a read error rolls the write back),
 *   2. plan which rules and values run (create: all; update: by `onUpdate`; restore: every block / warn rule),
 *   3. lock every planned block / warn value (`dup:<space>:<key>`, one sorted round trip; never fuzzy),
 *   4. find the matches (≤ 6 per rule), 5. decide (block wins; a warn passes when acknowledged or the channel's policy
 *   accepts it), 6. throw a 409 `DuplicateError`, or return the acknowledged matches for the caller's own audit entry.
 *
 * The import's bulk save runs the same steps 2 to 6 for a whole chunk with one read per rule and target
 * (`findDuplicatesBatch`, duplicate.batch.ts).
 *
 * `findDuplicates` is the read-only half (POST /api/duplicates/check, the admin test panel, the legacy check endpoints).
 */

type Db = TransactionClient | typeof prisma;

export interface DuplicateSubject {
    module: DupModule;
    trigger: 'create' | 'update' | 'restore' | 'check';
    /** Update / restore / a check while editing. */
    recordId?: string;
    /** The saved values (an input, a DTO or a row). Omitted on restore: the stored values are read. */
    values?: Record<string, unknown>;
    /** Update: the record before the change (its DTO). A check with a `recordId` reads it when not given. */
    previous?: Record<string, unknown>;
}

export interface FindOptions {
    /** The module's rules to use instead of the stored ones (the admin test panel's draft). */
    rules?: DuplicateRule[];
    /** Also run `allow` rules (the as-you-type check). */
    includeAllow?: boolean;
    source?: CandidateSource;
}

/** Matches kept per rule, over all its values and targets. A 409 lists 5 and reports the rest in `moreCount`. */
export const MAX_HITS_PER_RULE = 6;

export interface PlannedRule {
    rule: DuplicateRule;
    values: NormalisedValue[];
}

export interface ResolvedSubject {
    values: Record<string, unknown>;
    previous?: Record<string, unknown>;
    exclude: { module: DupModule; id: string }[];
}

const effectiveTrigger = (subject: DuplicateSubject): 'create' | 'update' | 'restore' =>
    subject.trigger === 'check' ? (subject.recordId ? 'update' : 'create') : subject.trigger;

/** Comparison form of a key: edits of case alone (or a re-ordered email list) aren't changes. */
const cmp = (key: string) => key.toLowerCase();

/**
 * Which rules run, and on which values. Enabled rules only (`allow` only with `includeAllow`). Create: every rule, all
 * values. Update: `never` skipped; `whenChanged` (and `always` under `changedOnly`) only values not in `previous`
 * (compared normalised); `always` all values. Restore: every block / warn rule, all values. Pure.
 */
export function planRules(
    rules: readonly DuplicateRule[],
    subject: Pick<DuplicateSubject, 'trigger' | 'recordId'>,
    policy: Pick<ResolvedPolicy, 'updateMode'>,
    values: Record<string, unknown>,
    previous: Record<string, unknown> | undefined,
    includeAllow = false,
): PlannedRule[] {
    const trigger = effectiveTrigger(subject as DuplicateSubject);
    const planned: PlannedRule[] = [];
    for (const rule of rules) {
        if (!rule.enabled) continue;
        if (rule.action === 'allow' && (!includeAllow || trigger === 'restore')) continue;
        let current = ruleValues(rule, values[rule.field]);
        if (trigger === 'update') {
            if (rule.onUpdate === 'never') continue;
            const onlyChanged = rule.onUpdate === 'whenChanged' || policy.updateMode === 'changedOnly';
            if (onlyChanged && previous) {
                const before = new Set(ruleValues(rule, previous[rule.field]).map((v) => cmp(v.key)));
                current = current.filter((v) => !before.has(cmp(v.key)));
            }
        }
        if (current.length > 0) planned.push({ rule, values: current });
    }
    return planned;
}

/** The planned values' lock keys: block and warn rules only, never fuzzy. */
export function plannedLockKeys(plan: readonly PlannedRule[]): string[] {
    return plan
        .filter((p) => p.rule.action !== 'allow' && p.rule.method !== 'fuzzyName')
        .flatMap((p) => (p.rule.method === 'value' ? valueLockKeys(p.rule.field, p.values) : lockKeysFor(p.rule, p.values.map((v) => v.value))))
        .sort();
}

/** Whether `user` may open a matched record: its module's View scope (owned modules), or the View permission. */
function canSee(user: AuthUser, row: CandidateRow): boolean {
    const module = permissionModuleOf(row.module);
    return PERMISSION_MODULE_BY_KEY[module].owned
        ? canAccessRecord(user, { assignedTo: row.assignedTo, createdBy: row.createdBy }, module, 'view')
        : canDo(user, module, 'view');
}

const STRENGTH = { block: 3, warn: 2, allow: 1 } as const;

function toHit(rule: DuplicateRule, subjectModule: DupModule, row: CandidateRow, user: AuthUser): DuplicateHit {
    return {
        rule,
        subjectModule,
        field: rule.field,
        value: row.input.value,
        key: row.input.key,
        target: row,
        matchKind: row.matchKind,
        ...(row.score !== undefined ? { score: row.score } : {}),
        visible: canSee(user, row),
        ref: matchRef(rule.id, row.module, row.id, row.input.key),
    };
}

/**
 * The candidate reads of one rule, in the rule's target order (without `limit`): each target's fields narrowed to the
 * ones its value kind can compare with; targets left with none are skipped.
 */
export function ruleRequests(rule: DuplicateRule, subjectModule: DupModule, values: NormalisedValue[], exclude: ResolvedSubject['exclude']): Omit<CandidateRequest, 'limit'>[] {
    // A "Same value" rule's field comes from the form (its `fieldSpec`, set when the rules are compiled).
    const fieldDef = rule.method === 'value' ? (rule.fieldSpec ? { kind: 'value' as const, label: rule.fieldSpec.label, methods: ['value' as const] } : undefined) : FIELD_CATALOG[subjectModule][rule.field];
    if (!fieldDef) return [];
    const kind = valueKindOf(rule.method, fieldDef.kind);
    return rule.targets.flatMap((target) => {
        const allowed = allowedTargetFields(subjectModule, rule.field, fieldDef, rule.method, target.module);
        const fields = target.fields.filter((f) => allowed.includes(f));
        if (fields.length === 0) return [];
        return [{ method: rule.method, kind, target: { ...target, fields }, values, exclude, ...(rule.fieldSpec ? { spec: rule.fieldSpec } : {}) }];
    });
}

/** Runs a plan: ≤ 6 matches per rule (targets in the rule's order), then one match per field and record (strongest rule). */
export async function runPlan(source: CandidateSource, plan: readonly PlannedRule[], subjectModule: DupModule, exclude: ResolvedSubject['exclude'], user: AuthUser): Promise<DuplicateHit[]> {
    const hits: DuplicateHit[] = [];
    for (const { rule, values } of plan) {
        let found = 0;
        for (const request of ruleRequests(rule, subjectModule, values, exclude)) {
            if (found >= MAX_HITS_PER_RULE) break;
            const rows = await source.find({ ...request, limit: MAX_HITS_PER_RULE - found });
            for (const row of rows.slice(0, MAX_HITS_PER_RULE - found)) {
                found++;
                hits.push(toHit(rule, subjectModule, row, user));
            }
        }
    }
    // Several rules on one field matching one record (the legal-name floor and the company-name rule): keep the strongest.
    const best = new Map<string, DuplicateHit>();
    for (const hit of hits) {
        const id = `${hit.field}|${hit.target.module}|${hit.target.id}`;
        const kept = best.get(id);
        if (!kept || STRENGTH[hit.rule.action] > STRENGTH[kept.rule.action]) best.set(id, hit);
    }
    const keep = new Set(best.values());
    return hits.filter((h) => keep.has(h));
}

/** The values, previous values and exclusions of a subject (reads the stored record on restore and on a check while editing). */
export async function resolveSubject(db: Db, subject: DuplicateSubject, policy: ResolvedPolicy): Promise<ResolvedSubject> {
    const exclude = [...policy.exclude];
    if (subject.recordId) exclude.push({ module: subject.module, id: subject.recordId });
    let values: Record<string, unknown>;
    let previous: Record<string, unknown> | undefined;
    const links: ConversionLinks[] = [];
    if (subject.values) {
        values = subjectValues(subject.module, subject.values);
        links.push(conversionLinksOf(subject.values));
    } else {
        if (!subject.recordId) throw new Error('A duplicate check needs the values or the record id.');
        const stored = await loadRecordValues(db, subject.module, subject.recordId);
        values = stored?.values ?? {};
        if (stored) links.push(stored.links);
    }
    if (subject.previous) {
        previous = subjectValues(subject.module, subject.previous);
        links.push(conversionLinksOf(subject.previous));
    } else if (subject.trigger === 'check' && subject.recordId) {
        const stored = await loadRecordValues(db, subject.module, subject.recordId);
        previous = stored?.values;
        if (stored) links.push(stored.links);
    }
    // A Converted lead's own contact and organization are never its duplicates.
    if (subject.module === 'leads') {
        for (const link of links) {
            if (link.convertedContactId) exclude.push({ module: 'contacts', id: link.convertedContactId });
            if (link.convertedOrganizationId) exclude.push({ module: 'organizations', id: link.convertedOrganizationId });
        }
    }
    return { values, previous, exclude };
}

/**
 * The matches of a record (read-only, no locks): what the save would find. Allow rules only with `includeAllow`.
 * Runs under the current duplicate policy (its exclusions and `updateMode`).
 */
export async function findDuplicates(db: Db, subject: DuplicateSubject, user: AuthUser, opts: FindOptions = {}): Promise<DuplicateHit[]> {
    const rules = opts.rules ?? (await loadDuplicateRules(db)).modules[subject.module];
    const policy = currentDuplicatePolicy();
    const resolved = await resolveSubject(db, subject, policy);
    const plan = planRules(rules, subject, policy, resolved.values, resolved.previous, opts.includeAllow);
    return runPlan(opts.source ?? prismaCandidateSource(db), plan, subject.module, resolved.exclude, user);
}

/** Tests: run `enforceDuplicateRules` with these rules and candidate source instead of the stored rules and Prisma. */
export interface EnforceTestHooks {
    rules?: DuplicateRule[];
    source?: CandidateSource;
}

/**
 * Applies the rules to a save, inside its transaction. Callers already hold the code counter lock (creates) or the
 * record lock (updates, restores). Throws 409 `DuplicateError` (DUPLICATE_RECORD / DUPLICATE_WARNING); otherwise
 * returns the warn matches the save goes ahead with, which the caller merges into its own audit entry as
 * `_duplicatesAcknowledged`.
 */
export async function enforceDuplicateRules(tx: TransactionClient, subject: DuplicateSubject, user: AuthUser, hooks: EnforceTestHooks = {}): Promise<{ acknowledged: AckEntry[] }> {
    const rules = hooks.rules ?? (await loadDuplicateRules(tx)).modules[subject.module];
    return enforceWith(tx, subject, user, rules, hooks.source ?? prismaCandidateSource(tx), true);
}

/**
 * Steps 2 to 6 of `enforceDuplicateRules` with given rules and candidate source. `lock` false: the caller already holds
 * the planned values' locks (the import's bulk save takes a whole chunk's in one call, `findDuplicatesBatch`).
 */
export async function enforceWith(
    tx: TransactionClient,
    subject: DuplicateSubject,
    user: AuthUser,
    rules: readonly DuplicateRule[],
    source: CandidateSource,
    lock: boolean,
): Promise<{ acknowledged: AckEntry[] }> {
    const policy = currentDuplicatePolicy();
    const resolved = await resolveSubject(tx, subject, policy);
    const plan = planRules(rules, subject, policy, resolved.values, resolved.previous);
    if (plan.length === 0) return { acknowledged: [] };
    if (lock) await acquireLocks(tx, plannedLockKeys(plan));
    const hits = await runPlan(source, plan, subject.module, resolved.exclude, user);
    if (hits.length === 0) return { acknowledged: [] };
    const ack = { userId: user.id, module: subject.module, recordId: subject.recordId ?? null };
    const covered = ackCoverage(policy.tokens, ack);
    const decision = decide(hits, policy, (hit) => covered.has(hit.ref));
    if (decision.blocks.length > 0 || decision.unackedWarns.length > 0) throw await duplicateError(tx, hits, decision, ack);
    if (decision.acknowledged.length === 0) return { acknowledged: [] };
    const { shown } = await matchContext(tx, []);
    const acknowledged = toAckEntries(decision.acknowledged, shown);
    reportAcknowledged(acknowledged);
    return { acknowledged };
}


// ── Group scan (DAT-02 duplicate finder) ─────────────────────────────────────

/** The columns a scan may group on, per module. Every identifier in the scan SQL comes from these fixed maps. */
const GROUPABLE_COLUMNS: Partial<Record<DupModule, { table: string; columns: Record<string, string> }>> = {
    leads: { table: 'Lead', columns: { mobile: 'mobile', otherPhone: 'otherPhone', gstNumber: 'gstNumber', name: 'name' } },
    contacts: { table: 'Contact', columns: { mobile: 'mobile', officePhone: 'officePhone', name: 'name' } },
    organizations: { table: 'Organization', columns: { organizationName: 'organizationName', tradeName: 'tradeName', gstNumber: 'gstNumber', panNumber: 'panNumber' } },
    referrals: { table: 'Referral', columns: { mobile: 'mobile', name: 'name' } },
    products: { table: 'Product', columns: { productName: 'productName', hsnCode: 'hsnCode', manufacturer: 'manufacturer' } },
};

const EMAIL_OWNER_COLUMN: Partial<Record<DupModule, { column: string; table: string }>> = {
    leads: { column: 'leadId', table: 'Lead' },
    contacts: { column: 'contactId', table: 'Contact' },
    organizations: { column: 'organizationId', table: 'Organization' },
    referrals: { column: 'referralId', table: 'Referral' },
};

/** "Same company name" groups read the stored keys (`companyNameKey`), per target column. */
const COMPANY_KEY_COLUMNS: Record<string, string> = { organizationName: 'nameKey', tradeName: 'tradeNameKey' };

/** Modules without an owner column (products) select NULL in its place. */
const OWNERLESS: ReadonlySet<DupModule> = new Set(['products']);

/** At most this many groups per scan page (the finder asks for ≤ 50). */
export const SCAN_MAX_LIMIT = 200;
/** A group lists at most this many members; a bigger group is "oversized" (no merge, "Ignore this value"). */
export const GROUP_MEMBER_CAP = 50;

export const SCAN_UNSUPPORTED = {
    fuzzyName: 'Similar names are only checked when a record is saved; they are not grouped here',
    uniqueName: 'Names are unique',
    noColumns: "This rule doesn't compare records of the same module",
} as const;

/** How a rule's groups are read: the SQL sources (one per key column) whose rows are `(id, owner columns, createdAt, k)`. */
export type ScanPlan = { supported: true; sources: string[]; union: 'UNION' | 'UNION ALL' } | { supported: false; reason: string };

/**
 * The SQL sources of a rule's groups within `module` (pure). The key columns are the rule's **same-module** target
 * columns (a lead's Other Phone groups with another lead's Mobile), mapped through the fixed maps above (unknown columns
 * are skipped). Only live rows, whatever the target scope (merged records are deleted, so never listed); leads under an
 * `open` target scope also leave out Converted leads; an organization's
 * GSTIN counts only for a GST registration type (as `subjectValues` compares it). Company names group on the stored
 * `nameKey` / `tradeNameKey`; similar names don't group at all.
 */
export function scanPlan(module: DupModule, rule: Pick<DuplicateRule, 'method' | 'targets' | 'field' | 'fieldSpec'>): ScanPlan {
    if (rule.method === 'fuzzyName') return { supported: false, reason: SCAN_UNSUPPORTED.fuzzyName };
    const target = rule.targets.find((t) => t.module === module);
    if (!target) return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
    const owner = (alias: string) =>
        OWNERLESS.has(module)
            ? `${alias}.[id] AS [id], CAST(NULL AS NVARCHAR(50)) AS [assignedTo], ${alias}.[createdBy] AS [createdBy], ${alias}.[createdAt] AS [createdAt]`
            : `${alias}.[id] AS [id], ${alias}.[assignedTo] AS [assignedTo], ${alias}.[createdBy] AS [createdBy], ${alias}.[createdAt] AS [createdAt]`;
    const leadOpen = module === 'leads' && target.scope === 'open' ? ` AND o.[status] <> ${sqlLiteral(CONVERTED_STATUS)}` : '';
    // Live records only, whatever the target scope: a deleted record can't be merged, and a merged one is deleted too.
    const where = (...parts: string[]) => `WHERE ${['o.[isDeleted] = 0', ...parts].join(' AND ')}${leadOpen}`;

    if (rule.method === 'value') {
        // "Same value" (CRM-462): the field's match key, as the save check makes it (`valueKeySql`).
        const source = rule.fieldSpec && target.fields.includes(rule.field) ? valueSourceSql(module, rule.field, rule.fieldSpec, 'o') : null;
        if (!rule.fieldSpec || !source) return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
        const key = valueKeySql(source, rule.fieldSpec.valueType);
        return {
            supported: true,
            union: 'UNION ALL',
            sources: [`SELECT x.* FROM (SELECT ${owner('o')}, ${key} AS [k] FROM [dbo].[${MODULE_TABLES[module]}] o ${where()}) AS x WHERE x.[k] IS NOT NULL AND x.[k] <> N''`],
        };
    }
    if (rule.method === 'email') {
        const emails = EMAIL_OWNER_COLUMN[module];
        if (!emails) return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
        return {
            supported: true,
            union: 'UNION ALL',
            sources: [
                `SELECT ${owner('o')}, e.[email] AS [k] FROM [dbo].[EntityEmail] e JOIN [dbo].[${emails.table}] o ON o.[id] = e.[${emails.column}] ${where('e.[email] IS NOT NULL')}`,
            ],
        };
    }
    const table = GROUPABLE_COLUMNS[module];
    if (!table) return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
    if (rule.method === 'companyName') {
        if (module !== 'organizations') return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
        const keys = [...new Set(target.fields.map((f) => COMPANY_KEY_COLUMNS[f]).filter(Boolean))];
        if (keys.length === 0) return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
        return {
            supported: true,
            union: 'UNION',
            sources: keys.map((key) => `SELECT ${owner('o')}, o.[${key}] AS [k] FROM [dbo].[${table.table}] o ${where(`o.[${key}] IS NOT NULL`, `o.[${key}] <> N''`)}`),
        };
    }
    const columns = [...new Set(target.fields.map((f) => table.columns[f]).filter(Boolean))];
    if (columns.length === 0) return { supported: false, reason: SCAN_UNSUPPORTED.noColumns };
    // An exact rule on the legal name alone never groups: a filtered unique index keeps live names unique.
    if (module === 'organizations' && rule.method === 'exact' && columns.length === 1 && columns[0] === 'organizationName') {
        return { supported: false, reason: SCAN_UNSUPPORTED.uniqueName };
    }
    const gate = (column: string) => (module === 'organizations' && column === 'gstNumber' ? [gstinRegistrationSql('o.[registrationType]')] : []);
    return {
        supported: true,
        union: 'UNION ALL',
        sources: columns.map(
            (column) =>
                `SELECT ${owner('o')}, LTRIM(RTRIM(o.[${column}])) AS [k] FROM [dbo].[${table.table}] o ${where(`o.[${column}] IS NOT NULL`, `LTRIM(RTRIM(o.[${column}])) <> N''`, ...gate(column))}`,
        ),
    };
}

/** `(assignedTo IN (@Pa…) OR createdBy IN (@Pa…))` on `src`, the owner list starting at parameter `first`. */
function ownerPredicate(first: number, count: number): string {
    const list = Array.from({ length: count }, (_, i) => `@P${first + i}`).join(', ');
    return `(src.[assignedTo] IN (${list}) OR src.[createdBy] IN (${list}))`;
}

const withSources = (plan: Extract<ScanPlan, { supported: true }>) => `WITH src AS (\n${plan.sources.join(`\n${plan.union}\n`)}\n)`;

export interface ScanQueryOptions {
    /** Groups after this key (exclusive). */
    after: string;
    /** Rows wanted (the query reads one more to know whether there is a next page). */
    take: number;
    /**
     * `filter` (an owner-scoped view; unused since the finder became admin-only): only groups with ≥ 2 members owned
     * or created by `owners`, and `n` counts those members only. `count` (the admin view): every group, plus `v` = the
     * members owned or created by `owners`. Omitted: every group, no `v` (the caller sees every record).
     */
    scope?: { kind: 'filter' | 'count'; owners: string[] };
    /** Leave out keys an admin chose to ignore for this rule (`DuplicateDismissal` kind `value`). */
    dismissed?: { module: string; ruleId: string };
}

/** The SQL and parameters of one scan page (pure): `k`, `n` (distinct records), and with a `count` scope `v`. */
export function buildScanQuery(plan: Extract<ScanPlan, { supported: true }>, opts: ScanQueryOptions): { sql: string; params: unknown[] } {
    const params: unknown[] = [opts.after];
    const all = 'COUNT(DISTINCT src.[id])';
    let n = all;
    let having = `${all} > 1`;
    let visible = '';
    if (opts.scope) {
        const scoped = opts.scope.owners.length > 0 ? `COUNT(DISTINCT CASE WHEN ${ownerPredicate(2, opts.scope.owners.length)} THEN src.[id] END)` : '0';
        params.push(...opts.scope.owners);
        if (opts.scope.kind === 'filter') {
            // HAVING, not WHERE: a group counts only accessible members, and needs two of them.
            n = scoped;
            having = `${scoped} >= 2`;
        } else {
            visible = `, ${scoped} AS [v]`;
        }
    }
    let dismissed = '';
    if (opts.dismissed) {
        const m = params.push(opts.dismissed.module);
        const r = params.push(opts.dismissed.ruleId);
        dismissed = ` AND src.[k] NOT IN (SELECT d.[valueKey] FROM [dbo].[DuplicateDismissal] d WHERE d.[kind] = N'value' AND d.[module] = @P${m} AND d.[ruleId] = @P${r} AND d.[valueKey] IS NOT NULL)`;
    }
    const sql = `${withSources(plan)}
SELECT TOP (${opts.take + 1}) src.[k] AS [k], ${n} AS [n]${visible}
FROM src
WHERE src.[k] > @P1${dismissed}
GROUP BY src.[k]
HAVING ${having}
ORDER BY src.[k]`;
    return { sql, params };
}

/**
 * The SQL and parameters of a page's members (pure): per key, its first `GROUP_MEMBER_CAP + 1` distinct records,
 * oldest first (`createdAt`, then `id`), with their owner columns. With `owners`, only records they own or created.
 */
export function buildHydrateQuery(plan: Extract<ScanPlan, { supported: true }>, keys: readonly string[], owners: readonly string[] | null): { sql: string; params: unknown[] } {
    const params: unknown[] = [...keys];
    const keyList = keys.map((_, i) => `@P${i + 1}`).join(', ');
    let scope = '';
    if (owners) {
        scope = ` AND ${ownerPredicate(keys.length + 1, owners.length)}`;
        params.push(...owners);
    }
    const sql = `${withSources(plan)}
SELECT x.[k] AS [k], x.[id] AS [id], x.[assignedTo] AS [assignedTo], x.[createdBy] AS [createdBy]
FROM (
    SELECT d.[k], d.[id], d.[assignedTo], d.[createdBy], ROW_NUMBER() OVER (PARTITION BY d.[k] ORDER BY d.[createdAt], d.[id]) AS [rn]
    FROM (SELECT DISTINCT src.[k], src.[id], src.[assignedTo], src.[createdBy], src.[createdAt] FROM src WHERE src.[k] IN (${keyList})${scope}) d
) x
WHERE x.[rn] <= ${GROUP_MEMBER_CAP + 1}
ORDER BY x.[k], x.[rn]`;
    return { sql, params };
}

/** How the database compares two keys (case-insensitive collation; LTRIM / RTRIM already applied to column keys). */
export const groupKeyOf = (key: string): string => key.trim().toLowerCase();

/** 400 VALIDATION_ERROR unless `limit` is a whole number from 1 to SCAN_MAX_LIMIT (closes `TOP (NaN)`). */
export function assertScanLimit(limit: unknown): asserts limit is number {
    if (typeof limit !== 'number' || !Number.isInteger(limit) || limit < 1 || limit > SCAN_MAX_LIMIT) {
        throw new HttpError(`The page size must be a whole number from 1 to ${SCAN_MAX_LIMIT}.`, 400, {
            code: 'VALIDATION_ERROR',
            errors: [{ message: `The page size must be a whole number from 1 to ${SCAN_MAX_LIMIT}.`, path: ['limit'] }],
        });
    }
}

export interface ScanGroup {
    key: string;
    /** Distinct records in the group (only the accessible ones under a `filter` scope). */
    size: number;
    /** Under a `count` scope: the members the caller can open. */
    visible?: number;
}

export interface ScanOptions {
    cursor?: string;
    limit?: number;
    /**
     * An owner-scoped view's owners (`ownersFor(user, view level)`; no route uses it since the finder became
     * admin-only): only groups with ≥ 2 members they own or created. Null or omitted: every group. An empty list (no
     * access) returns no groups without querying.
     */
    owners?: string[] | null;
    /** The admin view: also count each group's members these owners own or created (`ScanGroup.visible`). */
    visibleTo?: string[] | null;
    /** Leave out ignored values of the rule (default true). */
    excludeDismissedValues?: boolean;
}

/** Thrown for a rule a scan can't group (similar names, unique legal names, no same-module column). */
export const notSupported = (reason: string) => new HttpError(reason, 400, { code: 'NOT_SUPPORTED' });

/**
 * One page of `rule`'s groups in `module`: keys shared by two or more live records, in key order. The page reads
 * `limit + 1` rows, so `nextCursor` is null when the page is the last one.
 */
export async function scanRuleGroups(db: Db, module: DupModule, rule: DuplicateRule, opts: ScanOptions = {}): Promise<{ groups: ScanGroup[]; nextCursor: string | null }> {
    const take = opts.limit ?? 25;
    assertScanLimit(take);
    const plan = scanPlan(module, rule);
    if (!plan.supported) throw notSupported(plan.reason);
    if (opts.owners && opts.owners.length === 0) return { groups: [], nextCursor: null };
    const scope = opts.owners ? { kind: 'filter' as const, owners: opts.owners } : opts.visibleTo ? { kind: 'count' as const, owners: opts.visibleTo } : undefined;
    const { sql, params } = buildScanQuery(plan, {
        after: opts.cursor ?? '',
        take,
        scope,
        dismissed: opts.excludeDismissedValues === false ? undefined : { module, ruleId: rule.id },
    });
    const rows = await db.$queryRawUnsafe<{ k: string; n: number; v?: number }[]>(sql, ...params);
    const page = rows.slice(0, take);
    return {
        groups: page.map((r) => ({ key: r.k, size: Number(r.n), ...(r.v !== undefined && r.v !== null ? { visible: Number(r.v) } : {}) })),
        nextCursor: rows.length > take ? rows[take - 1].k : null,
    };
}

/** A member of a group, as the scan's sources read it. */
export interface GroupMemberRow {
    id: string;
    assignedTo: string | null;
    createdBy: string | null;
}

/**
 * The members of a page's groups (one query): per key, the first `GROUP_MEMBER_CAP + 1` distinct records, oldest
 * first. With `owners` (an owner-scoped view) only the records they own or created. Keyed by `groupKeyOf(key)`.
 */
export async function hydrateRuleMembers(db: Db, module: DupModule, rule: DuplicateRule, keys: readonly string[], owners: readonly string[] | null): Promise<Map<string, GroupMemberRow[]>> {
    const out = new Map<string, GroupMemberRow[]>();
    if (keys.length === 0 || (owners && owners.length === 0)) return out;
    const plan = scanPlan(module, rule);
    if (!plan.supported) throw notSupported(plan.reason);
    const { sql, params } = buildHydrateQuery(plan, keys, owners);
    const rows = await db.$queryRawUnsafe<{ k: string; id: string; assignedTo: string | null; createdBy: string | null }[]>(sql, ...params);
    for (const row of rows) {
        const key = groupKeyOf(row.k);
        const list = out.get(key) ?? [];
        if (!list.some((m) => m.id === row.id)) list.push({ id: row.id, assignedTo: row.assignedTo, createdBy: row.createdBy });
        out.set(key, list);
    }
    return out;
}

async function ruleOf(db: Db, module: DupModule, ruleId: string): Promise<DuplicateRule> {
    const rule = (await loadDuplicateRules(db)).modules[module].find((r) => r.id === ruleId);
    if (!rule) throw HttpError.notFound(`There is no duplicate rule "${ruleId}" for ${module}.`);
    return rule;
}

/**
 * Groups of live records of `module` sharing a key of rule `ruleId` (the DAT-02 finder's scan; docs/system-design.md
 * §3.11). GSTIN, PAN, email and exact rules group in SQL on the stored value; phone too, which is only right once the
 * phone backfill (`npm run phones:normalize`) has run; company names on the stored name keys. Similar names: 400
 * NOT_SUPPORTED. Every count is of distinct records, so one record holding a value twice is never a group.
 */
export async function scanDuplicateGroups(db: Db, module: DupModule, ruleId: string, opts: ScanOptions = {}): Promise<{ groups: ScanGroup[]; nextCursor: string | null }> {
    return scanRuleGroups(db, module, await ruleOf(db, module, ruleId), opts);
}

/** `hydrateRuleMembers` for a rule id (the spec's seam signature). */
export async function hydrateGroupMembers(db: Db, module: DupModule, ruleId: string, keys: string[], owners: string[] | null): Promise<Map<string, GroupMemberRow[]>> {
    return hydrateRuleMembers(db, module, await ruleOf(db, module, ruleId), keys, owners);
}
