import { prisma } from '../../config/prisma.js';
import type { ImportRun } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { parseChanges } from '../audit/audit.format.js';
import { recordServiceFor } from '../audit/auditActions.service.js';
import { planUndo, RECORD_ENTITY_TYPES, undoBlockFor } from '../audit/auditUndo.js';
import { MASS_MODULES, type MassModuleInfo, type MassModuleKey } from '../mass-actions/massAction.modules.js';
import { canAccessRecord, canDo, hasAdminArea, permissionDeniedMessage, type PermissionAction } from '../shared/accessControl.js';
import { importRunIdParamSchema, isOwnImport } from './importHistory.service.js';
import { importRunStore } from './importRun.store.js';
import {
    buildUndoItems,
    entryLabel,
    IMPORT_UNDO_STALE_MS,
    REVERT_ACTIONS,
    undoExpiresAt,
    undoRefusal,
    type UndoAuditEntry,
    type UndoItems,
    type UndoRefusal,
} from './importUndo.items.js';
import { linkCountsSql, linkReasons, UNDO_TABLES, type LinkCountRow, type Sql } from './importUndo.links.js';

/**
 * The plan of "Undo this import" (DAT-04 PR D, spec §5.3 / §5.7; GET /api/admin/imports/:id/undo): what an undo would
 * do now, in counts, with samples. Nothing is reserved: the runner checks every item again just before it acts, so a
 * record changed between plan and run is still kept (no plan token).
 */

/** Ids per query (grouped reads): well under SQL Server's 2,100 parameters. */
const BATCH = 1000;
/** Samples per category. */
const SAMPLES = 20;
/** Records read at once while planning the reverts (`getById`). */
const READ_CONCURRENCY = 8;

/** Audit actions that don't count as "changed since" (automatic checks, not someone's edit). */
const NOT_A_CHANGE = ['EMAIL_CHECK', 'PDF_GENERATED'];
/** Audit routes that don't count as "changed since" (the nightly Lead Rating ageing). */
const NOT_A_CHANGE_ROUTE = 'job:lead-rating';

export const importModuleOf = (entityType: string): MassModuleInfo | undefined => Object.values(MASS_MODULES).find((m) => m.entityType === entityType);

// ── Reading ─────────────────────────────────────────────────────────────────

/** A created record as the undo checks it (raw row: deleted ones too). */
export interface RecordState {
    id: string;
    isDeleted: boolean;
    mergedIntoId: string | null;
    /** Leads: converted (status Converted, or a converted contact / opportunity). */
    converted: boolean;
    assignedTo: string | null;
    createdBy: string | null;
}

/** What the plan and the runner read (Prisma in production, fakes in the tests). */
export interface UndoReader {
    /** The import's CREATE / UPDATE / STATUS_CHANGE / FOLLOW_UP entries on CRM records, oldest first. */
    entries(importId: string): Promise<UndoAuditEntry[]>;
    /** One audit row, as `revertEntry` needs it. */
    entry(auditId: string): Promise<{ id: bigint; entityType: string; entityId: string; action: string; module: string; route: string | null; changesJson: string | null; entityCode: string | null; entityLabel: string | null } | null>;
    /** Of `auditIds`, the ones a REVERT / RESTORE already points at. */
    reversed(auditIds: readonly bigint[]): Promise<Set<string>>;
    states(module: MassModuleKey, ids: readonly string[]): Promise<Map<string, RecordState>>;
    /** Of `ids`, the records another record was merged into (a merge not undone). */
    mergeSurvivors(module: MassModuleKey, ids: readonly string[]): Promise<Set<string>>;
    /** Of `creates`, the records with an audit entry after their CREATE from another request than `exclude`. */
    changedSince(entityType: string, creates: readonly { id: string; createId: bigint }[], exclude: readonly string[]): Promise<Set<string>>;
    /** Per record linked since (`IMPORT_UNDO_LINKS`), why it is kept. */
    linkedSince(module: MassModuleKey, ids: readonly string[], importId: string, since: Date): Promise<Map<string, string>>;
    /** The follow-up activities the import created: their record and whether they are still open. */
    followUps(activityIds: readonly string[]): Promise<{ id: string; relatedId: string | null; open: boolean }[]>;
    /** The record's DTO as `user` sees it; null when it is gone (404). Other errors (403) are thrown. */
    record(entityType: string, id: string, user: AuthUser): Promise<Record<string, unknown> | null>;
    /** The first REVERT / RESTORE of audit entry `auditId` (its request and time), or null. */
    reversal(auditId: string): Promise<{ requestId: string | null; createdAt: Date } | null>;
    /** The latest DELETE entry of a record (its request and time), or null. */
    lastDelete(entityType: string, id: string): Promise<{ requestId: string | null; createdAt: Date } | null>;
    /** The live primary contacts of contact `contactId`'s organization now, other than it (none without an organization). */
    otherPrimaries(contactId: string): Promise<string[]>;
}

