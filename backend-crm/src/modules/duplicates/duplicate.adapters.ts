import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { checkOrganizationUniqueQuerySchema } from '../organizations/organization.validator.js';
import type { DuplicateRule, DupModule } from './core/rules.js';
import { findDuplicates } from './duplicate.engine.js';
import { listMatches, matchContext } from './duplicate.errors.js';
import { duplicateMessage } from './duplicate.messages.js';
import type { DuplicateHit, DuplicateMatchDto } from './duplicate.types.js';
import { runWithDuplicatePolicy } from './duplicatePolicy.js';
import { loadDuplicateRules } from './duplicateRules.setting.js';

/**
 * Duplicate rules (DAT-01): the organization form's older name check, GET /api/organizations/check-unique, keeps its
 * response shape and is answered by the rules engine (`organizationUniqueVerdict`), so it agrees with what a save
 * does. The suggestions list stays the organization service's. Records the caller can't open are never named.
 */

type Db = TransactionClient | typeof prisma;

/** The rules `ids` of a module, as stored (with `enable`, also the disabled ones, turned on). */
async function rulesById(db: Db, module: DupModule, ids: string[], enable = false): Promise<DuplicateRule[]> {
    const rules = (await loadDuplicateRules(db)).modules[module].filter((rule) => ids.includes(rule.id));
    return enable ? rules.map((rule) => ({ ...rule, enabled: true })) : rules;
}

/** The verdict part of GET /api/organizations/check-unique (the `suggestions` list is the organization service's). */
export interface OrganizationUniqueVerdict {
    exists: boolean;
    matchKind?: 'exact' | 'canonical' | 'gstNumber';
    field?: 'organizationName' | 'gstNumber';
    id?: string;
    accountCode?: string;
    organizationName?: string;
    matchedField?: 'organizationName' | 'tradeName';
    tradeName?: string | null;
    message?: string;
    /** The rule's action: only a block sets `exists`. */
    action?: 'block' | 'warn';
    /** False when the caller can't open the organization: no id, code or names then. */
    visible?: boolean;
    /** A warn match (an admin lowered the rule): shown, never blocks. */
    warning?: { field: 'organizationName' | 'gstNumber'; message: string; matchKind: string };
    /**
     * The records behind the verdict (its field and action, as a 409 lists them), so the form shows them with a link to
     * each one like every other duplicate note. Records the caller can't open carry no id or name.
     */
    matches?: DuplicateMatchDto[];
}

const HIDDEN_NAME_MESSAGE = "An organization with this name already exists (you can't open it).";

/**
 * GET /api/organizations/check-unique (deprecated) verdict, from the rules `organizations.legalName` / `.name` /
 * `.gstNumber`: `exists` only for a block; a warn match comes back as `warning`. A match the caller can't open names no
 * record.
 */
export async function organizationUniqueVerdict(query: unknown, user: AuthUser): Promise<OrganizationUniqueVerdict> {
    const { organizationName, gstNumber, excludeId } = checkOrganizationUniqueQuerySchema.parse(query ?? {});
    if (!organizationName && !gstNumber) return { exists: false };
    const rules = await rulesById(prisma, 'organizations', ['organizations.legalName', 'organizations.name', 'organizations.gstNumber']);
    const exclude = excludeId ? [{ module: 'organizations' as const, id: excludeId }] : [];
    const hits = await runWithDuplicatePolicy({ exclude }, () =>
        findDuplicates(prisma, { module: 'organizations', trigger: 'check', values: { organizationName, gstNumber } }, user, { rules }),
    );
    // As before: the name first, then the GST Number; a block before a warning.
    const rank = (h: DuplicateHit) => (h.rule.action === 'block' ? 0 : 2) + (h.field === 'organizationName' ? 0 : 1);
    const top = [...hits].filter((h) => h.rule.action !== 'allow').sort((a, b) => rank(a) - rank(b))[0];
    if (!top) return { exists: false };
    const same = hits.filter((h) => h.field === top.field && h.rule.action === top.rule.action);
    const ctx = await matchContext(prisma, same);
    const { shown } = ctx;
    const { matches } = listMatches(same, new Set(), ctx);
    const field = top.field === 'gstNumber' ? 'gstNumber' : 'organizationName';
    const matchKind = field === 'gstNumber' ? 'gstNumber' : top.matchKind === 'canonical' ? 'canonical' : 'exact';
    const message = !top.visible && field === 'organizationName' ? HIDDEN_NAME_MESSAGE : duplicateMessage(top, shown);
    if (top.rule.action === 'warn') return { exists: false, action: 'warn', visible: top.visible, warning: { field, message, matchKind }, matches };
    if (!top.visible) return { exists: true, matchKind, field, message, action: 'block', visible: false, matches };
    return {
        exists: true,
        matchKind,
        field,
        id: top.target.id,
        accountCode: top.target.code ?? '',
        organizationName: top.target.name,
        ...(field === 'organizationName' ? { matchedField: top.target.matchedField === 'tradeName' ? 'tradeName' : 'organizationName', tradeName: top.target.tradeName ?? null } : {}),
        message,
        action: 'block',
        visible: true,
        matches,
    };
}
