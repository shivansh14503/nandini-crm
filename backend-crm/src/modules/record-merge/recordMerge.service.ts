import { prisma } from '../../config/prisma.js';
import { lockRecords, runInTransaction } from '../shared/transactions.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { followUpActivitiesOn, openFollowUpWhere } from '../activities/activity.followUp.js';
import { loadFollowUpContext } from '../activities/activity.system.js';
import { loadModuleFieldConfig } from '../form-configs/customFieldValidator.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import { userNames } from '../mass-actions/massAction.service.js';
import { isPartnerCustomerType } from '../shared/customerType.js';
import { MERGE_ADAPTERS } from './adapters/index.js';
import { delegateOf, type Db, type MergeAdapter, type MergeRow } from './adapters/types.js';
import { planEmailMerge } from './recordMerge.emails.js';
import { buildMergedInput, defaultPhones, defaultPicks, groupDtos, mergeableFields, PHONE_SLOTS, phoneOptions, resolvePhones, type MergeIssue } from './recordMerge.fields.js';
import type { MergeModule } from './recordMerge.modules.js';
import { countSql, EMAIL_OWNER_COLUMN, LEAD_ORGANIZATION_NAME_LINK, PARTNER_NAME_LINKS, RELATIONS, TEXT_LINKS, textLinkCountSql } from './recordMerge.relations.js';
import {
    assertMergeable,
    assertMergeAccess,
    assertPairIntact,
    dispatchRecordMerge,
    MERGE_INLINE_LIMIT,
    mergeRetryStaleError,
    parentCycleNode,
    planOf,
    runMerge,
    type MergePlan,
} from './recordMerge.runner.js';
import { mergeStore, type RecordMergeRow } from './recordMerge.store.js';
import { getUndoPlan, undoMerge } from './recordMerge.undo.js';
import { mergeDetailsQuerySchema, mergeHistoryQuerySchema, mergePreviewSchema, mergeRequestSchema, mergeUndoSchema } from './recordMerge.validator.js';

/**
 * Record merge (admin plan DAT-02, Jira CRM-260; docs/api-plan.md §2.10, system-design §3.12): preview, merge, details,
 * history, retry and undo. Admin › Data › Duplicates is the only place that merges (owner decision): the routes need the
 * Data admin area, and a merge also needs module Edit and edit access to both records.
 */

const sameRecord = () => HttpError.badRequest('Pick two different records to merge.', [{ message: 'Pick two different records.', path: ['loserId'] }]);

/** The loser's rows per relation (counts only: no ids or labels of rows the user may not see). */
async function relatedCounts(module: MergeModule, id: string, otherId?: string): Promise<Record<string, number>> {
    const stmt = countSql(module, id, otherId);
    const rows = await prisma.$queryRawUnsafe<{ k: string; n: number | bigint }[]>(stmt.sql, ...stmt.params);
    return Object.fromEntries(rows.map((r) => [r.k, Number(r.n)]));
}

const sum = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

/**
 * The record to keep by default: the converted lead; else the record with more related rows; else the older one.
 */
export function suggestSurvivor(module: MergeModule, a: { row: Pick<MergeRow, 'id' | 'createdAt'> & { status?: unknown }; related: number }, b: { row: Pick<MergeRow, 'id' | 'createdAt'> & { status?: unknown }; related: number }): string {
    if (module === 'leads') {
        const ac = a.row.status === CONVERTED_STATUS;
        const bc = b.row.status === CONVERTED_STATUS;
        if (ac !== bc) return ac ? a.row.id : b.row.id;
    }
    if (a.related !== b.related) return a.related > b.related ? a.row.id : b.row.id;
    return b.row.createdAt.getTime() < a.row.createdAt.getTime() ? b.row.id : a.row.id;
}

/** Inline up to the limit, else a background job. */
export const mergeModeFor = (estimatedRows: number): 'inline' | 'job' => (estimatedRows > MERGE_INLINE_LIMIT ? 'job' : 'inline');

async function loadPair(adapter: MergeAdapter, survivorId: string, loserId: string, versions?: { survivor: string; loser: string }) {
    if (survivorId === loserId) throw sameRecord();
    const [s, l] = await Promise.all([adapter.load(prisma, survivorId), adapter.load(prisma, loserId)]);
    return {
        survivor: assertMergeable(s, 'The record to keep', versions?.survivor),
        loser: assertMergeable(l, 'The record to merge', versions?.loser),
    };
}