const chunks = <T>(list: readonly T[], size = BATCH): T[][] => {
    const out: T[][] = [];
    for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
    return out;
};

/** Raw record states of a module (owner columns only where the table has them; merge / conversion columns likewise). */
export function recordStatesSql(module: MassModuleKey, ids: readonly string[]): Sql {
    const hasOwner = module !== 'products';
    const hasMerge = module === 'leads' || module === 'contacts' || module === 'organizations';
    const converted =
        module === 'leads' ? `CASE WHEN t.[status] = N'Converted' OR t.[convertedContactId] IS NOT NULL OR t.[convertedOpportunityId] IS NOT NULL THEN 1 ELSE 0 END` : '0';
    const sql =
        `SELECT t.[id], CAST(t.[isDeleted] AS INT) AS [isDeleted], ${hasMerge ? 't.[mergedIntoId]' : 'NULL'} AS [mergedIntoId], ${converted} AS [converted], ` +
        `${hasOwner ? 't.[assignedTo]' : 'NULL'} AS [assignedTo], t.[createdBy] FROM [dbo].[${UNDO_TABLES[module]}] t WHERE t.[id] IN (SELECT [value] FROM OPENJSON(@P1))`;
    return { sql, params: [JSON.stringify(ids)] };
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);
const isStatus = (err: unknown, status: number) => typeof err === 'object' && err !== null && (err as { statusCode?: number }).statusCode === status;

