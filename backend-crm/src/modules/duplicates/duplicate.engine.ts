import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { PERMISSION_MODULE_BY_KEY } from '../roles/permissions.js';
import { canAccessRecord, canDo } from '../shared/accessControl.js';
import { acquireLocks } from '../shared/transactions.js';
import { FIELD_CATALOG, TARGET_FIELDS, valueKindOf } from './core/catalog.js';
import type { DuplicateRule, DupModule } from './core/rules.js';
import { ackCoverage, matchRef } from './duplicateAck.js';
import { prismaCandidateSource, type CandidateRow, type CandidateSource } from './duplicate.candidates.js';
import { duplicateError, matchContext, toAckEntries } from './duplicate.errors.js';
import { conversionLinksOf, loadRecordValues, subjectValues, type ConversionLinks } from './duplicate.fields.js';
import type { AckEntry, DuplicateHit } from './duplicate.types.js';
import { currentDuplicatePolicy, LEGACY_IMPORT_REFUSALS, type OnWarn, type ResolvedPolicy } from './duplicatePolicy.js';
import { loadDuplicateRules } from './duplicateRules.setting.js';
import { decide } from './match/decide.js';
import { lockKeysFor, normaliseValues, type NormalisedValue } from './match/normalise.js';

export type { AckEntry, DuplicateHit } from './duplicate.types.js';
export { DuplicateError, isDuplicateError } from './duplicate.errors.js';

