import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { checkLeadDuplicatesQuerySchema } from '../leads/lead.validator.js';
import type { ExistingRecordMatch, LeadDuplicateCheck } from '../leads/lead.service.js';
import { checkOrganizationUniqueQuerySchema } from '../organizations/organization.validator.js';
import { canDo, permissionDeniedMessage } from '../shared/accessControl.js';
import type { TaxIdField, TaxIdHolder, TaxIdOwner, TaxIds } from '../shared/taxIdentifiers.js';
import type { DuplicateRule, DupModule } from './core/rules.js';
import { findDuplicates } from './duplicate.engine.js';
import { listMatches, matchContext } from './duplicate.errors.js';
import { duplicateMessage } from './duplicate.messages.js';
import type { DuplicateHit, DuplicateMatchDto } from './duplicate.types.js';
import { runWithDuplicatePolicy } from './duplicatePolicy.js';
import { loadDuplicateRules } from './duplicateRules.setting.js';

/**
 * Duplicate rules (DAT-01): the three older check endpoints, deprecated and kept for one release with their response
 * shapes, now answered by the rules engine (so they agree with what a save does):
 *
 *   GET /api/leads/check-duplicates        → `legacyCheckDuplicates`
 *   GET /api/lookups/tax-id-holders        → `taxIdHoldersViaRules`
 *   GET /api/organizations/check-unique    → `organizationUniqueVerdict` (the suggestions list stays the service's)
 *
 * Records the caller can't open are never named.
 */

type Db = TransactionClient | typeof prisma;

/** Matches reported per mobile number / email (as before). */
const LEGACY_MAX_MATCHES = 5;
const ENTITY_TYPE: Partial<Record<DupModule, ExistingRecordMatch['entityType']>> = { leads: 'Lead', contacts: 'Contact', organizations: 'Organization' };
const EXCLUDE_MODULE: Record<'lead' | 'contact' | 'organization', DupModule> = { lead: 'leads', contact: 'contacts', organization: 'organizations' };

/** The rules `ids` of a module, as stored (with `enable`, also the disabled ones, turned on). */
async function rulesById(db: Db, module: DupModule, ids: string[], enable = false): Promise<DuplicateRule[]> {
    const rules = (await loadDuplicateRules(db)).modules[module].filter((rule) => ids.includes(rule.id));
    return enable ? rules.map((rule) => ({ ...rule, enabled: true })) : rules;
}

const toExistingMatch = (hit: DuplicateHit): ExistingRecordMatch | null => {
    const entityType = ENTITY_TYPE[hit.target.module];
    if (!entityType || !hit.visible) return null;
    return {
        entityType,
        id: hit.target.id,
        code: hit.target.code ?? '',
        name: hit.target.name,
        ...(hit.target.organizationName ? { organizationName: hit.target.organizationName } : {}),
    };
};

/**
 * GET /api/leads/check-duplicates ?mobile&emails&excludeId&excludeType (deprecated): the lead / contact form's
 * "already on" notice, from the rules `leads.mobile` / `.email` (or `contacts.…` for a contact), disabled ones
 * included. Lead targets are open leads only, and phone numbers match on their E.164 forms (no last-10-digits rule
 * outside +91). Records the caller can't open are left out. Needs Create or Edit on Leads (Contacts for a contact).
 */
export async function legacyCheckDuplicates(query: unknown, user: AuthUser): Promise<LeadDuplicateCheck> {
    const { mobile, emails, excludeId, excludeType = 'lead' } = checkLeadDuplicatesQuerySchema.parse(query ?? {});
    const module: DupModule = excludeType === 'contact' ? 'contacts' : 'leads';
    if (!canDo(user, module, 'create') && !canDo(user, module, 'edit')) throw HttpError.forbidden(permissionDeniedMessage(module, 'create'));
    const result: LeadDuplicateCheck = { mobileMatches: [], emailMatches: {} };
    if (!mobile && !emails?.length) return result;

    const rules = await rulesById(prisma, module, [`${module}.mobile`, `${module}.email`], true);
    const exclude = excludeId ? [{ module: EXCLUDE_MODULE[excludeType], id: excludeId }] : [];
    const hits = await runWithDuplicatePolicy({ exclude }, () =>
        findDuplicates(prisma, { module, trigger: 'check', values: { mobile, emailAddress: emails ?? [] } }, user, { rules, includeAllow: true }),
    );
    for (const hit of hits) {
        const match = toExistingMatch(hit);
        if (!match) continue;
        const list = hit.field === 'mobile' ? result.mobileMatches : (result.emailMatches[hit.value] ??= []);
        if (list.length < LEGACY_MAX_MATCHES && !list.some((m) => m.entityType === match.entityType && m.id === match.id)) list.push(match);
    }
    return result;
}

const TAX_MODULE: Record<TaxIdOwner, DupModule> = { organization: 'organizations', lead: 'leads' };

export interface TaxIdHolderVerdict extends TaxIdHolder {
    /** Block: the save is refused; warn: the user may save after confirming. */
    action: 'block' | 'warn';
    /** False when the caller can't open the record: `holder` then names none. */
    visible: boolean;
}

/** "organization \"ACME\"" (as the old check named holders), or "a record you can't open". */
function holderName(hit: DuplicateHit): string {
    if (!hit.visible) return "a record you can't open";
    const { module, name, organizationName, code } = hit.target;
    if (module === 'organizations') return `organization "${name}"`;
    return code ? `lead ${code} (${organizationName || name})` : `lead "${organizationName || name}"`;
}

/**
 * GET /api/lookups/tax-id-holders (deprecated): which of these GST Number / PAN values another record of `owner` holds,
 * from the rules `<module>.gstNumber` / `.pan` (enabled block / warn ones). One holder per field, as before, plus its
 * `action` and `visible`.
 */
export async function taxIdHoldersViaRules(db: Db, owner: TaxIdOwner, ids: TaxIds, excludeId: string | undefined, user: AuthUser): Promise<TaxIdHolderVerdict[]> {
    const module = TAX_MODULE[owner];
    const values = { gstNumber: ids.gstNumber, ...(owner === 'lead' ? {} : { panNumber: ids.panNumber }) };
    if (!values.gstNumber && !values.panNumber) return [];
    const rules = await rulesById(db, module, [`${module}.gstNumber`, `${module}.pan`]);
    const exclude = excludeId ? [{ module, id: excludeId }] : [];
    const hits = await runWithDuplicatePolicy({ exclude }, () => findDuplicates(db, { module, trigger: 'check', values }, user, { rules }));
    const { shown } = await matchContext(db, []);
    const out: TaxIdHolderVerdict[] = [];
    for (const field of ['gstNumber', 'panNumber'] as TaxIdField[]) {
        const hit = hits.find((h) => h.field === field && h.rule.action !== 'allow');
        if (!hit) continue;
        out.push({
            field,
            value: hit.value,
            holder: holderName({ ...hit, target: { ...hit.target, code: shown.has('lead') ? hit.target.code : null } }),
            message: duplicateMessage(hit, shown),
            action: hit.rule.action === 'block' ? 'block' : 'warn',
            visible: hit.visible,
        });
    }
    return out;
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