export const prismaUndoReader: UndoReader = {
    async entries(importId) {
        return prisma.auditLog.findMany({
            where: { requestId: importId, entityType: { in: [...RECORD_ENTITY_TYPES] }, action: { in: ['CREATE', ...REVERT_ACTIONS] } },
            select: { id: true, action: true, entityType: true, entityId: true, entityCode: true, entityLabel: true },
            orderBy: { id: 'asc' },
        });
    },

    entry: (auditId) =>
        prisma.auditLog.findUnique({
            where: { id: BigInt(auditId) },
            select: { id: true, entityType: true, entityId: true, action: true, module: true, route: true, changesJson: true, entityCode: true, entityLabel: true },
        }),

    async reversed(auditIds) {
        const out = new Set<string>();
        for (const batch of chunks(auditIds)) {
            const rows = await prisma.auditLog.findMany({ where: { revertsId: { in: [...batch] } }, select: { revertsId: true } });
            for (const row of rows) if (row.revertsId !== null) out.add(String(row.revertsId));
        }
        return out;
    },

    async states(module, ids) {
        const out = new Map<string, RecordState>();
        for (const batch of chunks(ids)) {
            const { sql, params } = recordStatesSql(module, batch);
            const rows = await prisma.$queryRawUnsafe<{ id: string; isDeleted: number; mergedIntoId: string | null; converted: number; assignedTo: string | null; createdBy: string | null }[]>(sql, ...params);
            for (const row of rows) out.set(row.id, { ...row, isDeleted: Boolean(row.isDeleted), converted: Boolean(row.converted) });
        }
        return out;
    },

    async mergeSurvivors(module, ids) {
        const out = new Set<string>();
        if (module !== 'leads' && module !== 'contacts' && module !== 'organizations') return out;
        for (const batch of chunks(ids)) {
            const rows = await prisma.recordMerge.findMany({ where: { module, survivorId: { in: [...batch] }, status: { not: 'undone' } }, select: { survivorId: true } });
            for (const row of rows) out.add(row.survivorId);
        }
        return out;
    },

    async changedSince(entityType, creates, exclude) {
        const out = new Set<string>();
        for (const batch of chunks(creates)) {
            const createIds = new Map(batch.map((c) => [c.id, c.createId]));
            const minCreate = batch.reduce((min, c) => (c.createId < min ? c.createId : min), batch[0].createId);
            const groups = await prisma.auditLog.groupBy({
                by: ['entityId'],
                where: {
                    entityType,
                    entityId: { in: batch.map((c) => c.id) },
                    id: { gt: minCreate },
                    action: { notIn: NOT_A_CHANGE },
                    AND: [
                        { OR: [{ requestId: null }, { requestId: { notIn: [...exclude] } }] },
                        { OR: [{ route: null }, { NOT: { route: { startsWith: NOT_A_CHANGE_ROUTE } } }] },
                    ],
                },
                _max: { id: true },
            });
            for (const g of groups) {
                const createId = createIds.get(g.entityId);
                if (createId !== undefined && g._max.id !== null && g._max.id > createId) out.add(g.entityId);
            }
        }
        return out;
    },

    async linkedSince(module, ids, importId, since) {
        const rows: LinkCountRow[] = [];
        for (const batch of chunks(ids)) {
            const statement = linkCountsSql(module, batch, importId, since);
            if (!statement) return new Map();
            rows.push(...(await prisma.$queryRawUnsafe<LinkCountRow[]>(statement.sql, ...statement.params)));
        }
        return linkReasons(module, rows);
    },

    async followUps(activityIds) {
        const out: { id: string; relatedId: string | null; open: boolean }[] = [];
        for (const batch of chunks(activityIds)) {
            const rows = await prisma.activity.findMany({ where: { id: { in: [...batch] }, origin: 'followup' }, select: { id: true, relatedId: true, status: true, isDeleted: true } });
            for (const row of rows) out.push({ id: row.id, relatedId: row.relatedId, open: !row.isDeleted && row.status === 'Planned' });
        }
        return out;
    },

    async record(entityType, id, user) {
        const service = recordServiceFor(entityType);
        if (!service) return null;
        try {
            return (await service.getById(id, user)) as Record<string, unknown>;
        } catch (err) {
            if (isStatus(err, 404)) return null;
            throw err;
        }
    },

    reversal: (auditId) => prisma.auditLog.findFirst({ where: { revertsId: BigInt(auditId) }, orderBy: { id: 'asc' }, select: { requestId: true, createdAt: true } }),

    lastDelete: (entityType, id) =>
        prisma.auditLog.findFirst({ where: { entityType, entityId: id, action: 'DELETE' }, orderBy: { id: 'desc' }, select: { requestId: true, createdAt: true } }),

    async otherPrimaries(contactId) {
        const contact = await prisma.contact.findUnique({ where: { id: contactId }, select: { organizationId: true } });
        if (!contact?.organizationId) return [];
        const rows = await prisma.contact.findMany({
            where: { organizationId: contact.organizationId, isPrimaryContact: true, isDeleted: false, NOT: { id: contactId } },
            select: { id: true },
        });
        return rows.map((row) => row.id);
    },
};

// ── Primary contact demotions ───────────────────────────────────────────────

/** The reason a demoted primary contact's entry gives (contact.service.ts `demotedPrimaryEntry`). */
const PRIMARY_DEMOTION = /^Primary contact changed to (.+)$/;

export const PRIMARY_KEPT = {
    changed: 'Kept Is Primary Contact: the organization’s primary contact changed since the import',
    kept: (label: string) => `Kept Is Primary Contact: the new primary contact ${label} is kept`,
} as const;

/** The new primary contact a demotion entry names (`isPrimaryContact` true → false, "Primary contact changed to <id>"), or null. */
export function primaryDemotionOf(row: { entityType: string; action: string; changesJson: string | null }): string | null {
    if (row.entityType !== 'Contact' || row.action !== 'UPDATE') return null;
    const changes = parseChanges(row.changesJson);
    if (!isObject(changes) || !isObject(changes.isPrimaryContact) || typeof changes.reason !== 'string') return null;
    if (changes.isPrimaryContact.from !== true || changes.isPrimaryContact.to !== false) return null;
    return PRIMARY_DEMOTION.exec(changes.reason)?.[1] ?? null;
}

