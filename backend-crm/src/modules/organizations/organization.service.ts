import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { recentViewsService } from '../../services/recentViews.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { PaginatedResult } from '../../utils/apiResponse.js';
import { generateEntityCode } from '../../utils/codeGenerator.js';
import { HttpError } from '../../utils/httpError.js';
import { daysAgo, nullable, serializeCustomFields, stringifyStringArray } from '../../utils/mappers.js';
import {
    duplicateOrganizationMessage,
    extractCoreOrgName,
    findSimilarOrganizations,
    isDuplicateMatchKind,
    type OrgNameMatchField,
    type OrgNameMatchKind,
    type SimilarOrganizationResult,
} from '../../utils/organizationName.js';
import { parsePagination } from '../../utils/pagination.js';
import { isGstRegistrationType } from '../shared/registrationType.js';
import { assertNatureOfPartner, isPartnerCustomerType } from '../shared/customerType.js';
import { asPayload, checkModulePayload, loadModuleFieldConfig, validateModulePayload } from '../form-configs/customFieldValidator.js';
import { assertAssigneeValid, assertRecordAccess, buildAccessScopeWhere } from '../shared/accessControl.js';
import type { DuplicateRule } from '../duplicates/core/rules.js';
import { enforceDuplicateRules } from '../duplicates/duplicate.engine.js';
import { companyNameKey, dupLockKey } from '../duplicates/match/normalise.js';
import { ackChanges, restoreAckChanges } from '../shared/duplicateAudit.js';
import { emailsInclude, normalizeEmails, replaceEmails } from '../shared/entityEmails.js';
import { assertEmailsDeliverable, queueEmailVerification } from '../email-verification/emailVerification.service.js';
import { invalidateSyncedCaches, propagateOrganizationName, type NameSyncCounts } from '../shared/nameSync.js';
import { afterFollowUpCommit, renameOrganizationFollowUps } from '../activities/activity.followUp.js';
import type { ActivityCommitRow } from '../activities/activity.service.js';
import { loadFollowUpContext } from '../activities/activity.system.js';
import { codeSearchPrefix, gstSearchPrefix } from '../shared/searchTerms.js';
import type { PrefetchedLookups } from '../shared/prefetch.js';
import { assertDeletedRow, lockRecords, restoreData, runInTransaction, softDeleteData, type BulkDeleteResult } from '../shared/transactions.js';
import { toOrganizationDto, type OrganizationDto, type OrganizationRow } from './organization.mapper.js';
import { assertOrganizationEditable } from './organization.lock.js';
import { resolveAddressPlaces } from '../cities/cityAddresses.js';
import {
    ORGANIZATION_SORT_FIELDS,
    bulkStatusSchema,
    checkOrganizationUniqueQuerySchema,
    organizationInputSchema,
    organizationListQuerySchema,
    type OrganizationWriteInput,
} from './organization.validator.js';

const RECENT_ENTITY = 'organizations';
const DEFAULT_COUNTRY = 'IN';
const MAX_HIERARCHY_DEPTH = 25;
/** What every organization list row loads (also the server-side list's rows, organization.listQuery.ts). */
export const organizationListInclude = { corporateEmails: emailsInclude } as const;
const include = organizationListInclude;

const notFound = () => HttpError.notFound('Organization not found');
/** Columns `assertRecordAccess` reads. */
const OWNER_SELECT = { assignedTo: true, createdBy: true } as const;

export interface SimilarOrganizationMatch {
    id: string;
    accountCode: string;
    organizationName: string;
    tradeName: string | null;
    billingCity: string | null;
    billingState: string | null;
    accountStatus: string;
    gstNumber: string | null;
    matchKind: OrgNameMatchKind;
    /** Whether the legal name or the trade name matched. */
    matchedField: OrgNameMatchField;
}

// ── Name matching ────────────────────────────────────────────────────────────

const SUGGESTION_LIMIT = 6;
/** Upper bound on rows pulled for in-memory name comparison. */
export const NAME_CANDIDATE_LIMIT = 300;
export const NAME_CANDIDATE_SELECT = {
    id: true,
    accountCode: true,
    organizationName: true,
    tradeName: true,
    billingCity: true,
    billingState: true,
    accountStatus: true,
    gstNumber: true,
} as const satisfies Prisma.OrganizationSelect;
export type NameCandidate = Prisma.OrganizationGetPayload<{ select: typeof NAME_CANDIDATE_SELECT }>;

/** Words too common (or too often abbreviated) to narrow the candidate query on their own. */
const NON_DISTINCTIVE_TOKENS = new Set([
    'and', 'of', 'the', 'for', 'in', 'india', 'indian', 'group',
    'enterprises', 'industries', 'associates', 'international', 'technologies', 'solutions', 'services',
]);

