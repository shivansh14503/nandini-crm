import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { assertPermission, hasAdminArea } from '../shared/accessControl.js';
import { runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import { IMPORT_ENTITIES, type ImportEntity } from './import.processor.js';
import { IMPORT_MATCH_BY } from './importMatch.js';
import { IMPORT_PERMISSION_MODULE } from './importPermissions.js';
import { headersKeyOf } from './importRun.store.js';

/**
 * Saved column mappings of the import wizard (DAT-04 PR E, `/api/import/mappings`): personal named mappings, and shared
 * ones published by Data admins. Each needs the module's Import permission. A personal mapping is its owner's alone
 * (anyone else gets 404); a shared one is used by everyone and changed by Data admins, audited as CONFIG
 * (entity `ImportMapping`). The user's last mapping for the same headers (`recent`) is read from their import runs.
 */

export const MAX_PERSONAL_MAPPINGS = 20;
export const MAX_SHARED_MAPPINGS = 50;
const RECENT_LIMIT = 5;

const entitySchema = z.enum(IMPORT_ENTITIES, { error: `Entity must be one of: ${IMPORT_ENTITIES.join(', ')}.` });
const nameSchema = z.string().trim().min(1, { message: 'Give the mapping a name.' }).max(120, { message: 'A mapping name cannot exceed 120 characters.' });
const headersSchema = z
    .array(z.string().max(255, { message: 'A column header cannot exceed 255 characters.' }))
    .min(1, { message: 'A mapping needs the file’s column headers.' })
    .max(500, { message: 'At most 500 column headers can be saved.' });
const mappingSchema = z
    .record(z.string().max(200), z.string().max(255))
    .refine((m) => Object.keys(m).length >= 1, { message: 'Map at least one column before saving.' })
    .refine((m) => Object.keys(m).length <= 300, { message: 'At most 300 fields can be mapped.' });
const optionsSchema = z
    .object({
        mode: z.enum(['add', 'update']).optional(),
        matchBy: z.enum(IMPORT_MATCH_BY).optional(),
        addUnmatched: z.boolean().optional(),
        onWarn: z.enum(['skip', 'create']).optional(),
    })
    .strict();

export const mappingListQuerySchema = z.object({ entity: entitySchema });
export const mappingIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const mappingCreateSchema = z.object({ entity: entitySchema, name: nameSchema, shared: z.boolean().default(false), headers: headersSchema, mapping: mappingSchema, options: optionsSchema.optional() });
export const mappingUpdateSchema = z.object({
    name: nameSchema.optional(),
    shared: z.boolean().optional(),
    headers: headersSchema.optional(),
    mapping: mappingSchema.optional(),
    options: optionsSchema.nullable().optional(),
    /** The `updatedAt` the client read: a mapping changed since then answers 409 STALE_WRITE. */
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the mapping’s last update time.' }),
});

export type ImportMappingOptions = z.infer<typeof optionsSchema>;

export interface ImportMappingRow {
    id: string;
    entity: string;
    name: string;
    shared: boolean;
    ownerUsername: string;
    headersKey: string;
    headersJson: string;
    mappingJson: string;
    optionsJson: string | null;
    createdAt: Date;
    updatedAt: Date;
    lastUsedAt: Date;
}

export interface ImportMappingDto {
    id: string;
    entity: string;
    name: string;
    shared: boolean;
    owner: string;
    headersKey: string;
    headers: string[];
    mapping: Record<string, string>;
    options: ImportMappingOptions | null;
    updatedAt: string;
    lastUsedAt: string;
    /** The caller may rename, change or delete it. */
    canEdit: boolean;
}

/** The caller's last mapping for a set of headers, from their import runs. */
export interface RecentImportMapping {
    headersKey: string;
    mapping: Record<string, string>;
    fileName: string | null;
    usedAt: string;
}

function parseJson<T>(text: string | null, fallback: T): T {
    if (!text) return fallback;
    try {
        return JSON.parse(text) as T;
    } catch {
        return fallback;
    }
}

const isStringMap = (value: unknown): value is Record<string, string> =>
    Boolean(value) && typeof value === 'object' && !Array.isArray(value) && Object.values(value as object).every((v) => typeof v === 'string');

/** Personal: the owner. Shared: Data admins. Pure. */
export function canEditMapping(row: Pick<ImportMappingRow, 'shared' | 'ownerUsername'>, user: AuthUser): boolean {
    return row.shared ? hasAdminArea(user, 'data') : row.ownerUsername === user.username;
}

/** Shared, or the caller's own. Pure. */
export const canSeeMapping = (row: Pick<ImportMappingRow, 'shared' | 'ownerUsername'>, user: AuthUser) => row.shared || row.ownerUsername === user.username;

export function toMappingDto(row: ImportMappingRow, user: AuthUser): ImportMappingDto {
    const mapping = parseJson<unknown>(row.mappingJson, {});
    const headers = parseJson<unknown>(row.headersJson, []);
    return {
        id: row.id,
        entity: row.entity,
        name: row.name,
        shared: row.shared,
        owner: row.ownerUsername,
        headersKey: row.headersKey,
        headers: Array.isArray(headers) ? headers.filter((h): h is string => typeof h === 'string') : [],
        mapping: isStringMap(mapping) ? mapping : {},
        options: parseJson<ImportMappingOptions | null>(row.optionsJson, null),
        updatedAt: row.updatedAt.toISOString(),
        lastUsedAt: row.lastUsedAt.toISOString(),
        canEdit: canEditMapping(row, user),
    };
}

/** The newest run per headersKey (runs newest first), at most `limit`, skipping runs with no usable mapping. Pure. */
export function recentMappings(runs: readonly { headersKey: string | null; mappingJson: string | null; fileName: string | null; createdAt: Date }[], limit = RECENT_LIMIT): RecentImportMapping[] {
    const out: RecentImportMapping[] = [];
    const seen = new Set<string>();
    for (const run of runs) {
        if (!run.headersKey || seen.has(run.headersKey)) continue;
        const mapping = parseJson<unknown>(run.mappingJson, null);
        if (!isStringMap(mapping) || Object.keys(mapping).length === 0) continue;
        seen.add(run.headersKey);
        out.push({ headersKey: run.headersKey, mapping, fileName: run.fileName, usedAt: run.createdAt.toISOString() });
        if (out.length >= limit) break;
    }
    return out;
}

/** What the audit entry of a shared mapping keeps. */
const auditSnapshot = (row: Pick<ImportMappingRow, 'entity' | 'name' | 'shared' | 'mappingJson' | 'optionsJson'>) => ({
    entity: row.entity,
    name: row.name,
    shared: row.shared,
    mapping: parseJson<Record<string, string>>(row.mappingJson, {}),
    options: parseJson<ImportMappingOptions | null>(row.optionsJson, null),
});

const nameTaken = (name: string) =>
    new HttpError(`A mapping named "${name}" already exists. Choose another name.`, StatusCodes.CONFLICT, {
        code: 'IMPORT_MAPPING_NAME_TAKEN',
        errors: [{ path: ['name'], message: 'This name is already used.' }],
    });

const limitReached = (shared: boolean) =>
    new HttpError(
        shared ? `At most ${MAX_SHARED_MAPPINGS} shared mappings can be kept for a module. Delete one first.` : `You can keep at most ${MAX_PERSONAL_MAPPINGS} mappings for a module. Delete one first.`,
        StatusCodes.CONFLICT,
        { code: 'IMPORT_MAPPING_LIMIT' },
    );

const notFound = () => HttpError.notFound('Mapping not found');

type Db = Pick<TransactionClient, 'importMapping' | 'importRun'>;

export interface ImportMappingsDeps {
    db: Db;
    transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
    audit(tx: Db, entry: AuditEntry): Promise<void>;
}

const defaultDeps: ImportMappingsDeps = {
    db: prisma,
    transaction: (fn) => runInTransaction((tx) => fn(tx)),
    audit: (tx, entry) => auditService.record(tx as TransactionClient, entry),
};

export function createImportMappingsService(deps: ImportMappingsDeps = defaultDeps) {
    const assertImport = (user: AuthUser, entity: string) => assertPermission(user, IMPORT_PERMISSION_MODULE[entity as ImportEntity], 'import');

    /** Another mapping the name would clash with: the caller's own of the module, or a shared one (shared names are module-wide). */
    async function assertNameFree(tx: Db, entity: string, name: string, owner: string, shared: boolean, exceptId?: string): Promise<void> {
        const clash = await tx.importMapping.findFirst({
            where: { entity, name, ...(exceptId ? { NOT: { id: exceptId } } : {}), OR: shared ? [{ ownerUsername: owner }, { shared: true }] : [{ ownerUsername: owner }] },
            select: { id: true },
        });
        if (clash) throw nameTaken(name);
    }

    async function assertRoom(tx: Db, entity: string, owner: string, shared: boolean): Promise<void> {
        const count = await tx.importMapping.count({ where: shared ? { entity, shared: true } : { entity, shared: false, ownerUsername: owner } });
        if (count >= (shared ? MAX_SHARED_MAPPINGS : MAX_PERSONAL_MAPPINGS)) throw limitReached(shared);
    }

    /** A mapping the caller may change, else 404 (also for one they can see but not change). */
    async function editable(id: string, user: AuthUser): Promise<ImportMappingRow> {
        const row = (await deps.db.importMapping.findUnique({ where: { id } })) as ImportMappingRow | null;
        if (!row || !canEditMapping(row, user)) throw notFound();
        assertImport(user, row.entity);
        return row;
    }

    return {
        /** GET /mappings?entity= → the caller's and the shared mappings (most recently used first) and their recent runs. */
        async list(entity: ImportEntity, user: AuthUser): Promise<{ items: ImportMappingDto[]; recent: RecentImportMapping[] }> {
            assertImport(user, entity);
            const [rows, runs] = await Promise.all([
                deps.db.importMapping.findMany({ where: { entity, OR: [{ ownerUsername: user.username }, { shared: true }] }, orderBy: [{ lastUsedAt: 'desc' }, { name: 'asc' }] }),
                deps.db.importRun.findMany({
                    where: { entity, requestedById: user.id, headersKey: { not: null }, mappingJson: { not: null } },
                    orderBy: { createdAt: 'desc' },
                    take: 50,
                    select: { headersKey: true, mappingJson: true, fileName: true, createdAt: true },
                }),
            ]);
            return { items: (rows as ImportMappingRow[]).map((row) => toMappingDto(row, user)), recent: recentMappings(runs) };
        },

        /** POST /mappings → 201. */
        async create(body: z.infer<typeof mappingCreateSchema>, user: AuthUser): Promise<ImportMappingDto> {
            assertImport(user, body.entity);
            if (body.shared && !hasAdminArea(user, 'data')) throw HttpError.forbidden('Only Data admins can share a mapping with everyone.');
            try {
                const row = await deps.transaction(async (tx) => {
                    await assertNameFree(tx, body.entity, body.name, user.username, body.shared);
                    await assertRoom(tx, body.entity, user.username, body.shared);
                    const created = (await tx.importMapping.create({
                        data: {
                            entity: body.entity,
                            name: body.name,
                            shared: body.shared,
                            ownerUsername: user.username,
                            headersKey: headersKeyOf(body.headers),
                            headersJson: JSON.stringify(body.headers),
                            mappingJson: JSON.stringify(body.mapping),
                            optionsJson: body.options ? JSON.stringify(body.options) : null,
                        },
                    })) as ImportMappingRow;
                    if (created.shared) await deps.audit(tx, { entityType: 'ImportMapping', entityId: created.id, action: 'CREATE', changedBy: user.username, changes: auditSnapshot(created) });
                    return created;
                });
                return toMappingDto(row, user);
            } catch (err) {
                if (isUniqueViolation(err)) throw nameTaken(body.name);
                throw err;
            }
        },

        /** PATCH /mappings/:id: rename, share / unshare, or replace the mapping with the current one. */
        async update(id: string, body: z.infer<typeof mappingUpdateSchema>, user: AuthUser): Promise<ImportMappingDto> {
            const before = await editable(id, user);
            if (before.updatedAt.getTime() !== new Date(body.updatedAt).getTime()) {
                throw new HttpError('This mapping was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
            }
            const shared = body.shared ?? before.shared;
            if (shared !== before.shared && !hasAdminArea(user, 'data')) throw HttpError.forbidden('Only Data admins can share a mapping with everyone.');
            const name = body.name ?? before.name;
            try {
                const row = await deps.transaction(async (tx) => {
                    if (name !== before.name || shared !== before.shared) await assertNameFree(tx, before.entity, name, before.ownerUsername, shared, id);
                    if (shared !== before.shared) await assertRoom(tx, before.entity, before.ownerUsername, shared);
                    const done = await tx.importMapping.updateMany({
                        where: { id, updatedAt: unchangedSince(before.updatedAt) },
                        data: {
                            name,
                            shared,
                            updatedAt: new Date(),
                            ...(body.headers ? { headersKey: headersKeyOf(body.headers), headersJson: JSON.stringify(body.headers) } : {}),
                            ...(body.mapping ? { mappingJson: JSON.stringify(body.mapping) } : {}),
                            ...(body.options !== undefined ? { optionsJson: body.options ? JSON.stringify(body.options) : null } : {}),
                        },
                    });
                    if (done.count === 0) throw new HttpError('This mapping was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
                    const after = (await tx.importMapping.findUnique({ where: { id } })) as ImportMappingRow;
                    if (before.shared || after.shared) {
                        const changes = diffRecords(auditSnapshot(before), auditSnapshot(after));
                        if (Object.keys(changes).length > 0) await deps.audit(tx, { entityType: 'ImportMapping', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
                    }
                    return after;
                });
                return toMappingDto(row, user);
            } catch (err) {
                if (isUniqueViolation(err)) throw nameTaken(name);
                throw err;
            }
        },

        /** DELETE /mappings/:id → 204. */
        async remove(id: string, user: AuthUser): Promise<void> {
            const row = await editable(id, user);
            await deps.transaction(async (tx) => {
                await tx.importMapping.deleteMany({ where: { id } });
                if (row.shared) await deps.audit(tx, { entityType: 'ImportMapping', entityId: id, action: 'DELETE', changedBy: user.username, changes: auditSnapshot(row) });
            });
        },

        /**
         * The saved mapping an import applied (`mappingId`), if the importer may use it for that module: its
         * `lastUsedAt` is bumped and its name returned for the import run. Best effort: null otherwise.
         */
        async used(id: string, entity: ImportEntity, user: AuthUser): Promise<{ id: string; name: string } | null> {
            try {
                const row = (await deps.db.importMapping.findUnique({ where: { id } })) as ImportMappingRow | null;
                if (!row || row.entity !== entity || !canSeeMapping(row, user)) return null;
                await deps.db.importMapping.updateMany({ where: { id }, data: { lastUsedAt: new Date() } });
                return { id: row.id, name: row.name };
            } catch {
                return null;
            }
        },
    };
}

export const importMappingsService = createImportMappingsService();
