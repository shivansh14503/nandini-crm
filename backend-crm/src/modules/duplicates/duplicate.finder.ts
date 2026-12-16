import { createHash } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { shownNumberModules } from '../document-series/documentSeries.service.js';
import { MERGE_MODULES, type MergeModule } from '../record-merge/recordMerge.modules.js';
import { ADMIN_AREA_DENIED_MESSAGE } from '../roles/adminAreas.js';
import { accessLevel, canAccessRecord, hasAdminArea, ownersFor } from '../shared/accessControl.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import type { ValueType } from './core/catalog.js';
import type { DuplicateRule, DuplicateTarget } from './core/rules.js';
import {
    GROUP_MEMBER_CAP,
    groupKeyOf,
    hydrateRuleMembers,
    notSupported,
    scanPlan,
    scanRuleGroups,
    type GroupMemberRow,
} from './duplicate.engine.js';
import { shownCode } from './duplicate.messages.js';
import { loadDuplicateRules } from './duplicateRules.setting.js';
import {
    dismissalListQuerySchema,
    duplicateDismissSchema,
    duplicateGroupsSchema,
    finderRulesQuerySchema,
} from './duplicate.validator.js';
import { matchKeysFor } from './match/normalise.js';
import { PHONE_TABLES } from './phoneBackfill.js';

/**
 * Duplicate finder (admin plan DAT-02 PR 1, Jira CRM-260; docs/system-design.md §3.11, api-plan §2.9): Admin › Data ›
 * Duplicates only (owner decision 2026-12-04: nothing on forms, drawers, list views or module pages). Lists groups of
 * live records sharing a rule's key (`scanRuleGroups`), with their members, and keeps the "Not duplicates" marks
 * (`DuplicateDismissal`).
 *
 * Who: only roles holding the admin area Data (`requireAdminArea('data')` on the routes, checked again here). They see
 * every group (`view: 'admin'`); members they can't open (row access, as everywhere else) are redacted and counted in
 * `hiddenCount`. The scan's owner filter (`ScanOptions.owners`) stays in the engine but no route uses it.
 */

type Db = TransactionClient | typeof prisma;

/** Pages scanned for one request when pair dismissals hide groups, before returning a short page with its cursor. */
export const MAX_SCAN_ROUNDS = 3;
/** Ids per `IN` list (SQL Server takes at most 2,100 parameters per statement). */
const IN_CHUNK = 900;

/** Always `admin` since the finder moved to the admin panel only; kept in the response for the API contract. */
export type FinderView = 'admin' | 'own';

/** One member of a group. A member the caller can't open is `{ visible: false }` only. */
export interface GroupMemberDto {
    id?: string;
    visible: boolean;
    code?: string | null;
    name?: string;
    organizationName?: string | null;
    ownerName?: string | null;
    status?: string | null;
    createdAt?: string;
    mobile?: string | null;
}

export interface DuplicateGroupDto {
    /** The stored value the records share (phone, email, GST Number, PAN, name key): shown to the user. */
    key: string;
    /** Distinct records in the group. */
    size: number;
    /** Members the caller can't open (redacted in `members`). */
    hiddenCount: number;
    /** More than 50 records: only the first 50 are listed, no merge; "Ignore this value" is offered. */
    oversized: boolean;
    /** Oldest first (the default survivor of a merge). */
    members: GroupMemberDto[];
}

export interface DuplicateGroupsResult {
    groups: DuplicateGroupDto[];
    nextCursor: string | null;
    /** Groups this request dropped because every pair of their members is marked Not duplicates. */
    hiddenByDismissal: number;
    view: FinderView;
}

export interface FinderRuleDto {
    id: string;
    label: string;
    method: DuplicateRule['method'];
    field: string;
    /** "Same value" rules (CRM-462): the field's form label and kind, for the rule's description. */
    fieldLabel?: string;
    valueType?: ValueType;
    /** Where the rule looks (the page describes the rule with `describeRule`). */
    targets: DuplicateTarget[];
    enabled: boolean;
    supported: boolean;
    reason?: string;
}