/**
 * Substrings that every canonical / core / close match of `name` is very likely to contain, used to narrow the
 * SQL query before the precise in-memory comparison: the distinctive core tokens, plus a 3-letter stem of the
 * first one so a typo later in the word still finds the record.
 */
export function nameSearchTerms(name: string): string[] {
    const tokens = extractCoreOrgName(name).split(' ').filter((t) => t.length >= 2);
    const distinctive = tokens.filter((t) => !NON_DISTINCTIVE_TOKENS.has(t));
    const picked = (distinctive.length > 0 ? distinctive : tokens).sort((a, b) => b.length - a.length).slice(0, 3);
    const first = tokens[0];
    if (first && first.length > 3) picked.push(first.slice(0, 3));
    return [...new Set(picked)];
}

/** Organizations a name lookup leaves out: none, one id (the record being edited) or several (the duplicate rules' exclusions). */
export type NameLookupExclude = string | readonly string[] | undefined;

/** The `where` part that leaves out `exclude`. */
function notExcluded(exclude: NameLookupExclude): { id?: { notIn: string[] } } {
    const ids = exclude === undefined ? [] : typeof exclude === 'string' ? [exclude] : [...exclude];
    return ids.length > 0 ? { id: { notIn: ids } } : {};
}

/** Live organizations that could match `name` (SQL Server `contains` is case-insensitive), capped. Also the duplicate rules' candidates. */
export async function findNameCandidates(client: TransactionClient, name: string, exclude?: NameLookupExclude): Promise<NameCandidate[]> {
    const terms = nameSearchTerms(name);
    if (terms.length === 0) return [];
    return client.organization.findMany({
        where: {
            isDeleted: false,
            ...notExcluded(exclude),
            // Trade names are searched too: a new name may duplicate another organization's trade name.
            OR: terms.flatMap((term) => [{ organizationName: { contains: term } }, { tradeName: { contains: term } }]),
        },
        select: NAME_CANDIDATE_SELECT,
        orderBy: { organizationName: 'asc' },
        take: NAME_CANDIDATE_LIMIT,
    });
}

/**
 * Live organizations whose names match `name`, best first. An exact (case-insensitive, per the SQL collation)
 * match always leads, then canonical / core / prefix / fuzzy matches. `knownExact` is the caller's
 * `findExactNameMatch` result, when it already has one.
 */
async function rankNameMatches(
    client: TransactionClient,
    name: string,
    excludeId?: string,
    knownExact?: ExactNameMatch | null,
): Promise<SimilarOrganizationResult<NameCandidate>[]> {
    const exact = knownExact === undefined ? await findExactNameMatch(client, name, excludeId) : knownExact;
    const candidates = await findNameCandidates(client, name, excludeId);
    const ranked = findSimilarOrganizations(candidates, name, { limit: SUGGESTION_LIMIT + 1 }).filter((m) => m.record.id !== exact?.record.id);
    const lead = exact ? [{ ...exact, score: 1 }] : [];
    return [...lead, ...ranked].slice(0, SUGGESTION_LIMIT);
}

export interface ExactNameMatch {
    record: NameCandidate;
    matchKind: 'exact';
    matchedField: OrgNameMatchField;
}

/** The live organization whose legal name is exactly `name`; failing that, one whose trade name is. */
export async function findExactNameMatch(client: TransactionClient, name: string, exclude?: NameLookupExclude): Promise<ExactNameMatch | null> {
    const notSelf = notExcluded(exclude);
    // Sequential on purpose: a transaction client runs one query at a time.
    const exactName = await client.organization.findFirst({
        where: { organizationName: name, isDeleted: false, ...notSelf },
        select: NAME_CANDIDATE_SELECT,
    });
    if (exactName) return { record: exactName, matchKind: 'exact', matchedField: 'organizationName' };
    const exactTrade = await client.organization.findFirst({ where: { tradeName: name, isDeleted: false, ...notSelf }, select: NAME_CANDIDATE_SELECT });
    return exactTrade ? { record: exactTrade, matchKind: 'exact', matchedField: 'tradeName' } : null;
}

/**
 * The live organization with the same legal name as `name` (exact or canonical), if any. Also the duplicate rules'
 * `companyName` match against organizations (modules/duplicates).
 */
export async function findSameNamedOrganization(
    client: TransactionClient,
    name: string,
    exclude?: NameLookupExclude,
): Promise<SameNamedMatch | null> {
    // An exact match always ranks first, so the candidate query can't change the answer (CRM-170: one read less
    // per duplicate row, e.g. a file imported twice).
    const exact = await findExactNameMatch(client, name, exclude);
    if (exact) return exact;
    return duplicateAmongCandidates(await findNameCandidates(client, name, exclude), name);
}