/** Rows a merge of this pair moves (relations, emails and labels), the base of the inline / job choice. */
async function estimate(module: MergeModule, survivor: MergeRow, loser: MergeRow, counts: Record<string, number>, emails: number): Promise<number> {
    let rows = sum(counts) + emails;
    if (module === 'organizations') {
        const n = await textCount(LEAD_ORGANIZATION_NAME_LINK, String(loser.organizationName ?? ''));
        rows += n;
        if (isPartnerCustomerType(loser.customerType as string | null)) for (const spec of PARTNER_NAME_LINKS) rows += await textCount(spec, String(loser.organizationName ?? ''));
    }
    void survivor;
    return rows;
}

async function textCount(spec: Parameters<typeof textLinkCountSql>[0], from: string): Promise<number> {
    if (!from.trim()) return 0;
    const stmt = textLinkCountSql(spec, from);
    const rows = await prisma.$queryRawUnsafe<{ n: number | bigint }[]>(stmt.sql, ...stmt.params);
    return Number(rows[0]?.n ?? 0);
}

/** Warnings that read the database (organizations: hierarchy, primary contacts, partner links; leads: follow-ups). */
async function moduleWarnings(module: MergeModule, survivor: MergeRow, loser: MergeRow, adapter: MergeAdapter): Promise<MergeIssue[]> {
    const warnings: MergeIssue[] = [];
    if (module === 'organizations') {
        const node = await parentCycleNode(prisma, survivor.id, loser.id);
        if (node) warnings.push({ code: 'PARENT_CYCLE', message: `${adapter.label(survivor)} sits under ${adapter.label(loser)}; it (or the organization in between) moves up to ${adapter.label(loser)}’s parent.`, field: 'memberOf' });
        const [sPrimary, lPrimary] = await Promise.all([
            prisma.contact.findFirst({ where: { organizationId: survivor.id, isPrimaryContact: true, isDeleted: false }, select: { name: true } }),
            prisma.contact.findFirst({ where: { organizationId: loser.id, isPrimaryContact: true, isDeleted: false }, select: { name: true } }),
        ]);
        if (sPrimary && lPrimary) warnings.push({ code: 'TWO_PRIMARY_CONTACTS', message: `Two primary contacts: ${sPrimary.name} stays primary, ${lPrimary.name} is demoted.` });
        if (isPartnerCustomerType(loser.customerType as string | null)) {
            let n = 0;
            for (const spec of PARTNER_NAME_LINKS) n += await textCount(spec, adapter.label(loser));
            if (n > 0) {
                warnings.push(
                    isPartnerCustomerType(survivor.customerType as string | null)
                        ? { code: 'PARTNER_LINKS_RENAMED', message: `${n} leads and opportunities name ${adapter.label(loser)} as Partner Company; they will be renamed.` }
                        : { code: 'PARTNER_LINKS_KEPT', message: `${n} leads and opportunities name ${adapter.label(loser)} as Partner Company; ${adapter.label(survivor)} is not a partner, so they keep the old name.` },
                );
            }
        }
        if ([survivor, loser].some((row) => row.accountStatus === 'Inactive')) warnings.push({ code: 'INACTIVE_ORGANIZATION', message: 'One of the organizations is Inactive.' });
    }
    if (module === 'leads') {
        const context = await loadFollowUpContext();
        if (!followUpActivitiesOn(context)) {
            const [sOpen, lOpen] = await Promise.all([
                prisma.activity.findFirst({ where: openFollowUpWhere('leads', survivor.id), select: { id: true } }),
                prisma.activity.findFirst({ where: openFollowUpWhere('leads', loser.id), select: { id: true } }),
            ]);
            if (sOpen && lOpen) warnings.push({ code: 'FOLLOW_UP_KEPT', message: 'The merged lead’s planned follow-up stays with it.' });
        }
    }
    return warnings;
}

// ── DTOs ─────────────────────────────────────────────────────────────────────

/** A readable name for a manifest count key (`Opportunity.organizationId` → "Opportunities"). */
export function relationLabel(module: MergeModule, key: string): string {
    const spec = RELATIONS[module].find((r) => r.key === key) ?? TEXT_LINKS.find((t) => t.key === key);
    if (spec) return spec.label;
    if (key === `EntityEmail.${EMAIL_OWNER_COLUMN[module]}`) return 'Emails';
    if (key.startsWith('ActivitySeries.')) return 'Recurring activity templates';
    return key;
}