export interface DismissalDto {
    id: string;
    module: MergeModule;
    kind: 'pair' | 'value';
    ruleId: string | null;
    ruleLabel: string | null;
    /** `pair`: the two records (redacted when the reader can't open one). */
    records?: GroupMemberDto[];
    /** `value`: the ignored value as the group's stored key (trimmed, lower-cased), the text the scan compares. */
    value?: string | null;
    dismissedBy: string;
    dismissedByName: string;
    dismissedAt: string;
}

/** Tests: an in-memory database, rules, transaction and audit writer instead of the real ones. */
export interface FinderDeps {
    db?: Db;
    rules?: (module: MergeModule) => Promise<DuplicateRule[]>;
    transaction?: <T>(fn: (tx: TransactionClient) => Promise<T>) => Promise<T>;
    audit?: (tx: TransactionClient, entry: AuditEntry) => Promise<void>;
}

const dbOf = (deps: FinderDeps): Db => deps.db ?? prisma;
const rulesOf = async (deps: FinderDeps, module: MergeModule): Promise<DuplicateRule[]> =>
    deps.rules ? deps.rules(module) : (await loadDuplicateRules(dbOf(deps))).modules[module];

function chunks<T>(list: readonly T[], size = IN_CHUNK): T[][] {
    const out: T[][] = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
}

/** The two ids of a pair, sorted, as one `DuplicateDismissal` row stores them. */
export const pairOf = (a: string, b: string): [string, string] => (a < b ? [a, b] : [b, a]);
const pairKey = (a: string, b: string) => pairOf(a, b).join('|');

/** sha256 of an ignored value's key, first 12 hex characters: the audit log never holds the phone or email itself. */
export const valueHash = (valueKey: string): string => createHash('sha256').update(valueKey).digest('hex').slice(0, 12);

/**
 * A value's match key under the rule (E.164 for a phone), or the trimmed lower-cased text when it has none. "Ignore this
 * value" stores `groupKeyOf(value)` instead (the scan compares the stored column), and uses this only to refuse a phone
 * stored before the phone backfill (its key would change when the backfill rewrites the column).
 */
export function valueKeyOf(rule: Pick<DuplicateRule, 'method' | 'field'>, value: string): string {
    return matchKeysFor(rule, { [rule.field]: value })[0] ?? value.trim().toLowerCase();
}

/** 403 unless the user holds the admin area Data: the finder lives in Admin › Data › Duplicates only. */
export function assertFinderAccess(user: AuthUser): void {
    if (!hasAdminArea(user, 'data')) throw HttpError.forbidden(ADMIN_AREA_DENIED_MESSAGE);
}

// ── Record details ───────────────────────────────────────────────────────────

interface MemberRow {
    id: string;
    code: string | null;
    name: string;
    organizationName: string | null;
    assignedTo: string | null;
    createdBy: string | null;
    status: string | null;
    createdAt: Date | null;
    mobile: string | null;
}

/** What a member card shows, read in one query per 900 ids. */
async function loadMemberRows(db: Db, module: MergeModule, ids: readonly string[]): Promise<Map<string, MemberRow>> {
    const out = new Map<string, MemberRow>();
    for (const chunk of chunks([...new Set(ids)])) {
        if (chunk.length === 0) continue;
        if (module === 'leads') {
            const rows = await db.lead.findMany({
                where: { id: { in: chunk } },
                select: { id: true, leadCode: true, name: true, organizationName: true, assignedTo: true, createdBy: true, status: true, createdAt: true, mobile: true },
            });
            for (const r of rows) out.set(r.id, { ...r, code: r.leadCode });
        } else if (module === 'contacts') {
            const rows = await db.contact.findMany({
                where: { id: { in: chunk } },
                select: { id: true, contactCode: true, name: true, organizationName: true, assignedTo: true, createdBy: true, createdAt: true, mobile: true },
            });
            for (const r of rows) out.set(r.id, { ...r, code: r.contactCode, status: null });
        } else {
            const rows = await db.organization.findMany({
                where: { id: { in: chunk } },
                select: { id: true, accountCode: true, organizationName: true, assignedTo: true, createdBy: true, accountStatus: true, createdAt: true },
            });
            for (const r of rows) out.set(r.id, { ...r, code: r.accountCode, name: r.organizationName, organizationName: null, status: r.accountStatus, mobile: null });
        }
    }
    return out;
}

