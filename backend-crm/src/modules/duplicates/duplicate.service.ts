import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { assertRecordAccess, canDo, permissionDeniedMessage } from '../shared/accessControl.js';
import { FIELD_CATALOG } from './core/catalog.js';
import { validateModuleRules, type DuplicateRule, type DupModule } from './core/rules.js';
import { issueAck } from './duplicateAck.js';
import { findDuplicates, MAX_HITS_PER_RULE } from './duplicate.engine.js';
import { listMatches, matchContext } from './duplicate.errors.js';
import { loadRecordValues } from './duplicate.fields.js';
import type { DuplicateMatchDto } from './duplicate.types.js';
import { runWithDuplicatePolicy } from './duplicatePolicy.js';
import { duplicateCheckSchema, duplicateRulesTestSchema } from './duplicate.validator.js';
import { normaliseValues } from './match/normalise.js';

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

/** 400 for a field key a module's rules can't be on. */
function assertCatalogFields(module: DupModule, values: Record<string, unknown>): void {
    const unknown = Object.keys(values).filter((field) => !FIELD_CATALOG[module][field]);
    if (unknown.length > 0) {
        throw HttpError.badRequest(
            `Duplicates can't be checked on ${unknown.join(', ')}.`,
            unknown.map((field) => ({ message: `Duplicates can't be checked on ${field}.`, path: ['values', field] })),
        );
    }
}

/** Each field's values as compared (by the field's first method). */
function normalisedOf(module: DupModule, values: Record<string, unknown>): Record<string, string[]> {
    return Object.fromEntries(
        Object.entries(values).map(([field, raw]) => [field, normaliseValues(FIELD_CATALOG[module][field].methods[0], raw).map((v) => v.value)]),
    );
}

export const duplicateService = {
    /** POST /api/duplicates/check { module, recordId?, values, excludeRecords? } → DuplicateCheckResult. */
    async check(body: unknown, user: AuthUser): Promise<DuplicateCheckResult> {
        const input = duplicateCheckSchema.parse(body ?? {});
        const action = input.recordId ? 'edit' : 'create';
        if (!canDo(user, input.module, action)) throw HttpError.forbidden(permissionDeniedMessage(input.module, action));
        assertCatalogFields(input.module, input.values);
        if (input.recordId) {
            // Nobody may probe a record they can't edit.
            const stored = await loadRecordValues(prisma, input.module, input.recordId);
            if (!stored || stored.isDeleted) throw HttpError.notFound('Record not found');
            assertRecordAccess(user, stored.owner, input.module, 'edit');
        }
        const hits = await runWithDuplicatePolicy({ exclude: input.excludeRecords ?? [] }, () =>
            findDuplicates(prisma, { module: input.module, trigger: 'check', recordId: input.recordId, values: input.values }, user, { includeAllow: true }),
        );
        const ctx = await matchContext(prisma, hits);
        const { matches } = listMatches(hits, new Set(), ctx, MAX_HITS_PER_RULE);
        const warnRefs = hits.filter((h) => h.rule.action === 'warn').map((h) => h.ref);
        const token = warnRefs.length > 0 ? issueAck({ userId: user.id, module: input.module, recordId: input.recordId ?? null }, warnRefs) : null;
        return { matches, ackToken: token?.token ?? null, expiresAt: token?.expiresAt ?? null, normalised: normalisedOf(input.module, input.values) };
    },

    /** POST /api/admin/duplicate-rules/test { module, values, rules? } → { normalised, matches } (every action). */
    async testRules(body: unknown, user: AuthUser): Promise<{ normalised: Record<string, string[]>; matches: DuplicateMatchDto[] }> {
        const input = duplicateRulesTestSchema.parse(body ?? {});
        assertCatalogFields(input.module, input.values);
        let rules: DuplicateRule[] | undefined;
        if (input.rules) {
            const issues = validateModuleRules(input.module, input.rules);
            if (issues.length > 0) {
                throw HttpError.badRequest(issues[0].message, issues.map((issue) => ({ message: issue.message, path: ['rules', ...issue.path.map(String)] })));
            }
            rules = input.rules as DuplicateRule[];
        }
        const hits = await findDuplicates(prisma, { module: input.module, trigger: 'check', values: input.values }, user, { rules, includeAllow: true });
        const { matches } = listMatches(hits, new Set(), await matchContext(prisma, hits), MAX_HITS_PER_RULE);
        return { normalised: normalisedOf(input.module, input.values), matches };
    },
};