/**
 * Duplicate rules engine (DAT-01, Jira CRM-258; docs/system-design.md §3.11). Every create, update and restore of a
 * lead, contact, organization, partner company, referral or product calls `enforceDuplicateRules` inside its write
 * transaction, after the code counter (lock order: code counter → duplicate locks → record writes):
 *
 *   1. load the rules (fail closed: a read error rolls the write back),
 *   2. plan which rules and values run (create: all; update: by `onUpdate`; restore: every block / warn rule),
 *   3. lock every planned block / warn value (`dup:<space>:<key>`, one sorted round trip; never fuzzy),
 *   4. find the matches (≤ 6 per rule; under `legacyImport` plus the legacy refusal's own exact lookup), 5. decide (block wins; a warn passes when acknowledged or the channel's policy
 *   accepts it), 6. throw a 409 `DuplicateError`, or return the acknowledged matches for the caller's own audit entry.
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

interface ResolvedSubject {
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
        let current = normaliseValues(rule.method, values[rule.field]);
        if (trigger === 'update') {
            if (rule.onUpdate === 'never') continue;
            const onlyChanged = rule.onUpdate === 'whenChanged' || policy.updateMode === 'changedOnly';
            if (onlyChanged && previous) {
                const before = new Set(normaliseValues(rule.method, previous[rule.field]).map((v) => cmp(v.key)));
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
        .flatMap((p) => lockKeysFor(p.rule, p.values.map((v) => v.value)))
        .sort();
}

/** Whether `user` may open a matched record: its module's View scope (owned modules), or the View permission. */
function canSee(user: AuthUser, row: CandidateRow): boolean {
    return PERMISSION_MODULE_BY_KEY[row.module].owned
        ? canAccessRecord(user, { assignedTo: row.assignedTo, createdBy: row.createdBy }, row.module, 'view')
        : canDo(user, row.module, 'view');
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
 * Runs a plan: ≤ 6 matches per rule (targets in the rule's order), then one match per field and record (strongest rule).
 * Under `legacyImport` each rule with a legacy refusal also runs that refusal's own exact lookup outside the cap, so the
 * one match that must fail the row (today's `mobile = input` / GSTIN / PAN checks) is never pushed out by older
 * matches that can't refuse it (a shared switchboard number in `officePhone`, legacy-format mobiles).
 */
async function runPlan(source: CandidateSource, plan: readonly PlannedRule[], subjectModule: DupModule, exclude: ResolvedSubject['exclude'], user: AuthUser, onWarn: OnWarn = 'refuse'): Promise<DuplicateHit[]> {
    const hits: DuplicateHit[] = [];
    for (const { rule, values } of plan) {
        const fieldKind = FIELD_CATALOG[subjectModule][rule.field]?.kind;
        if (!fieldKind) continue;
        const kind = valueKindOf(rule.method, fieldKind);
        let found = 0;
        for (const target of rule.targets) {
            if (found >= MAX_HITS_PER_RULE) break;
            const allowed = TARGET_FIELDS[kind][target.module] ?? [];
            const fields = target.fields.filter((f) => allowed.includes(f));
            if (fields.length === 0) continue;
            const rows = await source.find({ method: rule.method, kind, target: { ...target, fields }, values, exclude, limit: MAX_HITS_PER_RULE - found });
            for (const row of rows.slice(0, MAX_HITS_PER_RULE - found)) {
                found++;
                hits.push(toHit(rule, subjectModule, row, user));
            }
        }
        if (onWarn !== 'legacyImport' || rule.action !== 'warn') continue;
        for (const refusal of LEGACY_IMPORT_REFUSALS) {
            if (refusal.ruleId !== rule.id) continue;
            const target = rule.targets.find((t) => t.module === refusal.targetModule);
            if (!target) continue;
            const allowed = TARGET_FIELDS[kind][target.module] ?? [];
            const fields = (refusal.matchedFields ?? target.fields).filter((f) => target.fields.includes(f) && allowed.includes(f));
            if (fields.length === 0) continue;
            const rows = await source.find({ method: rule.method, kind, target: { ...target, fields }, values, exclude, limit: 1, exactOnly: true });
            for (const row of rows.slice(0, 1)) {
                const hit = toHit(rule, subjectModule, row, user);
                if (!hits.some((h) => h.ref === hit.ref)) hits.push(hit);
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
async function resolveSubject(db: Db, subject: DuplicateSubject, policy: ResolvedPolicy): Promise<ResolvedSubject> {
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
    return runPlan(opts.source ?? prismaCandidateSource(db), plan, subject.module, resolved.exclude, user, policy.onWarn);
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
    const policy = currentDuplicatePolicy();
    const resolved = await resolveSubject(tx, subject, policy);
    const plan = planRules(rules, subject, policy, resolved.values, resolved.previous);
    if (plan.length === 0) return { acknowledged: [] };
    await acquireLocks(tx, plannedLockKeys(plan));
    const hits = await runPlan(hooks.source ?? prismaCandidateSource(tx), plan, subject.module, resolved.exclude, user, policy.onWarn);
    if (hits.length === 0) return { acknowledged: [] };
    const ack = { userId: user.id, module: subject.module, recordId: subject.recordId ?? null };
    const covered = ackCoverage(policy.tokens, ack);
    const decision = decide(hits, policy, (hit) => covered.has(hit.ref));
    if (decision.blocks.length > 0 || decision.unackedWarns.length > 0) throw await duplicateError(tx, hits, decision, ack);
    if (decision.acknowledged.length === 0) return { acknowledged: [] };
    const { shown } = await matchContext(tx, []);
    return { acknowledged: toAckEntries(decision.acknowledged, shown) };
}

// ── DAT-02 seam ──────────────────────────────────────────────────────────────

const GROUPABLE_COLUMNS: Partial<Record<DupModule, { table: string; columns: Record<string, string> }>> = {
    leads: { table: 'Lead', columns: { mobile: 'mobile', otherPhone: 'otherPhone', gstNumber: 'gstNumber', name: 'name' } },
    contacts: { table: 'Contact', columns: { mobile: 'mobile', officePhone: 'officePhone', name: 'name' } },
    organizations: { table: 'Organization', columns: { organizationName: 'organizationName', tradeName: 'tradeName', gstNumber: 'gstNumber', panNumber: 'panNumber' } },
    partnerCompanies: { table: 'PartnerCompany', columns: { gstNumber: 'gstNumber', panNumber: 'panNumber', partnerName: 'partnerName' } },
    referrals: { table: 'Referral', columns: { mobile: 'mobile', name: 'name' } },
    products: { table: 'Product', columns: { productName: 'productName' } },
};

const EMAIL_OWNER_COLUMN: Partial<Record<DupModule, { column: string; table: string }>> = {
    leads: { column: 'leadId', table: 'Lead' },
    contacts: { column: 'contactId', table: 'Contact' },
    organizations: { column: 'organizationId', table: 'Organization' },
    referrals: { column: 'referralId', table: 'Referral' },
};

/**
 * Groups of live records of `module` sharing a key of rule `ruleId`'s field, within the module (the DAT-02 duplicate
 * scan's seam; no caller yet). GSTIN, PAN, email and exact rules group in SQL on the stored value; phone groups on the
 * stored value too, which is only right once the PR B phone backfill has run. Company and similar names: not yet.
 */
export async function scanDuplicateGroups(
    db: Db,
    module: DupModule,
    ruleId: string,
    { cursor, limit = 200 }: { cursor?: string; limit?: number } = {},
): Promise<{ groups: { key: string; ids: string[] }[]; nextCursor: string | null }> {
    const rule = (await loadDuplicateRules(db)).modules[module].find((r) => r.id === ruleId);
    if (!rule) throw HttpError.notFound(`There is no duplicate rule "${ruleId}" for ${module}.`);
    if (rule.method === 'companyName' || rule.method === 'fuzzyName') {
        throw new HttpError('Grouping by company or similar names is not supported yet.', 400, { code: 'NOT_SUPPORTED' });
    }
    const take = Math.min(Math.max(1, limit), 200);
    const after = cursor ?? '';
    let rows: { k: string; ids: string }[];
    if (rule.method === 'email') {
        const owner = EMAIL_OWNER_COLUMN[module];
        if (!owner) return { groups: [], nextCursor: null };
        // Identifiers come from fixed maps above, never from input.
        rows = await db.$queryRawUnsafe<{ k: string; ids: string }[]>(
            `SELECT TOP (${take}) LOWER(e.[email]) AS k, STRING_AGG(CAST(o.[id] AS NVARCHAR(MAX)), ',') AS ids
             FROM [dbo].[EntityEmail] e JOIN [dbo].[${owner.table}] o ON o.[id] = e.[${owner.column}]
             WHERE o.[isDeleted] = 0 AND LOWER(e.[email]) > @P1
             GROUP BY LOWER(e.[email]) HAVING COUNT(DISTINCT o.[id]) > 1 ORDER BY LOWER(e.[email])`,
            after,
        );
    } else {
        const table = GROUPABLE_COLUMNS[module];
        const column = table?.columns[rule.field];
        if (!table || !column) return { groups: [], nextCursor: null };
        rows = await db.$queryRawUnsafe<{ k: string; ids: string }[]>(
            `SELECT TOP (${take}) [${column}] AS k, STRING_AGG(CAST([id] AS NVARCHAR(MAX)), ',') AS ids
             FROM [dbo].[${table.table}]
             WHERE [isDeleted] = 0 AND [${column}] IS NOT NULL AND LTRIM(RTRIM([${column}])) <> '' AND [${column}] > @P1
             GROUP BY [${column}] HAVING COUNT(*) > 1 ORDER BY [${column}]`,
            after,
        );
    }
    const groups = rows.map((r) => ({ key: r.k, ids: r.ids.split(',') }));
    return { groups, nextCursor: groups.length === take ? groups[groups.length - 1].key : null };
}