/** The counts of a merge with their labels, largest first. */
export function relatedOf(module: MergeModule, counts: Record<string, number> | null): { relation: string; label: string; count: number }[] {
    return Object.entries(counts ?? {})
        .filter(([, n]) => n > 0)
        .map(([relation, count]) => ({ relation, label: relationLabel(module, relation), count }))
        .sort((a, b) => b.count - a.count);
}

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);

export function toRecordMergeDto(run: RecordMergeRow, names: Map<string, string>, details = false) {
    let plan: MergePlan | null = null;
    try {
        plan = planOf(run);
    } catch {
        plan = null;
    }
    return {
        id: run.id,
        module: run.module,
        survivorId: run.survivorId,
        loserId: run.loserId,
        survivor: plan ? { id: run.survivorId, code: plan.survivorCode, label: plan.survivorLabel } : { id: run.survivorId },
        loser: plan ? { id: run.loserId, code: plan.loserCode, label: plan.loserLabel } : { id: run.loserId },
        status: run.status,
        mode: run.mode,
        phase: run.phase,
        estimatedRows: run.estimatedRows,
        movedRows: run.movedRows,
        counts: run.countsJson ? (JSON.parse(run.countsJson) as Record<string, number>) : null,
        related: relatedOf(run.module as MergeModule, run.countsJson ? (JSON.parse(run.countsJson) as Record<string, number>) : null),
        ...(details
            ? {
                  fields: JSON.parse(run.fieldsJson) as unknown[],
                  loserSnapshot: JSON.parse(run.loserSnapshotJson) as Record<string, unknown>,
                  survivorBefore: JSON.parse(run.survivorBeforeJson) as Record<string, unknown>,
                  warnings: plan?.warnings ?? [],
              }
            : {}),
        requestedBy: run.requestedBy,
        requestedByName: names.get(run.requestedBy.toLowerCase()) ?? run.requestedBy,
        createdAt: run.createdAt.toISOString(),
        finishedAt: iso(run.finishedAt),
        undoneAt: iso(run.undoneAt),
        undoneBy: run.undoneBy,
        undoneByName: run.undoneBy ? (names.get(run.undoneBy.toLowerCase()) ?? run.undoneBy) : null,
        error: run.error,
    };
}

/** History paging cursor `createdAt|id` (base64url), newest first with ties by id; Import history (DAT-04) uses it too. */
export const encodeCursor = (run: Pick<RecordMergeRow, 'createdAt' | 'id'>) => Buffer.from(`${run.createdAt.toISOString()}|${run.id}`).toString('base64url');
export function decodeCursor(cursor: string | undefined): { createdAt: Date; id: string } | null {
    if (!cursor) return null;
    const [at, id] = Buffer.from(cursor, 'base64url').toString('utf8').split('|');
    const createdAt = new Date(at ?? '');
    if (!id || Number.isNaN(createdAt.getTime())) throw HttpError.badRequest('Invalid cursor.');
    return { createdAt, id };
}

/**
 * A retry carries on only on the records as the run left them (checked under the record locks): a failed merge needs
 * the survivor live and unmerged and the loser still merged into it; a failed undo needs neither record merged since.
 * No other run may touch them either. 409 `MERGE_RETRY_STALE` (undo the merge instead), `RECORD_MERGE_RUNNING` or
 * `RECORD_MERGE_UNFINISHED` otherwise.
 */
export async function assertRetryable(db: Db, run: Pick<RecordMergeRow, 'id' | 'module' | 'status' | 'survivorId' | 'loserId'>): Promise<void> {
    const adapter = MERGE_ADAPTERS[run.module as MergeModule];
    if (run.status === 'failed') {
        await assertPairIntact(db, adapter, run);
    } else {
        const delegate = delegateOf(db, adapter.model);
        const select = { mergedIntoId: true };
        const [survivor, loser] = (await Promise.all([delegate.findUnique({ where: { id: run.survivorId }, select }), delegate.findUnique({ where: { id: run.loserId }, select })])) as ({ mergedIntoId: string | null } | null)[];
        if (!survivor || survivor.mergedIntoId || !loser || loser.mergedIntoId) throw mergeRetryStaleError('One of the records was merged into another record while this undo was unfinished, so it can’t carry on.');
    }
    await mergeStore.assertNoneActive(db, [run.survivorId, run.loserId], run.id);
}