/**
 * Why a primary contact demotion the import made stays (null: it can be put back). Making the contact primary again
 * demotes its organization's primary contacts now (contact.service.ts), so each of them must be a record this undo
 * deletes (normally the primary contact the import added); a primary set since the import, or an added one that is
 * kept (linked, changed, merged…), keeps the demotion. An organization with no primary contact now loses nobody.
 * `deletes`: of record ids, the undo's verdict on those the import created (missing: it didn't create it).
 */
export async function primaryDemotionKept(
    reader: Pick<UndoReader, 'otherPrimaries'>,
    contactId: string,
    deletes: (ids: string[]) => Promise<Map<string, { deletes: boolean; label: string }>>,
): Promise<string | null> {
    const primaries = await reader.otherPrimaries(contactId);
    if (primaries.length === 0) return null;
    const verdicts = await deletes(primaries);
    for (const id of primaries) {
        const verdict = verdicts.get(id);
        if (!verdict) return PRIMARY_KEPT.changed;
        if (!verdict.deletes) return PRIMARY_KEPT.kept(verdict.label);
    }
    return null;
}

// ── Created records ─────────────────────────────────────────────────────────

/** What the undo does with a record the import created (spec §5.3, in this order). */
export type CreatedCategory = 'ready' | 'changedSince' | 'linkedSince' | 'merged' | 'converted' | 'alreadyDeleted' | 'noAccess';

export const UNDO_REASONS = {
    gone: 'No longer in the database',
    deleted: 'Already deleted',
    mergedAway: 'Merged into another record: undo the merge first',
    mergedInto: 'Another record was merged into it: undo the merge first',
    converted: 'Converted to a contact and opportunity',
    noDelete: 'You can’t delete it',
    changed: 'Changed since the import',
    deletedSince: 'Deleted since the import',
    noEdit: 'You can’t edit it',
} as const;

export interface CreatedCheck {
    state: RecordState | undefined;
    survivor: boolean;
    linkReason: string | undefined;
    changed: boolean;
    /** Module Delete and delete access to this record. */
    canDelete: boolean;
}

/** The category of one created record and why (`ready` has no reason). */
export function classifyCreated(check: CreatedCheck): { category: CreatedCategory; reason: string | null } {
    const { state } = check;
    if (!state) return { category: 'alreadyDeleted', reason: UNDO_REASONS.gone };
    if (state.mergedIntoId) return { category: 'merged', reason: UNDO_REASONS.mergedAway };
    if (state.isDeleted) return { category: 'alreadyDeleted', reason: UNDO_REASONS.deleted };
    if (check.survivor) return { category: 'merged', reason: UNDO_REASONS.mergedInto };
    if (state.converted) return { category: 'converted', reason: UNDO_REASONS.converted };
    if (!check.canDelete) return { category: 'noAccess', reason: UNDO_REASONS.noDelete };
    if (check.linkReason) return { category: 'linkedSince', reason: check.linkReason };
    if (check.changed) return { category: 'changedSince', reason: UNDO_REASONS.changed };
    return { category: 'ready', reason: null };
}

/** Whether the runner deletes a record of this category (`changedSince` only when the admin ticked it). */
export const deletesCategory = (category: CreatedCategory, deleteChanged: boolean): boolean => category === 'ready' || (category === 'changedSince' && deleteChanged);