/** Lower-cased username → full name (the username when blank). */
async function ownerNames(db: Db, usernames: (string | null)[]): Promise<Map<string, string>> {
    const out = new Map<string, string>();
    const wanted = [...new Set(usernames.filter((u): u is string => Boolean(u)))];
    for (const chunk of chunks(wanted)) {
        const rows = await db.user.findMany({ where: { username: { in: chunk } }, select: { username: true, fullName: true } });
        for (const r of rows) out.set(r.username.toLowerCase(), r.fullName.trim() || r.username);
    }
    return out;
}

interface MemberContext {
    module: MergeModule;
    user: AuthUser;
    rows: Map<string, MemberRow>;
    owners: Map<string, string>;
    shown: ReadonlySet<string>;
}

/** A member as the client sees it: redacted when the caller can't open it. */
function toMemberDto(row: MemberRow, ctx: MemberContext): GroupMemberDto {
    if (!canAccessRecord(ctx.user, row, ctx.module, 'view')) return { visible: false };
    return {
        id: row.id,
        visible: true,
        code: shownCode(ctx.module, row.code, ctx.shown),
        name: row.name,
        organizationName: row.organizationName,
        ownerName: row.assignedTo ? (ctx.owners.get(row.assignedTo.toLowerCase()) ?? row.assignedTo) : null,
        status: row.status,
        createdAt: row.createdAt ? row.createdAt.toISOString() : undefined,
        mobile: row.mobile,
    };
}

async function memberContext(db: Db, module: MergeModule, user: AuthUser, ids: readonly string[]): Promise<MemberContext> {
    const rows = await loadMemberRows(db, module, ids);
    const owners = await ownerNames(db, [...rows.values()].filter((r) => canAccessRecord(user, r, module, 'view')).map((r) => r.assignedTo));
    return { module, user, rows, owners, shown: await shownNumberModules(db) };
}

// ── Dismissals ───────────────────────────────────────────────────────────────

/** The dismissed pairs (`pairKey`) among `ids`, in module `module`. */
async function dismissedPairsAmong(db: Db, module: MergeModule, ids: readonly string[]): Promise<Set<string>> {
    const wanted = new Set(ids);
    const out = new Set<string>();
    for (const chunk of chunks([...wanted])) {
        const rows = await db.duplicateDismissal.findMany({ where: { module, kind: 'pair', idLow: { in: chunk } }, select: { idLow: true, idHigh: true } });
        for (const r of rows) if (r.idLow && r.idHigh && wanted.has(r.idHigh)) out.add(pairKey(r.idLow, r.idHigh));
    }
    return out;
}

/** Whether every pair of `ids` is dismissed (fewer than two ids: no pair, so false). Pure. */
export function everyPairDismissed(ids: readonly string[], dismissed: ReadonlySet<string>): boolean {
    if (ids.length < 2) return false;
    for (let i = 0; i < ids.length; i++) {
        for (let j = i + 1; j < ids.length; j++) if (!dismissed.has(pairKey(ids[i], ids[j]))) return false;
    }
    return true;
}