/**
 * Without an exact match: the candidate (from `findNameCandidates`) that is the same legal name written differently,
 * if the best-ranked one is (as `rankNameMatches` ranks them). Also used by the import's bulk save.
 */
export function duplicateAmongCandidates(candidates: NameCandidate[], name: string): SameNamedMatch | null {
    const top = findSimilarOrganizations(candidates, name, { limit: SUGGESTION_LIMIT + 1 })[0];
    return top && isDuplicateMatchKind(top.matchKind) ? { record: top.record, matchKind: top.matchKind, matchedField: top.matchedField } : null;
}

export interface SameNamedMatch {
    record: NameCandidate;
    matchKind: 'exact' | 'canonical';
    matchedField: OrgNameMatchField;
}

/** Duplicate message for a match, naming the trade name when that's what matched. */
export const sameNameMessage = (match: SameNamedMatch) =>
    duplicateOrganizationMessage(match.matchKind, match.record.organizationName, { field: match.matchedField, tradeName: match.record.tradeName });

const toSimilarMatch = ({ record, matchKind, matchedField }: SimilarOrganizationResult<NameCandidate>): SimilarOrganizationMatch => ({
    id: record.id,
    accountCode: record.accountCode,
    organizationName: record.organizationName,
    tradeName: record.tradeName,
    billingCity: record.billingCity,
    billingState: record.billingState,
    accountStatus: record.accountStatus,
    gstNumber: record.gstNumber,
    matchKind,
    matchedField,
});

// ── Viewer flags ─────────────────────────────────────────────────────────────

/** The viewer's My Accounts / Recently Viewed flags of a row (also used by the server-side list). */
export async function viewerFlags(user: AuthUser) {
    const recentIds = new Set(await recentViewsService.list(user.id, RECENT_ENTITY));
    return (row: OrganizationRow) => ({
        isMyAccount: (row.assignedTo ?? row.createdBy) === user.username,
        isRecentlyViewed: recentIds.has(row.id),
    });
}

// ── Integrity checks (run inside the write transaction) ──────────────────────

// Name, GSTIN, PAN and email duplicates are the duplicate rules' job (modules/duplicates, DAT-01: `organizations.legalName`
// floor, `.name`, `.gstin`, `.pan`, `.email`). The import's bulk save still checks name, GSTIN and PAN itself, on the
// rules' lock keys, so it queues behind form saves (and behind the floor even when `.name` is lowered or off).

/** The name lock, keyed on the canonical name so "ABC Pvt Ltd" and "ABC Private Limited" queue behind each other. */
export const organizationNameLockKey = (name: string) => dupLockKey('org', companyNameKey(name));
export const organizationGstLockKey = (gstNumber: string) => dupLockKey('gstin', gstNumber);

/** The rule fields of an organization write: the GSTIN as stored (none unless GST-registered). */
const ruleValues = (input: OrganizationWriteInput): Record<string, unknown> => ({ ...input, gstNumber: gstFor(input) });

/**
 * Links `memberOf` (free text in the form) to the live organization with that exact name, if any.
 * Rejects links that would make an organization its own ancestor.
 */
async function resolveParentId(tx: TransactionClient, parentName: string | undefined, selfId?: string): Promise<string | null> {
    if (!parentName) return null;
    const parent = await tx.organization.findFirst({
        where: { organizationName: parentName, isDeleted: false, ...(selfId ? { NOT: { id: selfId } } : {}) },
        select: { id: true },
    });
    if (!parent || !selfId) return parent?.id ?? null;

    let cursor: string | null = parent.id;
    for (let depth = 0; cursor && depth < MAX_HIERARCHY_DEPTH; depth++) {
        if (cursor === selfId) {
            throw HttpError.badRequest('An organization cannot be a member of one of its own subsidiaries.', [
                { message: 'This parent would create a circular hierarchy.', path: ['memberOf'] },
            ]);
        }
        const node: { parentOrganizationId: string | null } | null = await tx.organization.findUnique({
            where: { id: cursor },
            select: { parentOrganizationId: true },
        });
        cursor = node?.parentOrganizationId ?? null;
    }
    return parent.id;
}

// ── Input → columns ──────────────────────────────────────────────────────────

interface Verification {
    verifiedAt: Date | null;
    verifiedBy: string | null;
}

/** Server-owned verification audit: stamped when switched on, cleared when switched off, kept otherwise. */
export function resolveVerification(input: OrganizationWriteInput, actor: AuthUser, existing?: { accountVerified: boolean } & Verification): Verification {
    if (!input.accountVerified) return { verifiedAt: null, verifiedBy: null };
    if (existing?.accountVerified) return { verifiedAt: existing.verifiedAt, verifiedBy: existing.verifiedBy };
    return { verifiedAt: new Date(), verifiedBy: actor.username };
}

