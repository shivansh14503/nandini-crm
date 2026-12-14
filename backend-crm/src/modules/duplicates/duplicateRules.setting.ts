import { z } from 'zod';
import { logger } from '../../config/logger.js';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { importMemo } from '../../services/importScope.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { compileRulesDoc, defaultRulesDoc, RULES_DOC_VERSION, validateRulesDoc, type CompiledRules, type DupModule, type DuplicateRulesDoc } from './core/rules.js';

/**
 * Duplicate rules (DAT-01, Jira CRM-258): one company setting, `data.duplicateRules` (Admin › Data › Duplicate Rules),
 * through the settings registry: GET / PUT / DELETE /api/admin/settings/data.duplicateRules with `clientVersion`
 * (409 SETTING_VERSION_CONFLICT), the Redis cache and the Setting audit diff.
 *
 * Read leniently (any list per module) and compiled per module: a stored module list that no longer validates falls
 * back to that module's defaults only, instead of the settings service resetting the whole document.
 */

type Db = TransactionClient | typeof prisma;

const lenientDocSchema = z.object({
    // 1 and 2 are read and upgraded (`upgradeRulesDoc`); a save must send the current version.
    version: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    modules: z.record(z.string(), z.array(z.unknown())),
}) as unknown as z.ZodType<DuplicateRulesDoc>;

const strictDocSchema = (lenientDocSchema as z.ZodType<DuplicateRulesDoc>).superRefine((doc, ctx) => {
    if (doc.version !== RULES_DOC_VERSION) {
        ctx.addIssue({ code: 'custom', path: ['version'], message: 'These rules were opened on an older version of the page. Reload it and save again.' });
        return;
    }
    for (const issue of validateRulesDoc(doc)) ctx.addIssue({ code: 'custom', path: ['modules', ...issue.path], message: issue.message });
});

export const DUPLICATE_RULES_SETTING = defineSetting<DuplicateRulesDoc>({
    key: 'data.duplicateRules',
    area: 'data',
    label: 'Duplicate rules',
    schema: lenientDocSchema,
    saveSchema: strictDocSchema,
    defaultValue: defaultRulesDoc,
});

let memo: { json: string; compiled: CompiledRules } | null = null;

/** Compiles a stored document, memoised by its JSON (logs the modules that fell back to their defaults). */
export function compileStoredRules(doc: DuplicateRulesDoc): CompiledRules {
    const json = JSON.stringify(doc);
    if (memo?.json === json) return memo.compiled;
    const compiled = compileRulesDoc(doc);
    if (compiled.fallbacks.length > 0) {
        logger.warn({ modules: compiled.fallbacks }, `Duplicate rules: stored rules for ${compiled.fallbacks.join(', ')} no longer valid; defaults apply`);
    }
    memo = { json, compiled };
    return compiled;
}

/**
 * The rules in force. Inside a write pass its transaction as `db`: the read then fails closed (a read error throws and
 * rolls the write back) and a cache miss takes no second connection. Read once per import (`importMemo`).
 */
export function loadDuplicateRules(db?: Db): Promise<CompiledRules> {
    return importMemo('duplicateRules', async () => compileStoredRules(await settingsService.read(DUPLICATE_RULES_SETTING, db)));
}

/** The import entities with a bulk save (one set of statements for many rows), and their rules' module. */
const BULK_MODULES: Record<string, DupModule> = { organizations: 'organizations', contacts: 'contacts', products: 'products' };

/**
 * Whether an import entity may use its bulk save. The bulk writers check a chunk with the rules in force
 * (`findDuplicatesBatch`), except similar-name (`fuzzyName`) rules, which aren't batched: while one is on for that
 * module, the rows go through the create path one by one. Entities without a bulk save: true.
 */
export async function bulkSaveAllowed(entity: string, db?: Db): Promise<boolean> {
    const module = BULK_MODULES[entity];
    if (!module) return true;
    const compiled = await loadDuplicateRules(db);
    return !compiled.modules[module].some((rule) => rule.enabled && rule.method === 'fuzzyName');
}
