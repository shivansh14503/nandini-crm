import { z } from 'zod';
import { logger } from '../../config/logger.js';
import type { prisma, TransactionClient } from '../../config/prisma.js';
import { importMemo } from '../../services/importScope.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { liveFormFields } from '../shared/listQuery/listQuery.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { buildRuleFieldCatalog, type RuleFieldCatalog } from './core/catalog.js';
import {
    compileRulesDoc,
    defaultRulesDoc,
    DUP_MODULES,
    MATCH_METHODS,
    RULES_DOC_VERSION,
    validateRulesDoc,
    type CompiledRules,
    type DupModule,
    type DuplicateRulesDoc,
    type MatchMethod,
} from './core/rules.js';

/**
 * Duplicate rules (DAT-01, Jira CRM-258): one company setting, `data.duplicateRules` (Admin › Data › Duplicate Rules),
 * through the settings registry: GET / PUT / DELETE /api/admin/settings/data.duplicateRules with `clientVersion`
 * (409 SETTING_VERSION_CONFLICT), the Redis cache and the Setting audit diff.
 *
 * Read leniently (any list per module) and compiled per module: a stored module list that no longer validates falls
 * back to that module's defaults only, instead of the settings service resetting the whole document.
 *
 * A rule may be on any field of its module's form (CRM-462): the fixed catalog's fields with their own comparisons, and
 * every other active form field (built-in or custom) as "Same value" (`buildRuleFieldCatalog` over the form config).
 */

type Db = TransactionClient | typeof prisma;

const lenientDocSchema = z.object({
    // Older versions are read and upgraded (`upgradeRulesDoc`); a save must send the current version.
    version: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4)]),
    modules: z.record(z.string(), z.array(z.unknown())),
}) as unknown as z.ZodType<DuplicateRulesDoc>;

const strictDocSchema = (lenientDocSchema as z.ZodType<DuplicateRulesDoc>).superRefine((doc, ctx) => {
    if (doc.version !== RULES_DOC_VERSION) {
        ctx.addIssue({ code: 'custom', path: ['version'], message: 'These rules were opened on an older version of the page. Reload it and save again.' });
    }
});

/** The rule fields of every module, from a form config payload: the fixed catalog plus the forms' other live fields. */
export function ruleFieldCatalogOf(configs: FormConfigsPayload): RuleFieldCatalog {
    return buildRuleFieldCatalog(Object.fromEntries(DUP_MODULES.map((module) => [module, module === 'sub-opportunities' ? [] : liveFormFields(configs, module)]))).fields;
}

/** The rule fields in force (the form config is cached; read once per import). */
export function loadRuleFieldCatalog(): Promise<RuleFieldCatalog> {
    return importMemo('duplicateRuleFields', async () => ruleFieldCatalogOf(await formConfigService.getAllConfigs()));
}

export const DUPLICATE_RULES_SETTING = defineSetting<DuplicateRulesDoc>({
    key: 'data.duplicateRules',
    area: 'data',
    label: 'Duplicate rules',
    schema: lenientDocSchema,
    saveSchema: strictDocSchema,
    // The rules' fields are checked against the forms as they are now.
    validateSave: async (doc) => (doc.version === RULES_DOC_VERSION ? validateRulesDoc(doc, await loadRuleFieldCatalog()) : []).map((i) => ({ ...i, path: ['modules', ...i.path] })),
    defaultValue: defaultRulesDoc,
});

let memo: { json: string; compiled: CompiledRules } | null = null;

/**
 * Compiles a stored document against the rule fields in force, memoised by both (logs the modules that fell back to
 * their defaults, and the rules left out because their field is no longer on the form).
 */
export function compileStoredRules(doc: DuplicateRulesDoc, catalog: RuleFieldCatalog): CompiledRules {
    const json = JSON.stringify([doc, catalog]);
    if (memo?.json === json) return memo.compiled;
    const compiled = compileRulesDoc(doc, catalog);
    if (compiled.fallbacks.length > 0) {
        logger.warn({ modules: compiled.fallbacks }, `Duplicate rules: stored rules for ${compiled.fallbacks.join(', ')} no longer valid; defaults apply`);
    }
    if (compiled.dropped.length > 0) {
        logger.warn({ dropped: compiled.dropped }, 'Duplicate rules: rules on fields no longer on the form are not applied');
    }
    memo = { json, compiled };
    return compiled;
}

/**
 * The rules in force. Inside a write pass its transaction as `db`: the read then fails closed (a read error throws and
 * rolls the write back) and a cache miss takes no second connection. Read once per import (`importMemo`).
 */
export function loadDuplicateRules(db?: Db): Promise<CompiledRules> {
    return importMemo('duplicateRules', async () => {
        const [doc, catalog] = await Promise.all([settingsService.read(DUPLICATE_RULES_SETTING, db), loadRuleFieldCatalog()]);
        return compileStoredRules(doc, catalog);
    });
}

/** The import entities with a bulk save (one set of statements for many rows), and their rules' module. */
const BULK_MODULES: Record<string, DupModule> = { organizations: 'organizations', contacts: 'contacts', products: 'products' };

/** The comparisons the bulk save checks for a whole chunk (`findDuplicatesBatch`): all but similar names and "Same value". */
export const BULK_METHODS: ReadonlySet<MatchMethod> = new Set(MATCH_METHODS.filter((m) => m !== 'fuzzyName' && m !== 'value'));

/**
 * Whether an import entity may use its bulk save. The bulk writers check a chunk with the rules in force
 * (`findDuplicatesBatch`), except similar-name (`fuzzyName`) and "Same value" (`value`) rules, which aren't batched:
 * while one is on for that module, the rows go through the create path one by one. Entities without a bulk save: true.
 */
export async function bulkSaveAllowed(entity: string, db?: Db): Promise<boolean> {
    const module = BULK_MODULES[entity];
    if (!module) return true;
    const compiled = await loadDuplicateRules(db);
    return compiled.modules[module].every((rule) => !rule.enabled || BULK_METHODS.has(rule.method));
}