export function toOrganizationData(
    input: OrganizationWriteInput,
    extras: { parentOrganizationId: string | null; verification: Verification; assignedTo: string | null },
): Omit<Prisma.OrganizationUncheckedCreateInput, 'accountCode' | 'createdBy'> {
    const billing = {
        address: nullable(input.billingAddress),
        city: nullable(input.billingCity),
        state: nullable(input.billingState),
        postalCode: nullable(input.billingPostalCode),
        country: input.billingCountry ?? DEFAULT_COUNTRY,
    };
    // "Copy address from billing" is enforced here rather than trusted from the client.
    const shipping = input.copyAddressFromBilling
        ? billing
        : {
              address: nullable(input.shippingAddress),
              city: nullable(input.shippingCity),
              state: nullable(input.shippingState),
              postalCode: nullable(input.shippingPostalCode),
              country: input.shippingCountry ?? DEFAULT_COUNTRY,
          };

    return {
        customDataJson: serializeCustomFields(input.customFields),
        organizationName: input.organizationName,
        // Mailing / trade names follow the organization name until set explicitly (as in the form).
        mailingName: input.mailingName ?? input.organizationName,
        tradeName: tradeNameOf(input),
        natureOfBusiness: nullable(input.natureOfBusiness),
        accountStatus: input.accountStatus,
        inactivityReason: input.accountStatus === 'Active' ? null : nullable(input.inactivityReason),
        typeOfEntity: nullable(input.typeOfEntity),
        customerType: nullable(input.customerType),
        // Only partner organizations keep one.
        natureOfPartner: isPartnerCustomerType(input.customerType) ? nullable(input.natureOfPartner) : null,
        sapCodeTallyId: nullable(input.sapCodeTallyId),
        showroomBranchCode: nullable(input.showroomBranchCode),
        leadSource: nullable(input.leadSource),
        memberOf: nullable(input.memberOf),
        parentOrganizationId: extras.parentOrganizationId,
        numberOfEmployees: nullable(input.numberOfEmployees),
        annualTurnover: nullable(input.annualTurnover),
        addDescriptionAndScope: nullable(input.addDescriptionAndScope),
        accountVerified: input.accountVerified,
        verifiedAt: extras.verification.verifiedAt,
        verifiedBy: extras.verification.verifiedBy,
        activeAmc: input.activeAmc,
        activeCloud: input.activeCloud,
        provideSupport: input.provideSupport,
        assignedTo: extras.assignedTo,

        billingAddress: billing.address,
        billingStreet: billing.address,
        billingCity: billing.city,
        billingState: billing.state,
        billingPostalCode: billing.postalCode,
        billingCountry: billing.country,
        billingLatitude: nullable(input.billingLatitude),

        shippingAddress: shipping.address,
        shippingStreet: shipping.address,
        shippingCity: shipping.city,
        shippingState: shipping.state,
        shippingPostalCode: shipping.postalCode,
        shippingCountry: shipping.country,
        shippingLongitude: nullable(input.shippingLongitude),
        copyAddressFromBilling: input.copyAddressFromBilling,

        registrationType: nullable(input.registrationType),
        panNumber: input.panNumber ?? null,
        msmeRegnNumber: input.msmeRegnNumber ?? null,
        accountName: nullable(input.accountName),
        bankName: nullable(input.bankName),
        ifscCode: input.ifscCode ?? null,
        gstNumber: gstFor(input),
        cinNo: input.cinNo ?? null,
        tanNumber: input.tanNumber ?? null,
        accountNo: nullable(input.accountNo),
        typeOfAccount: nullable(input.typeOfAccount),
        bankAddress: nullable(input.bankAddress),

        partnerCompaniesJson: stringifyStringArray(input.partnerCompanies),
    };
}

/** Trade names follow the organization name until set explicitly (as in the form). */
export const tradeNameOf = (input: Pick<OrganizationWriteInput, 'tradeName' | 'organizationName'>) => input.tradeName ?? input.organizationName;

/** Unregistered organizations carry no GSTIN (the form clears it too). */
export const gstFor = (input: OrganizationWriteInput): string | null => (isGstRegistrationType(input.registrationType) ? (input.gstNumber ?? null) : null);

/**
 * Inserts an organization (code, duplicate rules, parent link, emails, audit) inside the caller's transaction.
 * Used by `create` and by lead conversion; cache invalidation is the caller's job.
 */