/** Checks a batch of created records (one module) the way `classifyCreated` needs them. */
export async function checkCreated(
    reader: UndoReader,
    module: MassModuleInfo,
    creates: readonly UndoAuditEntry[],
    run: Pick<ImportRun, 'id' | 'createdAt' | 'undoRequestId'>,
    admin: AuthUser,
): Promise<Map<string, { category: CreatedCategory; reason: string | null; visible: boolean }>> {
    const out = new Map<string, { category: CreatedCategory; reason: string | null; visible: boolean }>();
    if (creates.length === 0) return out;
    const ids = creates.map((c) => c.entityId);
    const exclude = [run.id, ...(run.undoRequestId ? [run.undoRequestId] : [])];
    const [states, survivors, changed, linked] = await Promise.all([
        reader.states(module.key, ids),
        reader.mergeSurvivors(module.key, ids),
        reader.changedSince(module.entityType, creates.map((c) => ({ id: c.entityId, createId: c.id })), exclude),
        reader.linkedSince(module.key, ids, run.id, run.createdAt),
    ]);
    const moduleDelete = canDo(admin, module.permission, 'delete');
    for (const create of creates) {
        const state = states.get(create.entityId);
        const owner = { assignedTo: state?.assignedTo ?? null, createdBy: state?.createdBy ?? null };
        const verdict = classifyCreated({
            state,
            survivor: survivors.has(create.entityId),
            linkReason: linked.get(create.entityId),
            changed: changed.has(create.entityId),
            canDelete: moduleDelete && canAccessRecord(admin, owner, module.permission, 'delete'),
        });
        out.set(create.entityId, { ...verdict, visible: Boolean(state) && canAccessRecord(admin, owner, module.permission, 'view') });
    }
    return out;
}

// ── Permissions ─────────────────────────────────────────────────────────────

/**
 * 403 text when the admin lacks module Delete (the import created records) or Edit (on each module with updates to put
 * back), or null (spec §5.6). The Data admin area is the route's own check.
 */
export function undoPermissionGap(admin: AuthUser, mainModule: MassModuleInfo, items: Pick<UndoItems, 'deletes' | 'reverts'>): string | null {
    const needs: [MassModuleInfo, PermissionAction][] = [];
    if (items.deletes.length > 0) needs.push([mainModule, 'delete']);
    const revertModules = new Set(items.reverts.map((e) => e.entityType));
    for (const entityType of revertModules) {
        const module = importModuleOf(entityType);
        if (module) needs.push([module, 'edit']);
    }
    for (const [module, action] of needs) {
        if (!canDo(admin, module.permission, action)) return `${permissionDeniedMessage(module.permission, action)} You need it to undo this import.`;
    }
    return null;
}

// ── The plan ────────────────────────────────────────────────────────────────

export interface UndoSample {
    id: string;
    code: string | null;
    name: string | null;
    reason: string | null;
}

export interface ImportUndoPlanDto {
    canUndo: boolean;
    refusal?: UndoRefusal;
    expiresAt: string;
    created: { total: number; ready: number; changedSince: number; linkedSince: number; merged: number; converted: number; alreadyDeleted: number; noAccess: number };
    /** Records of the import's module it updated (PR B). A record with both kinds of field counts as `ready` and `conflicts`. */
    updated: { records: number; ready: number; conflicts: number; already: number; noAccess: number };
    /** `followUpsCancelled`: open follow-up activities deleted with their record; `followUpsKept`: those that stay with a kept record. */
    side: { followUpsCancelled: number; followUpsKept: number; otherReverts: number };
    samples: Partial<Record<string, UndoSample[]>>;
    notUndone: string[];
}

/** What an undo never takes back (spec §5.5), for the plan dialog. */
export function notUndoneFor(entity: string): string[] {
    const list = ['Emails, automation actions and calendar invitations already sent', 'Email address checks (email verification) already run'];
    if (entity === 'products') list.unshift('Manufacturer dropdown options the import added');
    return list;
}

async function mapLimit<T, R>(list: readonly T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
    const out: R[] = new Array(list.length);
    let next = 0;
    const workers = Array.from({ length: Math.min(limit, list.length) }, async () => {
        while (next < list.length) {
            const i = next++;
            out[i] = await fn(list[i]);
        }
    });
    await Promise.all(workers);
    return out;
}

/**
 * The undo plan of `run` for `admin` from its items (refusals by state and the 403 by permission are `undoGuard`'s):
 * the created records' states, links and later changes, and every update to put back as planned against the record now.
 */