/** Every pair of `ids` (distinct ids), sorted within each pair. Pure. */
export function pairsOf(ids: readonly string[]): [string, string][] {
    const unique = [...new Set(ids)];
    const out: [string, string][] = [];
    for (let i = 0; i < unique.length; i++) for (let j = i + 1; j < unique.length; j++) out.push(pairOf(unique[i], unique[j]));
    return out;
}

// ── Service ──────────────────────────────────────────────────────────────────

/** The phone values of a module not in international format yet (≤ 1,000 counted): they won't group until the backfill. */
async function phoneBackfillPending(db: Db, module: MergeModule): Promise<number> {
    const table = PHONE_TABLES.find((t) => t.module === module);
    if (!table) return 0;
    const pending = table.columns.map((c) => `(o.[${c}] IS NOT NULL AND LTRIM(RTRIM(o.[${c}])) <> N'' AND o.[${c}] NOT LIKE N'+%')`).join(' OR ');
    const rows = await db.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*) AS [n] FROM (SELECT TOP (1000) o.[id] FROM [dbo].[${table.table}] o WHERE o.[isDeleted] = 0 AND (${pending})) t`,
    );
    return Number(rows[0]?.n ?? 0);
}

/**
 * Organizations saved before DAT-02 whose company name keys aren't stored yet (≤ 1,000 counted): they don't join
 * "Same company name" groups until `npm run orgs:namekeys -- --apply`. 0 for the other modules.
 */
async function nameKeyBackfillPending(db: Db, module: MergeModule): Promise<number> {
    if (module !== 'organizations') return 0;
    const blank = (c: string) => `(o.[${c}] IS NULL OR LTRIM(RTRIM(o.[${c}])) = N'')`;
    const rows = await db.$queryRawUnsafe<{ n: number }[]>(
        `SELECT COUNT(*) AS [n] FROM (SELECT TOP (1000) o.[id] FROM [dbo].[Organization] o WHERE o.[isDeleted] = 0 AND ((o.[nameKey] IS NULL AND NOT ${blank('organizationName')}) OR (o.[tradeNameKey] IS NULL AND NOT ${blank('tradeName')}))) t`,
    );
    return Number(rows[0]?.n ?? 0);
}

export const duplicateFinderService = {
    /** GET /api/duplicates/finder-rules?module= → the module's rules, which ones can group, and the backfill hints. */
    async finderRules(query: unknown, user: AuthUser, deps: FinderDeps = {}): Promise<{ rules: FinderRuleDto[]; phoneBackfillPending: number; nameKeyBackfillPending: number }> {
        assertFinderAccess(user);
        const { module } = finderRulesQuerySchema.parse(query ?? {});
        // Disabled rules are listed too: the finder reviews existing data, whatever a save does.
        const rules = (await rulesOf(deps, module)).map((rule): FinderRuleDto => {
            const plan = scanPlan(module, rule);
            return {
                id: rule.id,
                label: rule.label,
                method: rule.method,
                field: rule.field,
                ...(rule.fieldSpec ? { fieldLabel: rule.fieldSpec.label, valueType: rule.fieldSpec.valueType } : {}),
                targets: rule.targets,
                enabled: rule.enabled,
                supported: plan.supported,
                ...(plan.supported ? {} : { reason: plan.reason }),
            };
        });
        const db = dbOf(deps);
        return { rules, phoneBackfillPending: await phoneBackfillPending(db, module), nameKeyBackfillPending: await nameKeyBackfillPending(db, module) };
    },

    /** POST /api/duplicates/groups { module, ruleId, cursor?, limit? } → one page of groups (see the module comment). */
    async listGroups(body: unknown, user: AuthUser, deps: FinderDeps = {}): Promise<DuplicateGroupsResult> {
        assertFinderAccess(user);
        const input = duplicateGroupsSchema.parse(body ?? {});
        const { module } = input;
        const db = dbOf(deps);
        const rule = (await rulesOf(deps, module)).find((r) => r.id === input.ruleId);
        if (!rule) throw HttpError.notFound(`There is no duplicate rule "${input.ruleId}" for ${module}.`);
        const plan = scanPlan(module, rule);
        if (!plan.supported) throw notSupported(plan.reason);

        // The records the caller can open (null = all): every group is listed, the others are only counted.
        const viewOwners = ownersFor(user, accessLevel(user, module, 'view'));

        const groups: DuplicateGroupDto[] = [];
        let cursor: string | null = input.cursor ?? null;
        let hiddenByDismissal = 0;
        for (let round = 0; round < MAX_SCAN_ROUNDS; round++) {
            const page = await scanRuleGroups(db, module, rule, {
                cursor: cursor ?? undefined,
                limit: input.limit - groups.length,
                visibleTo: viewOwners,
            });
            cursor = page.nextCursor;
            const members = await hydrateRuleMembers(db, module, rule, page.groups.map((g) => g.key), null);
            const listed = page.groups.map((g) => ({ group: g, ids: (members.get(groupKeyOf(g.key)) ?? []).slice(0, GROUP_MEMBER_CAP).map((m: GroupMemberRow) => m.id) }));
            const dismissed = await dismissedPairsAmong(db, module, listed.filter((l) => l.group.size <= GROUP_MEMBER_CAP).flatMap((l) => l.ids));
            const kept = listed.filter((l) => {
                const hide = l.group.size <= GROUP_MEMBER_CAP && everyPairDismissed(l.ids, dismissed);
                if (hide) hiddenByDismissal++;
                return !hide;
            });
            const ctx = await memberContext(db, module, user, kept.flatMap((l) => l.ids));
            for (const { group, ids } of kept) {
                const rows = ids.map((id) => ctx.rows.get(id)).filter((r): r is MemberRow => r !== undefined);
                groups.push({
                    key: group.key,
                    size: group.size,
                    hiddenCount: group.visible !== undefined ? Math.max(0, group.size - group.visible) : 0,
                    oversized: group.size > GROUP_MEMBER_CAP,
                    members: rows.map((row) => toMemberDto(row, ctx)),
                });
            }
            if (!cursor || groups.length >= input.limit) break;
        }
        return { groups, nextCursor: cursor, hiddenByDismissal, view: 'admin' };
    },

    /**
     * POST /api/duplicates/dismissals (admin area Data). `pair`: every pair of `ids` (2–25 live records of the module)
     * is marked Not duplicates. `value`: the rule ignores that value in the finder, stored as the group's key
     * (`groupKeyOf`, what the scan's `NOT IN` compares); a phone not yet in E.164 form is refused (400), since the phone
     * backfill would rewrite the column and the mark would stop matching. Rows that exist already are kept.
     * One audit entry per request (DUPLICATE_DISMISS) with the module, kind and ids or rule; an ignored value only as a
     * 12-character hash.
     */
    async dismiss(body: unknown, user: AuthUser, deps: FinderDeps = {}): Promise<{ created: number }> {
        assertFinderAccess(user);
        const input = duplicateDismissSchema.parse(body ?? {});
        const { module } = input;
        const db = dbOf(deps);
        const transaction = deps.transaction ?? runInTransaction;
        const audit = deps.audit ?? ((tx: TransactionClient, entry: AuditEntry) => auditService.record(tx, entry));

        if (input.kind === 'value') {
            const rule = (await rulesOf(deps, module)).find((r) => r.id === input.ruleId);
            if (!rule) throw HttpError.notFound(`There is no duplicate rule "${input.ruleId}" for ${module}.`);
            // The scan compares the stored column (LTRIM / RTRIM, case-insensitive), so store the group's key as it is.
            const valueKey = groupKeyOf(input.value);
            if (rule.method === 'phone' && valueKeyOf(rule, input.value) !== input.value.trim()) {
                const message = 'This number is not in international format yet, so it cannot be ignored. Run npm run phones:normalize -- --apply on the server first.';
                throw HttpError.badRequest(message, [{ message, path: ['value'] }]);
            }
            return transaction(async (tx) => {
                await acquireLocks(tx, [`duplicate-dismissal:${module}`]);
                const existing = await tx.duplicateDismissal.findFirst({ where: { module, kind: 'value', ruleId: rule.id, valueKey }, select: { id: true } });
                if (existing) return { created: 0 };
                const row = await tx.duplicateDismissal.create({ data: { module, kind: 'value', ruleId: rule.id, valueKey, dismissedBy: user.username }, select: { id: true } });
                await audit(tx, {
                    entityType: 'DuplicateDismissal',
                    entityId: row.id,
                    action: 'DUPLICATE_DISMISS',
                    changedBy: user.username,
                    changes: { module, kind: 'value', ruleId: rule.id, valueHash: valueHash(valueKey) },
                });
                return { created: 1 };
            });
        }

        const ids = [...new Set(input.ids)];
        if (ids.length < 2) throw HttpError.badRequest('Choose at least two different records.', [{ message: 'Choose at least two different records.', path: ['ids'] }]);
        const live = await liveIds(db, module, ids);
        if (ids.some((id) => !live.has(id))) throw HttpError.notFound('Record not found');
        const pairs = pairsOf(ids);
        return transaction(async (tx) => {
            await acquireLocks(tx, [`duplicate-dismissal:${module}`]);
            const have = await dismissedPairsAmong(tx, module, ids);
            const fresh = pairs.filter(([a, b]) => !have.has(pairKey(a, b)));
            if (fresh.length === 0) return { created: 0 };
            await tx.duplicateDismissal.createMany({
                data: fresh.map(([idLow, idHigh]) => ({ module, kind: 'pair', idLow, idHigh, ruleId: input.ruleId ?? null, dismissedBy: user.username })),
            });
            const first = await tx.duplicateDismissal.findFirst({ where: { module, kind: 'pair', idLow: fresh[0][0], idHigh: fresh[0][1] }, select: { id: true } });
            await audit(tx, {
                entityType: 'DuplicateDismissal',
                entityId: first?.id ?? fresh[0].join('|').slice(0, 50),
                action: 'DUPLICATE_DISMISS',
                changedBy: user.username,
                changes: { module, kind: 'pair', ids, ...(input.ruleId ? { ruleId: input.ruleId } : {}), pairs: fresh.length },
            });
            return { created: fresh.length };
        });
    },

    /** GET /api/duplicates/dismissals?module=&cursor= (admin area Data) → newest first, 50 a page. */
    async listDismissals(query: unknown, user: AuthUser, deps: FinderDeps = {}): Promise<{ items: DismissalDto[]; nextCursor: string | null }> {
        assertFinderAccess(user);
        const input = dismissalListQuerySchema.parse(query ?? {});
        const db = dbOf(deps);
        const after = decodeCursor(input.cursor);
        const rows = await db.duplicateDismissal.findMany({
            where: {
                module: input.module ? input.module : { in: [...MERGE_MODULES] },
                ...(after ? { OR: [{ dismissedAt: { lt: after.at } }, { dismissedAt: after.at, id: { lt: after.id } }] } : {}),
            },
            orderBy: [{ dismissedAt: 'desc' }, { id: 'desc' }],
            take: input.limit + 1,
        });
        const page = rows.slice(0, input.limit);
        const byModule = new Map<MergeModule, string[]>();
        for (const r of page) {
            if (r.kind !== 'pair') continue;
            const list = byModule.get(r.module as MergeModule) ?? [];
            list.push(r.idLow ?? '', r.idHigh ?? '');
            byModule.set(r.module as MergeModule, list);
        }
        const contexts = new Map<MergeModule, MemberContext>();
        for (const [module, ids] of byModule) contexts.set(module, await memberContext(db, module, user, ids.filter(Boolean)));
        const labels = new Map<string, string>();
        for (const module of new Set(page.map((r) => r.module as MergeModule))) {
            for (const rule of await rulesOf(deps, module)) labels.set(`${module}|${rule.id}`, rule.label);
        }
        const names = await ownerNames(db, page.map((r) => r.dismissedBy));
        const items = page.map((r): DismissalDto => {
            const module = r.module as MergeModule;
            const ctx = contexts.get(module);
            const record = (id: string | null): GroupMemberDto => {
                const row = id && ctx ? ctx.rows.get(id) : undefined;
                return row && ctx ? toMemberDto(row, ctx) : { visible: false };
            };
            return {
                id: r.id,
                module,
                kind: r.kind === 'value' ? 'value' : 'pair',
                ruleId: r.ruleId,
                ruleLabel: r.ruleId ? (labels.get(`${module}|${r.ruleId}`) ?? null) : null,
                ...(r.kind === 'pair' ? { records: [record(r.idLow), record(r.idHigh)] } : { value: r.valueKey }),
                dismissedBy: r.dismissedBy,
                dismissedByName: names.get(r.dismissedBy.toLowerCase()) ?? r.dismissedBy,
                dismissedAt: r.dismissedAt.toISOString(),
            };
        });
        const last = page[page.length - 1];
        return { items, nextCursor: rows.length > input.limit && last ? encodeCursor(last.dismissedAt, last.id) : null };
    },

    /** DELETE /api/duplicates/dismissals/:id (admin area Data) → undoes a mark (204). Audited as DUPLICATE_UNDISMISS. */
    async undismiss(id: string, user: AuthUser, deps: FinderDeps = {}): Promise<void> {
        assertFinderAccess(user);
        const transaction = deps.transaction ?? runInTransaction;
        const audit = deps.audit ?? ((tx: TransactionClient, entry: AuditEntry) => auditService.record(tx, entry));
        await transaction(async (tx) => {
            const row = await tx.duplicateDismissal.findUnique({ where: { id } });
            if (!row) throw HttpError.notFound('This mark was already removed.');
            await tx.duplicateDismissal.delete({ where: { id } });
            await audit(tx, {
                entityType: 'DuplicateDismissal',
                entityId: row.id,
                action: 'DUPLICATE_UNDISMISS',
                changedBy: user.username,
                changes:
                    row.kind === 'value'
                        ? { module: row.module, kind: 'value', ruleId: row.ruleId, valueHash: valueHash(row.valueKey ?? '') }
                        : { module: row.module, kind: 'pair', ids: [row.idLow, row.idHigh], ...(row.ruleId ? { ruleId: row.ruleId } : {}) },
            });
        });
    },
};

/** The live (not deleted, so not merged) records among `ids`. */
async function liveIds(db: Db, module: MergeModule, ids: readonly string[]): Promise<Set<string>> {
    const out = new Set<string>();
    const select = { id: true } as const;
    for (const chunk of chunks(ids)) {
        const where = { id: { in: chunk }, isDeleted: false };
        const rows =
            module === 'leads'
                ? await db.lead.findMany({ where, select })
                : module === 'contacts'
                  ? await db.contact.findMany({ where, select })
                  : await db.organization.findMany({ where, select });
        for (const r of rows) out.add(r.id);
    }
    return out;
}

const encodeCursor = (at: Date, id: string) => Buffer.from(JSON.stringify([at.toISOString(), id])).toString('base64url');

function decodeCursor(cursor: string | undefined): { at: Date; id: string } | null {
    if (!cursor) return null;
    try {
        const [at, id] = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as [string, string];
        const date = new Date(at);
        if (typeof id !== 'string' || Number.isNaN(date.getTime())) throw new Error('bad cursor');
        return { at: date, id };
    } catch {
        throw new HttpError('This page link is no longer valid. Reload the list.', StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR' });
    }
}