export async function createOrganizationRecord(
    tx: TransactionClient,
    input: OrganizationWriteInput,
    user: AuthUser,
    lookups: PrefetchedLookups = {},
): Promise<OrganizationDto> {
    // Code first: its counter row lock queues concurrent creates before they take any other lock.
    const accountCode = await generateEntityCode(tx, 'ORG');
    const { acknowledged } = await enforceDuplicateRules(tx, { module: 'organizations', trigger: 'create', values: ruleValues(input) }, user);
    const assignedTo =
        (await assertAssigneeValid(tx, input.assignedTo, { path: 'assignedTo', activeUsernames: lookups.activeUsernames, actor: user, assignScope: lookups.assignScope, inherited: lookups.inheritedAssignee })) ?? user.username;
    const data = {
        ...(await resolveAddressPlaces(tx, 'organization', toOrganizationData(input, {
            parentOrganizationId: await resolveParentId(tx, input.memberOf),
            verification: resolveVerification(input, user),
            assignedTo,
        }))),
        accountCode,
        createdBy: user.username,
    };
    const emails = normalizeEmails(input.corporateEmails);
    // Without emails the create's own read-back already is the saved record (CRM-170: one read less per row);
    // emails are written after the insert, so with them the record is read again once they are saved.
    let saved: OrganizationRow;
    if (emails.length === 0) {
        saved = await tx.organization.create({ data, include });
    } else {
        const row = await tx.organization.create({ data });
        await replaceEmails(tx, { organizationId: row.id }, emails, { isNew: true });
        saved = await tx.organization.findUniqueOrThrow({ where: { id: row.id }, include });
    }
    const dto = toOrganizationDto(saved, { isMyAccount: saved.assignedTo === user.username, isRecentlyViewed: false });
    await auditService.record(tx, { entityType: 'Organization', entityId: saved.id, action: 'CREATE', changedBy: user.username, changes: { ...dto, ...ackChanges(acknowledged) } });
    return dto;
}

/** How the organization a lead conversion links by name matched the typed name. */
export interface ConversionOrganizationMatch {
    row: OrganizationRow;
    matchKind: 'exact' | 'canonical';
    matchedField: OrgNameMatchField;
}

/** The organization rules a conversion's name link reads. */
export type ConversionOrganizationRule = Pick<DuplicateRule, 'id' | 'enabled' | 'action' | 'targets'>;

/** The `organizations.name` rule (the "Pvt Ltd" / trade name rule) when it is on and blocks (the default); else undefined. */
const blockingNameRule = (rules: readonly ConversionOrganizationRule[]) =>
    rules.find((rule) => rule.id === 'organizations.name' && rule.enabled && rule.action === 'block');

/** Whether the `organizations.name` rule is on and blocks: the default. */
export const organizationNameRuleBlocks = (rules: readonly ConversionOrganizationRule[]) => blockingNameRule(rules) !== undefined;

/**
 * Lead conversion (DAT-01 §7.1.2): the live organization a conversion links to by the typed name, following the
 * duplicate rules so the Convert Lead screen (which asks the server, POST /api/leads/:id/convert/preview) and the save
 * agree. An exact legal name always links (the `organizations.legalName` floor would refuse a second one anyway). An
 * exact trade name or the same legal name written differently ("Pvt Ltd" / "Private Limited") links only while
 * `organizations.name` blocks and its targets include the column that matched (the same answer as the rule's own
 * `companyName` lookup); once an admin lowers it to warn, turns it off or drops that column, the conversion creates
 * the organization and the rules decide. It links even an organization the user can't view: a second one would be refused,
 * or warn about a record they can't open. `rules` are the compiled organization rules.
 */
export async function findConversionOrganization(
    tx: TransactionClient,
    name: string,
    rules: readonly ConversionOrganizationRule[],
): Promise<ConversionOrganizationMatch | null> {
    const trimmed = name?.trim();
    if (!trimmed) return null;
    const exact = await findExactNameMatch(tx, trimmed);
    let match: SameNamedMatch | null = exact?.matchedField === 'organizationName' ? exact : null;
    const rule = match ? undefined : blockingNameRule(rules);
    if (rule) {
        const fields: readonly string[] = rule.targets.find((t) => t.module === 'organizations')?.fields ?? [];
        // The same answer as the rule's `companyName` lookup (findCompanyNames): findSameNamedOrganization, kept only
        // when the column that matched is one of the rule's target fields.
        const same = exact ?? duplicateAmongCandidates(await findNameCandidates(tx, trimmed), trimmed);
        match = same && fields.includes(same.matchedField) ? same : null;
    }
    if (!match) return null;
    const row = await tx.organization.findFirst({ where: { id: match.record.id, isDeleted: false }, include });
    return row ? { row, matchKind: match.matchKind, matchedField: match.matchedField } : null;
}

/** Live organization by id (with its emails), e.g. the one a lead conversion was told to link. */
export async function findLiveOrganizationById(tx: TransactionClient, id: string): Promise<OrganizationRow | null> {
    return tx.organization.findFirst({ where: { id, isDeleted: false }, include });
}