export async function buildUndoPlan(run: ImportRun, admin: AuthUser, reader: UndoReader, items: UndoItems): Promise<ImportUndoPlanDto> {
    const module = MASS_MODULES[run.entity as MassModuleKey];
    const samples: Record<string, UndoSample[]> = {};
    const sample = (category: string, entry: UndoAuditEntry, reason: string | null) => {
        const list = (samples[category] ??= []);
        if (list.length < SAMPLES) list.push({ id: entry.entityId, code: entry.entityCode, name: entry.entityLabel, reason });
    };

    // Created records.
    const created = { total: items.deletes.length, ready: 0, changedSince: 0, linkedSince: 0, merged: 0, converted: 0, alreadyDeleted: 0, noAccess: 0 };
    const readyIds = new Set<string>();
    const createdLabels = new Map<string, string>();
    for (const batch of chunks(items.deletes)) {
        const checks = await checkCreated(reader, module, batch, run, admin);
        for (const entry of batch) {
            const check = checks.get(entry.entityId)!;
            createdLabels.set(entry.entityId, entryLabel(entry));
            created[check.category]++;
            if (check.category === 'ready') readyIds.add(entry.entityId);
            else if (check.visible) sample(check.category, entry, check.reason);
        }
    }

    // Updates to put back, newest first per record; the latest entry of each record is planned against it now.
    const reversed = await reader.reversed(items.reverts.map((e) => e.id));
    const byRecord = new Map<string, UndoAuditEntry[]>();
    for (const e of items.reverts) {
        const key = `${e.entityType}:${e.entityId}`;
        byRecord.set(key, [...(byRecord.get(key) ?? []), e]);
    }
    const updated = { records: 0, ready: 0, conflicts: 0, already: 0, noAccess: 0 };
    let otherReverts = 0;
    const editable = new Map<string, boolean>();
    const results = await mapLimit([...byRecord.values()], READ_CONCURRENCY, async (entries) => {
        const head = entries[0];
        const info = importModuleOf(head.entityType);
        if (!info) return { head, entries, verdict: 'skip' as const };
        if (!editable.has(info.key)) editable.set(info.key, canDo(admin, info.permission, 'edit'));
        const open = entries.filter((e) => !reversed.has(String(e.id)));
        if (open.length === 0) return { head, entries, verdict: 'already' as const };
        if (!editable.get(info.key)) return { head, entries, verdict: 'noAccess' as const };
        let record: Record<string, unknown> | null;
        try {
            record = await reader.record(head.entityType, head.entityId, admin);
        } catch {
            return { head, entries, verdict: 'noAccess' as const };
        }
        if (!record) return { head, entries, verdict: 'gone' as const };
        // Only the newest open entry can be compared with the record now; older ones go back once it has.
        const latest = await reader.entry(String(open[0].id));
        const plans = latest ? planUndo(parseChanges(latest.changesJson), record, undoBlockFor(latest, record)) : [];
        const ready = plans.some((p) => p.status === 'ready');
        // A primary contact demotion goes back only while the organization's primary now is one the undo deletes
        // (a changed-since record counts as kept here: the plan doesn't know whether the admin ticks it).
        const keptReason =
            ready && latest && primaryDemotionOf(latest)
                ? await primaryDemotionKept(reader, head.entityId, async (ids) => {
                      const out = new Map<string, { deletes: boolean; label: string }>();
                      if (module.entityType !== 'Contact') return out;
                      for (const id of ids) if (createdLabels.has(id)) out.set(id, { deletes: readyIds.has(id), label: createdLabels.get(id)! });
                      return out;
                  })
                : null;
        return {
            head,
            entries,
            open,
            verdict: 'planned' as const,
            ready: ready && !keptReason,
            keptReason,
            conflicts: plans.filter((p) => p.status === 'conflict').map((p) => p.key),
        };
    });
    for (const result of results) {
        if (result.verdict === 'skip') continue;
        if (result.head.entityType !== module.entityType) {
            // Only what can still be put back: entries already undone, gone or not editable are no work left.
            if (result.verdict === 'planned' && result.ready) otherReverts += result.open.length;
            continue;
        }
        updated.records++;
        if (result.verdict === 'already') updated.already++;
        else if (result.verdict === 'noAccess') updated.noAccess++;
        else if (result.verdict === 'gone') {
            updated.conflicts++;
            sample('conflicts', result.head, UNDO_REASONS.deletedSince);
        } else if (result.keptReason) {
            updated.conflicts++;
            sample('conflicts', result.head, result.keptReason);
        } else {
            if (result.ready) updated.ready++;
            if (result.conflicts.length > 0) {
                updated.conflicts++;
                sample('conflicts', result.head, `Changed since the import: ${result.conflicts.join(', ')}`);
            }
            if (!result.ready && result.conflicts.length === 0) updated.already++;
        }
    }

    // Follow-up activities the import made for its records: cancelled with a deleted record, else kept with it.
    const followUps = await reader.followUps(items.sideCreates.filter((e) => e.entityType === 'Activity').map((e) => e.entityId));
    const open = followUps.filter((f) => f.open);
    const followUpsCancelled = open.filter((f) => f.relatedId && readyIds.has(f.relatedId)).length;
    const side = { followUpsCancelled, followUpsKept: open.length - followUpsCancelled, otherReverts };

    const actionable = created.ready + created.changedSince + updated.ready + (side.otherReverts > 0 ? 1 : 0);
    const plan: ImportUndoPlanDto = {
        canUndo: actionable > 0,
        ...(actionable > 0 ? {} : { refusal: nothingRefusal() }),
        expiresAt: undoExpiresAt(run).toISOString(),
        created,
        updated,
        side,
        samples,
        notUndone: notUndoneFor(run.entity),
    };
    return plan;
}

