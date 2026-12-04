import { z } from 'zod';
import { logger } from '../../config/logger.js';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { importMemo } from '../../services/importScope.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { compileRulesDoc, defaultRulesDoc, rulesEqualDefaults, validateRulesDoc, type CompiledRules, type DupModule, type DuplicateRulesDoc } from './core/rules.js';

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
    version: z.literal(1),
    modules: z.record(z.string(), z.array(z.unknown())),
}) as unknown as z.ZodType<DuplicateRulesDoc>;

const strictDocSchema = (lenientDocSchema as z.ZodType<DuplicateRulesDoc>).superRefine((doc, ctx) => {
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

/** The import entities whose bulk save (one set of statements for many rows) checks duplicates itself. */
const BULK_MODULES: Record<string, DupModule> = { organizations: 'organizations', contacts: 'contacts', products: 'products' };

/**
 * Whether an import entity may use its bulk save: only while that module's rules behave exactly as the defaults, which
 * is what the bulk writers check by hand. Otherwise the row-by-row path runs the rules. Entities without a bulk save: true.
 */
export async function bulkMatchesRules(entity: string, db?: Db): Promise<boolean> {
    const module = BULK_MODULES[entity];
    if (!module) return true;
    const compiled = await loadDuplicateRules(db);
    return rulesEqualDefaults(compiled.modules[module], module);
}