/**
 * Merges a partial update onto the stored record. Paired legacy aliases follow whichever side the patch
 * changed, so a stale twin from the stored record can't override the new value.
 */
function mergePatch(before: OrganizationDto, patch: Record<string, unknown>): Record<string, unknown> {
    const merged: Record<string, unknown> = { ...before, ...patch };
    const aliasPairs: [canonical: string, alias: string][] = [
        ['gstNumber', 'gstNumber'],
        ['billingAddress', 'billingStreet'],
        ['shippingAddress', 'shippingStreet'],
    ];
    for (const [canonical, alias] of aliasPairs) {
        if (alias in patch && !(canonical in patch)) merged[canonical] = patch[alias];
        if (canonical in patch && !(alias in patch)) merged[alias] = patch[canonical];
    }
    return merged;
}

// ── Service ──────────────────────────────────────────────────────────────────

export const organizationService = {
    /**
     * List rows (the shape `list` returns) for the given ids, in no particular order and regardless of row-level
     * access: global search shows every matching record to every user.
     */
    async listByIds(ids: string[], user: AuthUser): Promise<OrganizationDto[]> {
        if (ids.length === 0) return [];
        const [rows, flagsFor] = await Promise.all([prisma.organization.findMany({ where: { id: { in: ids }, isDeleted: false }, include }), viewerFlags(user)]);
        return rows.map((row) => toOrganizationDto(row, flagsFor(row)));
    },

    async list(query: unknown, user: AuthUser): Promise<PaginatedResult<OrganizationDto>> {
        const normalizedQuery = { ...(query as Record<string, unknown>) };
        if (normalizedQuery.sortBy === 'gstNumber') normalizedQuery.sortBy = 'gstNumber';
        const page = parsePagination(normalizedQuery, ORGANIZATION_SORT_FIELDS);
        const filters = organizationListQuerySchema.parse(normalizedQuery);

        const where: Prisma.OrganizationWhereInput = { isDeleted: false, AND: [buildAccessScopeWhere(user, 'assignedTo', 'organizations', 'view')] };
        if (filters.accountStatus) where.accountStatus = filters.accountStatus;
        if (filters.customerType?.length) where.customerType = { in: filters.customerType };
        if (filters.natureOfBusiness) where.natureOfBusiness = { contains: filters.natureOfBusiness };
        if (filters.assignedTo) where.assignedTo = filters.assignedTo;
        if (filters.parentOrganizationId) where.parentOrganizationId = filters.parentOrganizationId;
        if (filters.mine) where.assignedTo = user.username;
        if (filters.createdWithinDays) where.createdAt = { gte: daysAgo(filters.createdWithinDays) };
        if (filters.recent) where.id = { in: await recentViewsService.list(user.id, RECENT_ENTITY) };
        if (page.search) {
            // Codes and GSTINs are typed from the start: a prefix match seeks their index instead of scanning.
            const code = codeSearchPrefix(page.search, 'ORG');
            const gst = code ? null : gstSearchPrefix(page.search);
            if (code) where.OR = [{ accountCode: { startsWith: code } }];
            else if (gst) where.OR = [{ gstNumber: { startsWith: gst } }];
            else where.OR = [
                { organizationName: { contains: page.search } },
                { accountCode: { contains: page.search } },
                { natureOfBusiness: { contains: page.search } },
                { customerType: { contains: page.search } },
                { billingCity: { contains: page.search } },
                { billingState: { contains: page.search } },
                { billingAddress: { contains: page.search } },
                { gstNumber: { contains: page.search } },
            ];
        }

        const [total, rows, flagsFor] = await Promise.all([
            prisma.organization.count({ where }),
            prisma.organization.findMany({ where, include, orderBy: [page.orderBy, { id: 'asc' }], skip: page.skip, take: page.take }),
            viewerFlags(user),
        ]);
        return { data: rows.map((row) => toOrganizationDto(row, flagsFor(row))), total, page: page.page, limit: page.limit };
    },

    async getById(id: string, user: AuthUser): Promise<OrganizationDto> {
        const row = await prisma.organization.findFirst({ where: { id, isDeleted: false }, include });
        if (!row) throw notFound();
        assertRecordAccess(user, row, 'organizations', 'view');

        await recentViewsService.record(user.id, RECENT_ENTITY, id);
        const flagsFor = await viewerFlags(user);
        return toOrganizationDto(row, flagsFor(row));
    },

    /**
     * GET /api/organizations/check-unique (deprecated): the suggestions part, organizations whose names match or
     * resemble the one typed, best first. The verdict (`exists`, `warning`, `action`, `visible`) comes from the
     * duplicate rules (`organizationUniqueVerdict`, DAT-01); the save enforces them.
     */
    async nameSuggestions(query: unknown): Promise<{ suggestions?: SimilarOrganizationMatch[] }> {
        const { organizationName, excludeId } = checkOrganizationUniqueQuerySchema.parse(query);
        if (!organizationName) return {};
        const ranked = await rankNameMatches(prisma, organizationName, excludeId);
        return { suggestions: ranked.map(toSimilarMatch) };
    },

    async create(body: unknown, user: AuthUser): Promise<OrganizationDto> {
        const input = organizationInputSchema.parse(body);
        assertNatureOfPartner(input);
        input.customFields = await validateModulePayload('organizations', asPayload(body), input.customFields);
        await assertEmailsDeliverable(input.corporateEmails, 'corporateEmails');

        const created = await runInTransaction((tx) => createOrganizationRecord(tx, input, user));
        await cacheService.invalidateEntityCaches('organizations');
        queueEmailVerification({ organizationId: created.id });
        return created;
    },

    async update(id: string, patch: Record<string, unknown>, user: AuthUser): Promise<OrganizationDto> {
        const fieldConfig = await loadModuleFieldConfig('organizations');
        if ('corporateEmails' in patch) await assertEmailsDeliverable(patch.corporateEmails, 'corporateEmails', { organizationId: id });
        const flagsFor = await viewerFlags(user);
        // A rename re-derives the follow-up activity subjects of unnamed opportunities (activity.followUp.ts).
        const followUpContext = await loadFollowUpContext();
        let synced: NameSyncCounts | undefined;
        let followUpRows: ActivityCommitRow[] = [];

        const updated = await runInTransaction(async (tx) => {
            synced = undefined;
            followUpRows = [];
            await lockRecords(tx, 'organization', [id]);
            const existing = await tx.organization.findFirst({ where: { id, isDeleted: false }, include });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'organizations', 'edit');
            // Inactive organizations are locked unless the role opens the admin panel (organization.lock.ts).
            assertOrganizationEditable(user, existing);

            const before = toOrganizationDto(existing, flagsFor(existing));
            const merged: Record<string, unknown> = mergePatch(before, patch);
            const input = organizationInputSchema.parse(merged);
            // Checked when the edit touches either field, so an older partner organization without one can still be
            // edited elsewhere (e.g. its status) until its form is saved.
            if ('customerType' in patch || 'natureOfPartner' in patch) assertNatureOfPartner(input);
            input.customFields = checkModulePayload(fieldConfig, merged, input.customFields, {
                submittedKeys: new Set(Object.keys(patch)),
                previousCustomFields: before.customFields,
            });
            const nameChanged = input.organizationName !== existing.organizationName;
            // The duplicate rules check only the values this edit changes (`whenChanged`): legacy rows may already
            // have twins, and an edit of something else shouldn't be blocked by them.
            const { acknowledged } = await enforceDuplicateRules(
                tx,
                { module: 'organizations', trigger: 'update', recordId: id, values: ruleValues(input), previous: { ...before } },
                user,
            );

            await tx.organization.update({
                where: { id },
                data: {
                    ...(await resolveAddressPlaces(tx, 'organization', toOrganizationData(input, {
                        parentOrganizationId: await resolveParentId(tx, input.memberOf, id),
                        verification: resolveVerification(input, user, existing),
                        assignedTo: await assertAssigneeValid(tx, input.assignedTo, { previous: existing.assignedTo, path: 'assignedTo', actor: user }),
                    }))),
                    updatedBy: user.username,
                },
            });
            // Emails are only replaced when the patch sends them.
            if ('corporateEmails' in patch) {
                await replaceEmails(tx, { organizationId: id }, normalizeEmails(input.corporateEmails));
            }
            // Linked records show the organization's name; rename them in the same transaction so lists never drift.
            if (nameChanged) {
                synced = await propagateOrganizationName(tx, id, input.organizationName, user);
                ({ rows: followUpRows } = await renameOrganizationFollowUps(tx, id, existing.organizationName, user.username, new Date(), {
                    context: followUpContext,
                    notify: false,
                }));
            }

            const saved = await tx.organization.findUniqueOrThrow({ where: { id }, include });
            const after = toOrganizationDto(saved, flagsFor(saved));
            const changes: Record<string, unknown> = diffRecords(before, after);
            if (synced && Object.keys(synced).length > 0) changes.nameSyncedTo = synced;
            Object.assign(changes, ackChanges(acknowledged));
            if (Object.keys(changes).length > 0) {
                await auditService.record(tx, { entityType: 'Organization', entityId: id, action: 'UPDATE', changedBy: user.username, changes });
            }
            return after;
        });

        await Promise.all([cacheService.invalidateEntityCaches('organizations'), invalidateSyncedCaches(synced)]);
        await afterFollowUpCommit(followUpRows, user);
        if ('corporateEmails' in patch) queueEmailVerification({ organizationId: id });
        return updated;
    },

    async remove(id: string, user: AuthUser): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'organization', [id]);
            const existing = await tx.organization.findFirst({ where: { id, isDeleted: false }, select: OWNER_SELECT });
            if (!existing) throw notFound();
            assertRecordAccess(user, existing, 'organizations', 'delete');
            await tx.organization.update({ where: { id }, data: softDeleteData(user) });
            await auditService.record(tx, { entityType: 'Organization', entityId: id, action: 'DELETE', changedBy: user.username });
        });
        await Promise.all([cacheService.invalidateEntityCaches('organizations'), recentViewsService.forget(RECENT_ENTITY, user.id, [id])]);
    },

    /**
     * Restore from Admin › Audit Log: brings back a deleted organization, re-checked against every block and warn
     * duplicate rule (name, GSTIN, PAN, emails; a warn passes once the user confirms it). Writes a RESTORE entry pointing
     * at the DELETE it reverses (`revertsId`).
     */
    async restore(id: string, user: AuthUser, revertsId?: string): Promise<void> {
        await runInTransaction(async (tx) => {
            await lockRecords(tx, 'organization', [id]);
            assertDeletedRow(await tx.organization.findUnique({ where: { id }, select: { isDeleted: true } }), 'Organization');
            const { acknowledged } = await enforceDuplicateRules(tx, { module: 'organizations', trigger: 'restore', recordId: id }, user);
            await tx.organization.update({ where: { id }, data: restoreData(user) });
            await auditService.record(tx, { entityType: 'Organization', entityId: id, action: 'RESTORE', changedBy: user.username, revertsId, changes: restoreAckChanges(acknowledged) });
        });
        await cacheService.invalidateEntityCaches('organizations');
    },

    async bulkRemove(ids: string[], user: AuthUser): Promise<BulkDeleteResult> {
        const result = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'organization', ids);
            const live = await tx.organization.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, ...OWNER_SELECT } });
            for (const row of live) assertRecordAccess(user, row, 'organizations', 'delete');
            const liveIds = live.map((row) => row.id);
            if (liveIds.length > 0) {
                await tx.organization.updateMany({ where: { id: { in: liveIds } }, data: softDeleteData(user) });
                await auditService.recordMany(
                    tx,
                    liveIds.map((entityId) => ({ entityType: 'Organization' as const, entityId, action: 'DELETE' as const, changedBy: user.username })),
                );
            }
            return { deleted: liveIds.length, ids: liveIds, notFound: ids.filter((id) => !liveIds.includes(id)) };
        });

        if (result.deleted > 0) {
            await Promise.all([cacheService.invalidateEntityCaches('organizations'), recentViewsService.forget(RECENT_ENTITY, user.id, result.ids)]);
        }
        return result;
    },

    /** PATCH /api/organizations/bulk-status — backs `organizationService.updateStatusBulk` in the frontend. */
    async updateStatusBulk(body: unknown, user: AuthUser): Promise<OrganizationDto[]> {
        const { ids, status, inactivityReason } = bulkStatusSchema.parse(body);
        const flagsFor = await viewerFlags(user);

        const updated = await runInTransaction(async (tx) => {
            await lockRecords(tx, 'organization', ids);
            const targets = await tx.organization.findMany({
                where: { id: { in: ids }, isDeleted: false },
                select: { id: true, accountStatus: true, ...OWNER_SELECT },
            });
            if (targets.length === 0) throw notFound();
            for (const row of targets) {
                assertRecordAccess(user, row, 'organizations', 'edit');
                // Reactivating (or touching) an inactive organization needs the admin panel, as editing it does.
                assertOrganizationEditable(user, row);
            }

            await tx.organization.updateMany({
                where: { id: { in: targets.map((row) => row.id) } },
                data: {
                    accountStatus: status,
                    inactivityReason: status === 'Active' ? null : nullable(inactivityReason),
                    updatedBy: user.username,
                },
            });
            await auditService.recordMany(
                tx,
                targets
                    .filter((row) => row.accountStatus !== status)
                    .map((row) => ({
                        entityType: 'Organization' as const,
                        entityId: row.id,
                        action: 'STATUS_CHANGE' as const,
                        changedBy: user.username,
                        changes: { accountStatus: { from: row.accountStatus, to: status }, ...(inactivityReason ? { inactivityReason } : {}) },
                    })),
            );

            return tx.organization.findMany({ where: { id: { in: targets.map((row) => row.id) } }, include, orderBy: { organizationName: 'asc' } });
        });

        await cacheService.invalidateEntityCaches('organizations');
        return updated.map((row) => toOrganizationDto(row, flagsFor(row)));
    },
};