export const nothingRefusal = (): UndoRefusal => ({ code: 'IMPORT_UNDO_NOTHING', message: 'Nothing left to undo: every record of this import is already deleted, kept or back as it was.' });

const refusalError = (refusal: UndoRefusal) => new HttpError(refusal.message, 409, { code: refusal.code });

/** The run, or 404 IMPORT_NOT_FOUND (also for a user import without the Users area: history's own rule). */
export async function loadUndoRun(params: unknown, getRun: (id: string) => Promise<ImportRun | null> = (id) => importRunStore.get(id)): Promise<ImportRun> {
    const { id } = importRunIdParamSchema.parse(params);
    const run = await getRun(id);
    if (!run) throw new HttpError('Import not found', 404, { code: 'IMPORT_NOT_FOUND' });
    return run;
}

/** 409 by state (§3.2) and 403 by module permission; returns the plan otherwise. */
export async function undoGuard(run: ImportRun, admin: AuthUser, reader: UndoReader, now: Date, queueBusy = false): Promise<{ plan: ImportUndoPlanDto; items: UndoItems }> {
    const refusal = undoRefusal(run, now, queueBusy);
    if (refusal) throw refusalError(refusal);
    if (!Object.prototype.hasOwnProperty.call(MASS_MODULES, run.entity)) throw refusalError({ code: 'IMPORT_UNDO_NOT_SUPPORTED', message: 'This import can’t be undone.' });
    const module = MASS_MODULES[run.entity as MassModuleKey];
    const items = buildUndoItems(await reader.entries(run.id), module.entityType);
    if (items.items.length === 0) throw refusalError(nothingRefusal());
    const gap = undoPermissionGap(admin, module, items);
    if (gap) throw HttpError.forbidden(gap);
    return { plan: await buildUndoPlan(run, admin, reader, items), items };
}

/**
 * Who may undo `run` (CRM-475): a Data admin (the admin route; user imports also need the Users area), or with `own`
 * (the importer's route, /api/import/runs) only the user who ran it. 404 IMPORT_NOT_FOUND otherwise.
 */
export function assertUndoAccess(run: ImportRun, user: AuthUser, own: boolean): void {
    const allowed = own ? isOwnImport(run, user) : run.entity !== 'users' || hasAdminArea(user, 'users');
    if (!allowed) throw new HttpError('Import not found', 404, { code: 'IMPORT_NOT_FOUND' });
}

/** GET /api/admin/imports/:id/undo (and the importer's GET /api/import/runs/:id/undo, `own`) → ImportUndoPlanDto; 404 / 409 / 403 as `undoGuard`. */
export async function getImportUndoPlan(
    params: unknown,
    admin: AuthUser,
    reader: UndoReader = prismaUndoReader,
    now = new Date(),
    opts: { own?: boolean } = {},
): Promise<ImportUndoPlanDto> {
    const run = await loadUndoRun(params);
    assertUndoAccess(run, admin, Boolean(opts.own));
    const queueBusy = await importRunStore.liveUndoRunning(new Date(now.getTime() - IMPORT_UNDO_STALE_MS));
    return (await undoGuard(run, admin, reader, now, queueBusy)).plan;
}
