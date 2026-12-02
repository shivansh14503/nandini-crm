import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { CACHE_KEYS, cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { COMPANY_SETTINGS_NAMESPACE, findSetting, listSettings, type AdminAreaKey, type SettingDefinition } from './settings.registry.js';
import { listSettingsQuerySchema, resetSettingSchema, saveSettingSchema, settingKeyParamSchema } from './settings.validator.js';

/**
 * Company settings of the registry (admin plan F-01): one `ModuleSetting` row per setting under the `company`
 * namespace; no row = the default. Read through one guarded Redis key per setting, because the API and the BullMQ
 * workers (another process) both read settings; saves and resets drop the key after their transaction commits.
 * Every save carries the version the admin's screen showed (`clientVersion`): a newer stored version answers
 * 409 SETTING_VERSION_CONFLICT instead of overwriting it. Every change is audited (entity `Setting`, Configuration).
 */

export interface StoredSetting {
    valueJson: string;
    version: number;
    updatedBy: string | null;
    updatedAt: string;
}

export interface SettingDto {
    key: string;
    area: AdminAreaKey;
    label: string;
    value: unknown;
    /** Nothing saved (or the saved value no longer parses): `value` is the default. */
    isDefault: boolean;
    /** Send back as `clientVersion` on save / reset; null while nothing is saved. */
    version: number | null;
    updatedBy: string | null;
    updatedAt: string | null;
}

/** `cache:lookups:settings:<key>`: the stored row (or null), JSON, guarded, 1 h. */
export const settingCacheKey = (key: string) => CACHE_KEYS.lookups(`settings:${key}`);
const CACHE_TTL_SECONDS = 3600;

type Db = TransactionClient | typeof prisma;
const where = (key: string) => ({ module_key: { module: COMPANY_SETTINGS_NAMESPACE, key } });

async function readRow(db: Db, key: string): Promise<StoredSetting | null> {
    const row = await db.moduleSetting.findUnique({ where: where(key) });
    return row ? { valueJson: row.valueJson, version: row.version, updatedBy: row.updatedBy, updatedAt: row.updatedAt.toISOString() } : null;
}

/** The stored row through the cache; a miss reads it with `db` (a write's own transaction, so it takes no other connection). */
const cachedRow = (key: string, db: Db = prisma) => cacheService.getOrSetGuarded(settingCacheKey(key), CACHE_TTL_SECONDS, () => readRow(db, key));

/** The stored value when it still parses against the setting's schema, else undefined (logged). Pure apart from the log. */
export function parseStored<T>(definition: SettingDefinition<T>, row: StoredSetting | null): T | undefined {
    if (!row) return undefined;
    try {
        const parsed = definition.schema.safeParse(JSON.parse(row.valueJson));
        if (parsed.success) return parsed.data;
    } catch {
        // Not JSON: same as a value that fails the schema.
    }
    logger.warn({ setting: definition.key }, 'Stored setting no longer matches its schema; using the default');
    return undefined;
}

export function toSettingDto(definition: SettingDefinition<unknown>, row: StoredSetting | null): SettingDto {
    const stored = parseStored(definition, row);
    return {
        key: definition.key,
        area: definition.area,
        label: definition.label,
        value: stored === undefined ? definition.defaultValue() : stored,
        isDefault: stored === undefined,
        version: row?.version ?? null,
        updatedBy: row?.updatedBy ?? null,
        updatedAt: row?.updatedAt ?? null,
    };
}

function definitionOf(key: string): SettingDefinition<unknown> {
    const definition = findSetting(key);
    if (!definition) throw HttpError.notFound(`There is no setting "${key}".`);
    return definition;
}

/** 409 unless the stored version is the one the admin's screen showed. Pure. */
export function assertFreshVersion(row: StoredSetting | null, clientVersion: number | null, label: string): void {
    if (row && row.version !== clientVersion) {
        throw new HttpError(
            `${row.updatedBy ?? 'Another admin'} changed ${label} after you opened it. Reload to see their version, then make your changes again.`,
            409,
            { code: 'SETTING_VERSION_CONFLICT' },
        );
    }
    if (!row && clientVersion !== null) {
        throw new HttpError(`${label} was reset to its default after you opened it. Reload, then make your changes again.`, 409, {
            code: 'SETTING_VERSION_CONFLICT',
        });
    }
}

const isPlainObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Audit changes between two values: a field diff for object values, else `{ value: { from, to } }`. Pure. */
export function settingChanges(definition: SettingDefinition<unknown>, from: unknown, to: unknown): Record<string, unknown> {
    const diff = isPlainObject(from) && isPlainObject(to) ? diffRecords(from, to) : { value: { from, to } };
    return { ...diff, _meta: { label: definition.label, area: definition.area } };
}

export const settingsService = {
    /**
     * The value a feature runs with: the stored value, or the default when nothing is saved or the stored value no
     * longer passes the schema. Throws only when the database can't be read (Redis down falls back to the database).
     * Inside a transaction pass it as `db`, so a cache miss reads on that connection instead of another from the pool.
     */
    async read<T>(definition: SettingDefinition<T>, db?: Db): Promise<T> {
        const stored = parseStored(definition, await cachedRow(definition.key, db));
        return stored === undefined ? definition.defaultValue() : stored;
    },

    /** GET /api/admin/settings[?area=]: every registered setting (of one area) with its value and version. */
    async list(query: unknown): Promise<SettingDto[]> {
        const { area } = listSettingsQuerySchema.parse(query ?? {});
        return Promise.all(listSettings(area).map(async (d) => toSettingDto(d, await cachedRow(d.key))));
    },

    /** GET /api/admin/settings/:key */
    async get(params: unknown): Promise<SettingDto> {
        const definition = definitionOf(settingKeyParamSchema.parse(params).key);
        return toSettingDto(definition, await cachedRow(definition.key));
    },

    /** PUT /api/admin/settings/:key { value, clientVersion }: replaces the value. Saving the stored value writes nothing. */
    async save(params: unknown, body: unknown, user: AuthUser): Promise<SettingDto> {
        const definition = definitionOf(settingKeyParamSchema.parse(params).key);
        const { clientVersion, value: raw } = saveSettingSchema.parse(body);
        // Errors point at `value.<field>` so a form can mark the field.
        const { value } = z.object({ value: definition.schema }).parse({ value: raw });
        const valueJson = JSON.stringify(value);
        const { row, written } = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [`setting:${definition.key}`]);
            const before = await readRow(tx, definition.key);
            assertFreshVersion(before, clientVersion, definition.label);
            if (before?.valueJson === valueJson) return { row: before, written: false };
            await tx.moduleSetting.upsert({
                where: where(definition.key),
                create: { module: COMPANY_SETTINGS_NAMESPACE, key: definition.key, valueJson, version: 1, updatedBy: user.username },
                update: { valueJson, version: (before?.version ?? 0) + 1, updatedBy: user.username },
            });
            const from = parseStored(definition, before) ?? definition.defaultValue();
            await auditService.record(tx, {
                entityType: 'Setting',
                entityId: definition.key,
                action: before ? 'UPDATE' : 'CREATE',
                changedBy: user.username,
                changes: settingChanges(definition, from, value),
            });
            return { row: await readRow(tx, definition.key), written: true };
        });
        if (written) await cacheService.invalidate(settingCacheKey(definition.key));
        return toSettingDto(definition, row);
    },

    /** DELETE /api/admin/settings/:key { clientVersion }: back to the default. Nothing saved: nothing to do. */
    async reset(params: unknown, body: unknown, user: AuthUser): Promise<SettingDto> {
        const definition = definitionOf(settingKeyParamSchema.parse(params).key);
        const { clientVersion } = resetSettingSchema.parse(body ?? {});
        const written = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [`setting:${definition.key}`]);
            const before = await readRow(tx, definition.key);
            if (!before) return false;
            assertFreshVersion(before, clientVersion, definition.label);
            await tx.moduleSetting.delete({ where: where(definition.key) });
            await auditService.record(tx, {
                entityType: 'Setting',
                entityId: definition.key,
                action: 'DELETE',
                changedBy: user.username,
                changes: settingChanges(definition, parseStored(definition, before) ?? null, definition.defaultValue()),
            });
            return true;
        });
        if (written) await cacheService.invalidate(settingCacheKey(definition.key));
        return toSettingDto(definition, null);
    },
};
