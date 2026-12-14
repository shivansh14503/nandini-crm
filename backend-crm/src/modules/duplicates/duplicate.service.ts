import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { assertRecordAccess, canDo, permissionDeniedMessage } from '../shared/accessControl.js';
import type { ModuleFieldCatalog, ValueType } from './core/catalog.js';
import { validateModuleRules, withFieldSpecs, type DuplicateRule, type DupModule } from './core/rules.js';
import { issueAck } from './duplicateAck.js';
import { findDuplicates, MAX_HITS_PER_RULE } from './duplicate.engine.js';
import { listMatches, matchContext } from './duplicate.errors.js';
import { loadRecordValues } from './duplicate.fields.js';
import { permissionModuleOf, type DuplicateMatchDto } from './duplicate.types.js';
import { runWithDuplicatePolicy } from './duplicatePolicy.js';
import { duplicateCheckSchema, duplicateRuleFieldsQuerySchema, duplicateRulesTestSchema } from './duplicate.validator.js';
import { loadDuplicateRules, loadRuleFieldCatalog } from './duplicateRules.setting.js';
import { normaliseFieldValues, normaliseValues } from './match/normalise.js';

/**
 * Duplicate rules (DAT-01): the read-only checks. POST /api/duplicates/check (the forms' as-you-type matches, every
 * action) and POST /api/admin/duplicate-rules/test (the admin page's test panel, on a draft rule list). No locks; the
 * save runs the authoritative check.
 */

export interface DuplicateCheckResult {
    matches: DuplicateMatchDto[];
    /** Covers the warn matches: send it in `X-Duplicate-Ack` to save past them (the save re-verifies it). */
    ackToken: string | null;
    expiresAt: string | null;
    /** Each field's values as the rules compare them (E.164, lower-cased email…). */
    normalised: Record<string, string[]>;
}

/** 400 for a field key a module's rules can't be on (`fields`: the module's rule fields, CRM-462). */
function assertCatalogFields(fields: ModuleFieldCatalog, values: Record<string, unknown>): void {
    const unknown = Object.keys(values).filter((field) => !fields[field]);
    if (unknown.length > 0) {
        throw HttpError.badRequest(
            `Duplicates can't be checked on ${unknown.join(', ')}.`,
            unknown.map((field) => ({ message: `Duplicates can't be checked on ${field}.`, path: ['values', field] })),
        );
    }
}

/** Each field's values as compared (by the field's first method; a "Same value" field by its kind). */
function normalisedOf(fields: ModuleFieldCatalog, values: Record<string, unknown>): Record<string, string[]> {
    return Object.fromEntries(
        Object.entries(values).map(([field, raw]) => {
            const def = fields[field];
            const list = def.valueType ? normaliseFieldValues(def.valueType, raw) : normaliseValues(def.methods[0], raw);
            return [field, list.map((v) => v.value)];
        }),
    );
}

/** A field an enabled rule is on: its form label, whether it is a custom field, and for "Same value" fields its kind. */
export interface RuleFieldDto {
    key: string;
    label: string;
    custom: boolean;
    valueType?: ValueType;
}

export const duplicateService = {
    /** POST /api/duplicates/check { module, recordId?, values, excludeRecords? } → DuplicateCheckResult. */
    async check(body: unknown, user: AuthUser): Promise<DuplicateCheckResult> {
        const input = duplicateCheckSchema.parse(body ?? {});
        const action = input.recordId ? 'edit' : 'create';
        if (!canDo(user, permissionModuleOf(input.module), action)) throw HttpError.forbidden(permissionDeniedMessage(permissionModuleOf(input.module), action));
        const fields = (await loadRuleFieldCatalog())[input.module];
        assertCatalogFields(fields, input.values);
        if (input.recordId) {
            // Nobody may probe a record they can't edit.
            const stored = await loadRecordValues(prisma, input.module, input.recordId);
            if (!stored || stored.isDeleted) throw HttpError.notFound('Record not found');
            assertRecordAccess(user, stored.owner, permissionModuleOf(input.module), 'edit');
        }
        const hits = await runWithDuplicatePolicy({ exclude: input.excludeRecords ?? [] }, () =>
            findDuplicates(prisma, { module: input.module, trigger: 'check', recordId: input.recordId, values: input.values }, user, { includeAllow: true }),
        );
        const ctx = await matchContext(prisma, hits);
        const { matches } = listMatches(hits, new Set(), ctx, MAX_HITS_PER_RULE);
        const warnRefs = hits.filter((h) => h.rule.action === 'warn').map((h) => h.ref);
        const token = warnRefs.length > 0 ? issueAck({ userId: user.id, module: input.module, recordId: input.recordId ?? null }, warnRefs) : null;
        return { matches, ackToken: token?.token ?? null, expiresAt: token?.expiresAt ?? null, normalised: normalisedOf(fields, input.values) };
    },

    /**
     * GET /api/duplicates/rule-fields?module= → { fields }: the fields the module's enabled rules are on (label, custom
     * field or not, a "Same value" field's kind), so a form checks them as they are typed (CRM-462). Anyone who may create or edit records
     * of the module.
     */
    async ruleFields(query: unknown, user: AuthUser): Promise<{ fields: RuleFieldDto[] }> {
        const { module } = duplicateRuleFieldsQuerySchema.parse(query ?? {});
        if (!canDo(user, permissionModuleOf(module), 'create') && !canDo(user, permissionModuleOf(module), 'edit')) {
            throw HttpError.forbidden(permissionDeniedMessage(permissionModuleOf(module), 'edit'));
        }
        const [rules, catalog] = await Promise.all([loadDuplicateRules(), loadRuleFieldCatalog()]);
        const keys = [...new Set(rules.modules[module].filter((rule) => rule.enabled).map((rule) => rule.field))];
        return {
            fields: keys.flatMap((key) => {
                const def = catalog[module][key];
                return def ? [{ key, label: def.label, custom: def.custom === true, ...(def.valueType ? { valueType: def.valueType } : {}) }] : [];
            }),
        };
    },

    /** POST /api/admin/duplicate-rules/test { module, values, rules? } → { normalised, matches } (every action). */
    async testRules(body: unknown, user: AuthUser): Promise<{ normalised: Record<string, string[]>; matches: DuplicateMatchDto[] }> {
        const input = duplicateRulesTestSchema.parse(body ?? {});
        const fields = (await loadRuleFieldCatalog())[input.module];
        assertCatalogFields(fields, input.values);
        let rules: DuplicateRule[] | undefined;
        if (input.rules) {
            const issues = validateModuleRules(input.module, input.rules, { fields });
            if (issues.length > 0) {
                throw HttpError.badRequest(issues[0].message, issues.map((issue) => ({ message: issue.message, path: ['rules', ...issue.path.map(String)] })));
            }
            rules = withFieldSpecs(input.rules as DuplicateRule[], fields);
        }
        const hits = await findDuplicates(prisma, { module: input.module, trigger: 'check', values: input.values }, user, { rules, includeAllow: true });
        const { matches } = listMatches(hits, new Set(), await matchContext(prisma, hits), MAX_HITS_PER_RULE);
        return { normalised: normalisedOf(fields, input.values), matches };
    },
};
