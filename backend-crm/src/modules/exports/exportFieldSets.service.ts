import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords, type AuditEntry } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { CRM_MODULES, type CrmModuleKey } from '../form-configs/formConfig.defaults.js';
import type { FormModuleKey } from '../form-configs/virtualForms.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import { exportColumnCatalog } from './exportColumns.js';

/**
 * Export field sets (DAT-05 PR B, Jira CRM-262): named, ordered column lists per module for the server-built CSV /
 * Excel list exports, kept by Data admins in Admin › Data › Export fields and offered to everyone with the module's
 * Export permission. At most one default per module (what Export preselects). Changes are audited as CONFIG (entity
 * `ExportFieldSet`). Keys no longer on the form stay saved and are skipped when exporting.
 */

export const MAX_FIELD_SETS_PER_MODULE = 20;
export const MAX_FIELD_SET_COLUMNS = 300;

export const exportModuleSchema = z.enum(CRM_MODULES, { error: `Module must be one of: ${CRM_MODULES.join(', ')}.` });
const nameSchema = z.string().trim().min(1, { message: 'Give the field set a name.' }).max(120, { message: 'A field set name cannot exceed 120 characters.' });
const keysSchema = z
    .array(z.string().trim().min(1).max(200))
    .min(1, { message: 'Pick at least one field.' })
    .max(MAX_FIELD_SET_COLUMNS, { message: `A field set can hold at most ${MAX_FIELD_SET_COLUMNS} fields.` })
    .transform((keys) => [...new Set(keys)]);

export const fieldSetModuleQuerySchema = z.object({ module: exportModuleSchema });
export const fieldSetIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const fieldSetCreateSchema = z.object({ module: exportModuleSchema, name: nameSchema, fieldKeys: keysSchema, isDefault: z.boolean().default(false) });
export const fieldSetUpdateSchema = z.object({
    name: nameSchema.optional(),
    fieldKeys: keysSchema.optional(),
    isDefault: z.boolean().optional(),
    /** The `updatedAt` the client read: a set changed since then answers 409 STALE_WRITE. */
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the field set’s last update time.' }),
});