// ── Service ──────────────────────────────────────────────────────────────────

export const recordMergeService = {
    /** POST /record-merge/preview */
    async preview(body: unknown, user: AuthUser) {
        const { module, survivorId, loserId } = mergePreviewSchema.parse(body);
        const adapter = MERGE_ADAPTERS[module];
        const { survivor, loser } = await loadPair(adapter, survivorId, loserId);
        assertMergeAccess(user, adapter, survivor, loser);
        const fieldConfig = await loadModuleFieldConfig(module);
        const sDto = adapter.toDto(survivor);
        const lDto = adapter.toDto(loser);
        const fields = mergeableFields(module, fieldConfig, sDto, lDto);
        const defaults = defaultPicks(module, fields, sDto, lDto);

        const slots = PHONE_SLOTS[module];
        const phones = slots.length
            ? {
                  slots: slots.map((s) => s.key),
                  options: phoneOptions(module, sDto, lDto),
                  defaults: defaultPhones(module, sDto, lDto),
                  labels: Object.fromEntries(slots.map((s) => [s.key, s.label])),
                  required: slots.filter((s) => s.required).map((s) => s.key),
              }
            : undefined;

        const sEmails = adapter.emails(survivor);
        const lEmails = adapter.emails(loser);
        const byAddress = new Map(sEmails.map((e) => [e.email.trim().toLowerCase(), e.id]));
        const emails = [
            ...sEmails.map((e) => ({ ...e, from: 'survivor' as const })),
            ...lEmails.map((e) => {
                const collides = byAddress.get(e.email.trim().toLowerCase());
                return { ...e, from: 'loser' as const, ...(collides ? { collidesWith: collides } : {}) };
            }),
        ].map(({ sortOrder: _sortOrder, ...e }) => e);

        const [counts, survivorCounts] = await Promise.all([relatedCounts(module, loserId, survivorId), relatedCounts(module, survivorId, loserId)]);
        const related = RELATIONS[module].map((spec) => ({ relation: spec.key, label: spec.label, count: counts[spec.key] ?? 0 })).filter((r) => r.count > 0);
        const movedEmails = lEmails.filter((e) => !byAddress.has(e.email.trim().toLowerCase())).length;
        if (lEmails.length > 0) related.push({ relation: 'EntityEmail', label: 'Emails', count: lEmails.length });
        const estimatedRows = await estimate(module, survivor, loser, counts, movedEmails);

        const { blockers, warnings } = adapter.checks(survivor, loser);
        warnings.push(...(await moduleWarnings(module, survivor, loser, adapter)));
        try {
            warnings.push(...buildMergedInput(module, sDto, lDto, defaults, resolvePhones(module, sDto, lDto, undefined).slots).warnings);
            warnings.push(...resolvePhones(module, sDto, lDto, undefined).warnings);
        } catch {
            // A required phone slot both records leave blank: the merge form asks for it.
        }
        try {
            planEmailMerge(sEmails, lEmails);
        } catch (err) {
            if (err instanceof HttpError) warnings.push({ code: err.code ?? 'TOO_MANY_EMAILS', message: err.message, field: 'emails' });
        }

        return {
            survivor: sDto,
            loser: lDto,
            versions: { survivor: survivor.updatedAt.toISOString(), loser: loser.updatedAt.toISOString() },
            fields,
            groups: groupDtos(module, sDto, lDto),
            ...(phones ? { phones } : {}),
            emails,
            defaults,
            related,
            estimatedRows,
            mode: mergeModeFor(estimatedRows),
            blockers,
            warnings,
            suggestedSurvivorId: suggestSurvivor(module, { row: survivor, related: sum(survivorCounts) }, { row: loser, related: sum(counts) }),
        };
    },

    /** POST /record-merge: 200 merged in the request, 202 moving in the background. */
    async merge(body: unknown, user: AuthUser): Promise<{ statusCode: 200 | 202; data: Record<string, unknown> }> {
        const req = mergeRequestSchema.parse(body);
        const adapter = MERGE_ADAPTERS[req.module];
        const { survivor, loser } = await loadPair(adapter, req.survivorId, req.loserId, req.versions);
        assertMergeAccess(user, adapter, survivor, loser);
        await mergeStore.assertNoneActive(prisma, [req.survivorId, req.loserId]);
        const [fieldConfig, context, counts] = await Promise.all([loadModuleFieldConfig(req.module), loadFollowUpContext(), relatedCounts(req.module, req.loserId, req.survivorId)]);
        const estimatedRows = await estimate(req.module, survivor, loser, counts, adapter.emails(loser).length);
        const mode = mergeModeFor(estimatedRows);
        const { run, survivor: dto } = await runMerge({ req, user, fieldConfig, context, mode, estimatedRows });
        return mode === 'inline' ? { statusCode: 200, data: { mergeId: run.id, status: 'done', survivor: dto } } : { statusCode: 202, data: { mergeId: run.id, status: 'running' } };
    },

    /** GET /record-merge/:id (with `?moves=1&cursor=` the manifest, paged). */
    async get(id: string, query: unknown) {
        const { moves, cursor } = mergeDetailsQuerySchema.parse(query);
        const run = await mergeStore.get(id);
        if (!run) throw HttpError.notFound('Merge not found');
        const names = await userNames([run.requestedBy, run.undoneBy ?? ''].filter(Boolean));
        const dto = toRecordMergeDto(run, names, true);
        if (moves !== '1') return dto;
        const take = 200;
        let after: bigint | null = null;
        if (cursor) {
            try {
                after = BigInt(cursor);
            } catch {
                throw HttpError.badRequest('Invalid cursor.');
            }
        }
        const rows = await mergeStore.moves(id, after, take + 1);
        const page = rows.slice(0, take);
        return {
            ...dto,
            moves: {
                items: page.map((m) => ({ id: String(m.id), kind: m.kind, table: m.tableName, rowId: m.rowId, column: m.columnName, oldValue: m.oldValue, newValue: m.newValue, oldName: m.oldName, oldCode: m.oldCode })),
                nextCursor: rows.length > take ? String(page[page.length - 1].id) : null,
            },
        };
    },

    /** GET /record-merge?module=&recordId=&cursor= */
    async history(query: unknown) {
        const q = mergeHistoryQuerySchema.parse(query);
        const take = q.limit ?? 25;
        const rows = await mergeStore.history({ module: q.module, recordId: q.recordId }, decodeCursor(q.cursor), take + 1);
        const page = rows.slice(0, take);
        const names = await userNames([...new Set(page.flatMap((r) => [r.requestedBy, r.undoneBy ?? '']).filter(Boolean))]);
        return { items: page.map((r) => toRecordMergeDto(r, names)), nextCursor: rows.length > take ? encodeCursor(page[page.length - 1]) : null };
    },

    /** POST /record-merge/:id/retry: a failed job (merge or undo) carries on from its phase. */
    async retry(id: string) {
        const run = await runInTransaction(async (tx) => {
            const head = await mergeStore.get(id, tx);
            if (!head) throw HttpError.notFound('Merge not found');
            const next = head.status === 'failed' ? 'running' : head.status === 'undo_failed' ? 'undoing' : null;
            if (!next) throw new HttpError('Only a failed merge or undo can be retried.', 409, { code: 'MERGE_UNDO_STATUS' });
            await lockRecords(tx, MERGE_ADAPTERS[head.module as MergeModule].entity, [head.survivorId, head.loserId]);
            await assertRetryable(tx, head);
            const moved = await tx.recordMerge.updateMany({ where: { id, status: head.status }, data: { status: next, error: null, heartbeatAt: null, claimToken: null } });
            if (moved.count !== 1) throw new HttpError('The merge changed meanwhile. Reload it.', 409, { code: 'MERGE_STALE' });
            return head;
        });
        await dispatchRecordMerge(id, true);
        const names = await userNames([run.requestedBy]);
        return toRecordMergeDto((await mergeStore.get(id))!, names);
    },

    /** GET /record-merge/:id/undo */
    undoPlan: (id: string, user: AuthUser) => getUndoPlan(id, user),

    /** POST /record-merge/:id/undo */
    async undo(id: string, body: unknown, user: AuthUser): Promise<{ statusCode: 200 | 202; data: { status: 'undone' | 'undoing' } }> {
        const parsed = mergeUndoSchema.parse(body);
        const result = await undoMerge(id, parsed, user);
        return { statusCode: result.status === 'undone' ? 200 : 202, data: result };
    },
};