export interface ExportFieldSetRow {
    id: string;
    module: string;
    name: string;
    fieldKeysJson: string;
    isDefault: boolean;
    createdBy: string;
    updatedBy: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface ExportFieldSetDto {
    id: string;
    module: string;
    name: string;
    fieldKeys: string[];
    isDefault: boolean;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
}

/** A column a module can export, for the admin's picker (`GET /columns`). */
export interface ExportColumnOption {
    key: string;
    label: string;
    group: string;
}

export function parseFieldKeys(json: string): string[] {
    try {
        const value = JSON.parse(json) as unknown;
        return Array.isArray(value) ? value.filter((k): k is string => typeof k === 'string') : [];
    } catch {
        return [];
    }
}

export const toFieldSetDto = (row: ExportFieldSetRow): ExportFieldSetDto => ({
    id: row.id,
    module: row.module,
    name: row.name,
    fieldKeys: parseFieldKeys(row.fieldKeysJson),
    isDefault: row.isDefault,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
});

const auditSnapshot = (row: Pick<ExportFieldSetRow, 'module' | 'name' | 'fieldKeysJson' | 'isDefault'>) => ({
    module: row.module,
    name: row.name,
    fieldKeys: parseFieldKeys(row.fieldKeysJson),
    isDefault: row.isDefault,
});

const nameTaken = (name: string) =>
    new HttpError(`A field set named "${name}" already exists for this module. Choose another name.`, StatusCodes.CONFLICT, {
        code: 'EXPORT_FIELD_SET_NAME_TAKEN',
        errors: [{ path: ['name'], message: 'This name is already used.' }],
    });

const stale = () => new HttpError('This field set was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

/** Keys the module can't export (unknown to its form and record columns). Pure. */
export function unknownKeys(keys: readonly string[], known: ReadonlySet<string>): string[] {
    return keys.filter((k) => !known.has(k));
}

type Db = Pick<TransactionClient, 'exportFieldSet'>;

export interface ExportFieldSetsDeps {
    db: Db;
    transaction<T>(fn: (tx: Db) => Promise<T>): Promise<T>;
    audit(tx: Db, entry: AuditEntry): Promise<void>;
    configs(): Promise<FormConfigsPayload>;
}

const defaultDeps: ExportFieldSetsDeps = {
    db: prisma,
    transaction: (fn) => runInTransaction((tx) => fn(tx)),
    audit: (tx, entry) => auditService.record(tx as TransactionClient, entry),
    configs: () => formConfigService.getAllConfigs(true),
};

export function createExportFieldSetsService(deps: ExportFieldSetsDeps = defaultDeps) {
    /** New keys must be columns the module has today (saved ones may outlive their field). */
    async function assertKnown(module: CrmModuleKey, keys: readonly string[]): Promise<void> {
        const known = new Set(exportColumnCatalog(await deps.configs(), module).map((c) => c.key));
        const bad = unknownKeys(keys, known);
        if (bad.length) {
            throw new HttpError(`These fields are not on the ${module} form: ${bad.slice(0, 5).join(', ')}.`, StatusCodes.BAD_REQUEST, {
                code: 'VALIDATION_ERROR',
                errors: [{ path: ['fieldKeys'], message: 'Some fields are no longer on the form. Reload and pick again.' }],
            });
        }
    }

    async function clearOtherDefaults(tx: Db, module: string, exceptId: string, username: string): Promise<void> {
        const others = (await tx.exportFieldSet.findMany({ where: { module, isDefault: true, NOT: { id: exceptId } } })) as ExportFieldSetRow[];
        for (const other of others) {
            await tx.exportFieldSet.updateMany({ where: { id: other.id }, data: { isDefault: false, updatedAt: new Date(), updatedBy: username } });
            await deps.audit(tx, { entityType: 'ExportFieldSet', entityId: other.id, action: 'UPDATE', changedBy: username, changes: { isDefault: { from: true, to: false } } });
        }
    }

    return {
        /** The module's sets, default first, then by name. */
        async list(module: FormModuleKey): Promise<ExportFieldSetDto[]> {
            const rows = (await deps.db.exportFieldSet.findMany({ where: { module }, orderBy: [{ isDefault: 'desc' }, { name: 'asc' }] })) as ExportFieldSetRow[];
            return rows.map(toFieldSetDto);
        },

        /** Every column the module can export, for the admin's picker. */
        async columns(module: CrmModuleKey): Promise<ExportColumnOption[]> {
            return exportColumnCatalog(await deps.configs(), module).map(({ key, label, group }) => ({ key, label, group }));
        },

        /** A set by id for an export of `module` (null when it's gone or of another module). */
        async find(id: string, module: FormModuleKey): Promise<ExportFieldSetRow | null> {
            const row = (await deps.db.exportFieldSet.findUnique({ where: { id } })) as ExportFieldSetRow | null;
            return row && row.module === module ? row : null;
        },

        async create(body: z.infer<typeof fieldSetCreateSchema>, user: AuthUser): Promise<ExportFieldSetDto> {
            await assertKnown(body.module, body.fieldKeys);
            try {
                const row = await deps.transaction(async (tx) => {
                    const count = await tx.exportFieldSet.count({ where: { module: body.module } });
                    if (count >= MAX_FIELD_SETS_PER_MODULE) {
                        throw new HttpError(`At most ${MAX_FIELD_SETS_PER_MODULE} field sets can be kept for a module. Delete one first.`, StatusCodes.CONFLICT, { code: 'EXPORT_FIELD_SET_LIMIT' });
                    }
                    const created = (await tx.exportFieldSet.create({
                        data: { module: body.module, name: body.name, fieldKeysJson: JSON.stringify(body.fieldKeys), isDefault: body.isDefault, createdBy: user.username },
                    })) as ExportFieldSetRow;
                    if (created.isDefault) await clearOtherDefaults(tx, created.module, created.id, user.username);
                    await deps.audit(tx, { entityType: 'ExportFieldSet', entityId: created.id, action: 'CREATE', changedBy: user.username, changes: auditSnapshot(created) });
                    return created;
                });
                return toFieldSetDto(row);
            } catch (err) {
                if (isUniqueViolation(err)) throw nameTaken(body.name);
                throw err;
            }
        },

        async update(id: string, body: z.infer<typeof fieldSetUpdateSchema>, user: AuthUser): Promise<ExportFieldSetDto> {
            const before = (await deps.db.exportFieldSet.findUnique({ where: { id } })) as ExportFieldSetRow | null;
            if (!before) throw HttpError.notFound('Field set not found');
            if (before.updatedAt.getTime() !== new Date(body.updatedAt).getTime()) throw stale();
            if (body.fieldKeys) {
                // Keys already saved may stay even when their field left the form; new ones must exist.
                const saved = new Set(parseFieldKeys(before.fieldKeysJson));
                await assertKnown(before.module as CrmModuleKey, body.fieldKeys.filter((k) => !saved.has(k)));
            }
            const name = body.name ?? before.name;
            try {
                const row = await deps.transaction(async (tx) => {
                    const done = await tx.exportFieldSet.updateMany({
                        where: { id, updatedAt: unchangedSince(before.updatedAt) },
                        data: {
                            name,
                            ...(body.fieldKeys ? { fieldKeysJson: JSON.stringify(body.fieldKeys) } : {}),
                            ...(body.isDefault !== undefined ? { isDefault: body.isDefault } : {}),
                            updatedAt: new Date(),
                            updatedBy: user.username,
                        },
                    });
                    if (done.count === 0) throw stale();
                    const after = (await tx.exportFieldSet.findUnique({ where: { id } })) as ExportFieldSetRow;
                    if (after.isDefault && !before.isDefault) await clearOtherDefaults(tx, after.module, id, user.username);
                    const changes = diffRecords(auditSnapshot(before), auditSnapshot(after));
                    if (Object.keys(changes).length > 0) await deps.audit(tx, { entityType: 'ExportFieldSet', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
                    return after;
                });
                return toFieldSetDto(row);
            } catch (err) {
                if (isUniqueViolation(err)) throw nameTaken(name);
                throw err;
            }
        },

        async remove(id: string, user: AuthUser): Promise<void> {
            const row = (await deps.db.exportFieldSet.findUnique({ where: { id } })) as ExportFieldSetRow | null;
            if (!row) throw HttpError.notFound('Field set not found');
            await deps.transaction(async (tx) => {
                await tx.exportFieldSet.deleteMany({ where: { id } });
                await deps.audit(tx, { entityType: 'ExportFieldSet', entityId: id, action: 'DELETE', changedBy: user.username, changes: auditSnapshot(row) });
            });
        },
    };
}

export const exportFieldSetsService = createExportFieldSetsService();
