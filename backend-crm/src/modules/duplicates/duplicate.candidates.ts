import type { prisma, TransactionClient } from '../../config/prisma.js';
import { compareOrganizationNames, diceSimilarity, findSimilarOrganizations, normalizeOrgText } from '../../utils/organizationName.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import type { ValueKind } from './core/catalog.js';
import type { DuplicateTarget, DupModule, MatchMethod } from './core/rules.js';
import { companyNameKey, matchKindOf, phoneMatchVariants, type MatchKind, type NormalisedValue } from './match/normalise.js';

/**
 * Duplicate rules (DAT-01): the records a rule's values match in one target module. Every query leaves out the
 * excluded records and soft-deleted rows (except scope `all`, the partner name floor); scope `open` also leaves out
 * Converted leads. Rows come oldest first (`createdAt`, then `id`), so the same data always gives the same rows.
 * Tests pass a fake `CandidateSource`.
 */

type Db = TransactionClient | typeof prisma;

export interface CandidateRequest {
    method: MatchMethod;
    /** The kind of value compared (the method's, or for exact / fuzzyName the rule field's). */
    kind: ValueKind;
    target: DuplicateTarget;
    values: NormalisedValue[];
    /** Records never returned: the record being saved and the policy's exclusions. */
    exclude: { module: DupModule; id: string }[];
    /** At most this many rows. */
    limit: number;
    /**
     * Only rows whose stored value is the normalised input itself (phone: the E.164 form, never its legacy variants).
     * The `legacyImport` refusal lookup, which reproduces today's `mobile = input` check. GSTIN / PAN / exact are exact anyway.
     */
    exactOnly?: boolean;
}

export interface CandidateRow {
    module: DupModule;
    id: string;
    /** The record's number (lead / contact / account / product code); null for modules without one. */
    code: string | null;
    name: string;
    organizationName: string | null;
    assignedTo: string | null;
    createdBy: string | null;
    /** The target column that matched. */
    matchedField: string;
    /** The stored value that matched. */
    stored: string;
    /** The input value it matched (one of the request's `values`). */
    input: NormalisedValue;
    matchKind: MatchKind;
    score?: number;
    /** Scope `all` only: the row is soft-deleted. */
    isDeleted?: boolean;
    /** Organizations: the record's trade name (the name check's verdict names it). */
    tradeName?: string | null;
}

export interface CandidateSource {
    find(req: CandidateRequest): Promise<CandidateRow[]>;
}

/** Rows pulled for an in-memory name comparison (as the organization name check does). */
const NAME_CANDIDATE_LIMIT = 300;
export const FUZZY_MIN_SCORE = 0.75;
const FUZZY_KINDS = new Set(['prefix', 'core', 'fuzzy']);

interface TableConfig {
    model: 'lead' | 'contact' | 'organization' | 'partnerCompany' | 'referral' | 'product';
    code: string | null;
    name: string;
    organizationName: string | null;
    owned: boolean;
    /** The EntityEmail relation to this table, for modules whose emails live there. */
    emailRelation: 'lead' | 'contact' | 'organization' | 'referral' | null;
}

const TABLES: Record<DupModule, TableConfig> = {
    leads: { model: 'lead', code: 'leadCode', name: 'name', organizationName: 'organizationName', owned: true, emailRelation: 'lead' },
    contacts: { model: 'contact', code: 'contactCode', name: 'name', organizationName: 'organizationName', owned: true, emailRelation: 'contact' },
    organizations: { model: 'organization', code: 'accountCode', name: 'organizationName', organizationName: null, owned: true, emailRelation: 'organization' },
    partnerCompanies: { model: 'partnerCompany', code: null, name: 'partnerName', organizationName: null, owned: true, emailRelation: null },
    referrals: { model: 'referral', code: null, name: 'name', organizationName: null, owned: true, emailRelation: 'referral' },
    products: { model: 'product', code: 'productCode', name: 'productName', organizationName: null, owned: false, emailRelation: null },
};

type Row = Record<string, unknown>;
interface Delegate {
    findMany(args: object): Promise<Row[]>;
}

const delegate = (db: Db, module: DupModule): Delegate => (db as unknown as Record<string, Delegate>)[TABLES[module].model];
const ORDER = [{ createdAt: 'asc' }, { id: 'asc' }] as const;

/** The base `where` of a target: scope and exclusions. */
function baseWhere(req: CandidateRequest): Row {
    const { module, scope } = req.target;
    const excluded = req.exclude.filter((e) => e.module === module).map((e) => e.id);
    return {
        ...(scope === 'all' ? {} : { isDeleted: false }),
        ...(scope === 'open' && module === 'leads' ? { status: { not: CONVERTED_STATUS } } : {}),
        ...(excluded.length > 0 ? { id: { notIn: excluded } } : {}),
    };
}

/** The columns a candidate row needs. */
function selectFor(module: DupModule, fields: string[]): Record<string, true> {
    const t = TABLES[module];
    const select: Record<string, true> = { id: true, createdBy: true, isDeleted: true, [t.name]: true };
    if (t.code) select[t.code] = true;
    if (t.organizationName) select[t.organizationName] = true;
    if (module !== 'products') select.assignedTo = true;
    if (module === 'organizations') select.tradeName = true;
    for (const f of fields) select[f] = true;
    return select;
}

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function toCandidate(module: DupModule, row: Row, hit: { matchedField: string; stored: string; input: NormalisedValue; matchKind: MatchKind; score?: number }): CandidateRow {
    const t = TABLES[module];
    return {
        module,
        id: String(row.id),
        code: t.code ? str(row[t.code]) : null,
        name: str(row[t.name]) ?? '',
        organizationName: t.organizationName ? str(row[t.organizationName]) || null : null,
        assignedTo: str(row.assignedTo),
        createdBy: str(row.createdBy),
        isDeleted: row.isDeleted === true,
        ...(module === 'organizations' ? { tradeName: str(row.tradeName) } : {}),
        ...hit,
    };
}

/** Phone: any stored form of the number in any of the target's phone columns (only the E.164 form with `exactOnly`). */
async function findPhones(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    const variantsOf = req.values.map((v) => ({ v, variants: req.exactOnly ? [v.key] : phoneMatchVariants(v.key) }));
    const all = [...new Set(variantsOf.flatMap((x) => x.variants))];
    if (all.length === 0) return [];
    const rows = await delegate(db, module).findMany({
        where: { ...baseWhere(req), OR: fields.map((f) => ({ [f]: { in: all } })) },
        select: selectFor(module, fields),
        orderBy: ORDER,
        take: req.limit,
    });
    const out: CandidateRow[] = [];
    for (const row of rows) {
        for (const field of fields) {
            const stored = str(row[field]);
            const match = stored === null ? undefined : variantsOf.find((x) => x.variants.includes(stored));
            if (stored !== null && match) {
                out.push(toCandidate(module, row, { matchedField: field, stored, input: match.v, matchKind: matchKindOf('phone', stored, match.v.value) }));
                break;
            }
        }
    }
    return out;
}

/** GSTIN / PAN / exact text: equality on the target columns (the SQL collation ignores case). */
async function findEqual(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    const wanted = req.values.map((v) => (req.method === 'exact' ? v.value : v.key));
    if (wanted.length === 0) return [];
    const rows = await delegate(db, module).findMany({
        where: { ...baseWhere(req), OR: fields.map((f) => ({ [f]: { in: wanted } })) },
        select: selectFor(module, fields),
        orderBy: ORDER,
        take: req.limit,
    });
    const out: CandidateRow[] = [];
    for (const row of rows) {
        for (const field of fields) {
            const stored = str(row[field]);
            const input = stored === null ? undefined : req.values.find((v) => (req.method === 'exact' ? v.value.toLowerCase() === stored.trim().toLowerCase() : v.key === stored.trim().toUpperCase()));
            if (stored !== null && input) {
                out.push(toCandidate(module, row, { matchedField: field, stored, input, matchKind: 'exact' }));
                break;
            }
        }
    }
    return out;
}

/** Email: `EntityEmail.email` joined to its live owner (one hit per owner). */
async function findEmails(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    const relation = TABLES[module].emailRelation;
    if (!relation || req.values.length === 0) return [];
    const rows = (await db.entityEmail.findMany({
        where: { email: { in: req.values.map((v) => v.key) }, [relation]: { is: baseWhere(req) } },
        select: { email: true, [relation]: { select: selectFor(module, []) } },
        orderBy: [{ [relation]: { createdAt: 'asc' } }, { [relation]: { id: 'asc' } }],
        // One owner can hold an address twice; take a few extra rows before de-duplicating.
        take: req.limit * 2,
    } as Parameters<typeof db.entityEmail.findMany>[0])) as unknown as Row[];
    const out: CandidateRow[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
        const owner = row[relation] as Row | null;
        if (!owner || seen.has(String(owner.id))) continue;
        const stored = String(row.email);
        const input = req.values.find((v) => v.key === stored.trim().toLowerCase());
        if (!input) continue;
        seen.add(String(owner.id));
        out.push(toCandidate(module, owner, { matchedField: fields[0], stored, input, matchKind: 'exact' }));
        if (out.length >= req.limit) break;
    }
    return out;
}

/** Live organizations / partner companies whose name contains one of `name`'s distinctive words (≤ 300). */
async function nameCandidates(db: Db, module: 'organizations' | 'partnerCompanies', name: string, req: CandidateRequest): Promise<Row[]> {
    const { nameSearchTerms } = await import('../organizations/organization.service.js');
    const terms = nameSearchTerms(name);
    if (terms.length === 0) return [];
    const columns = module === 'organizations' ? req.target.fields : ['partnerName'];
    return delegate(db, module).findMany({
        where: { ...baseWhere(req), OR: terms.flatMap((term) => columns.map((c) => ({ [c]: { contains: term } }))) },
        select: selectFor(module, module === 'organizations' ? ['organizationName', 'tradeName'] : ['partnerName']),
        orderBy: ORDER,
        take: NAME_CANDIDATE_LIMIT,
    });
}

/**
 * Company name: the same legal name written differently. Organizations reuse the organization form's own check
 * (`findSameNamedOrganization`: exact legal name, exact trade name, then the best-ranked canonical twin among ≤ 300
 * candidates); partner companies an exact name, then a canonical twin among ≤ 300 candidates.
 */
async function findCompanyNames(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    const out: CandidateRow[] = [];
    if (module === 'organizations') {
        const { findSameNamedOrganization } = await import('../organizations/organization.service.js');
        // Every excluded organization is left out in SQL, so an excluded record (the one being edited) never hides the twin.
        const excluded = req.exclude.filter((e) => e.module === module).map((e) => e.id);
        for (const input of req.values) {
            const match = await findSameNamedOrganization(db as TransactionClient, input.value, excluded);
            if (!match || excluded.includes(match.record.id) || !fields.includes(match.matchedField)) continue;
            const stored = match.matchedField === 'tradeName' ? (match.record.tradeName ?? '') : match.record.organizationName;
            out.push(toCandidate(module, { ...match.record }, { matchedField: match.matchedField, stored, input, matchKind: match.matchKind }));
        }
        return withOwners(db, module, out.slice(0, req.limit));
    }
    if (module !== 'partnerCompanies') return [];
    for (const input of req.values) {
        const rows = await nameCandidates(db, module, input.value, req);
        // Exact first (as typed, any case), then canonical twins, each oldest first.
        const exact = rows.filter((r) => str(r.partnerName)?.trim().toLowerCase() === input.value.toLowerCase());
        const canonical = rows.filter((r) => !exact.includes(r) && companyNameKey(str(r.partnerName) ?? '') === input.key);
        for (const row of [...exact, ...canonical]) {
            const stored = str(row.partnerName) ?? '';
            out.push(toCandidate(module, row, { matchedField: 'partnerName', stored, input, matchKind: matchKindOf('companyName', stored, input.value) }));
        }
    }
    return out.slice(0, req.limit);
}

/** Similar company or person names (score ≥ 0.75), best first. Never exact / canonical: other rules report those. */
async function findSimilarNames(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    const scored: CandidateRow[] = [];
    for (const input of req.values) {
        if (module === 'organizations') {
            const rows = await nameCandidates(db, module, input.value, req);
            const ranked = findSimilarOrganizations(rows as unknown as { id: string; organizationName: string; tradeName: string | null }[], input.value, { limit: NAME_CANDIDATE_LIMIT });
            for (const m of ranked) {
                if (!FUZZY_KINDS.has(m.matchKind) || m.score < FUZZY_MIN_SCORE || !fields.includes(m.matchedField)) continue;
                const row = m.record as unknown as Row;
                const stored = m.matchedField === 'tradeName' ? (str(row.tradeName) ?? '') : (str(row.organizationName) ?? '');
                scored.push(toCandidate(module, row, { matchedField: m.matchedField, stored, input, matchKind: 'fuzzy', score: m.score }));
            }
        } else if (module === 'partnerCompanies') {
            const rows = await nameCandidates(db, module, input.value, req);
            for (const row of rows) {
                const stored = str(row.partnerName) ?? '';
                const c = compareOrganizationNames(input.value, stored);
                if (FUZZY_KINDS.has(c.matchKind) && c.score >= FUZZY_MIN_SCORE) scored.push(toCandidate(module, row, { matchedField: 'partnerName', stored, input, matchKind: 'fuzzy', score: c.score }));
            }
        } else {
            const first = input.value.trim().split(/\s+/)[0];
            if (!first) continue;
            const rows = await delegate(db, module).findMany({
                where: { ...baseWhere(req), OR: fields.map((f) => ({ [f]: { startsWith: first } })) },
                select: selectFor(module, fields),
                orderBy: ORDER,
                take: NAME_CANDIDATE_LIMIT,
            });
            for (const row of rows) {
                for (const field of fields) {
                    const stored = str(row[field]);
                    if (!stored) continue;
                    const score = diceSimilarity(input.key, normalizeOrgText(stored));
                    if (score >= FUZZY_MIN_SCORE && normalizeOrgText(stored) !== input.key) {
                        scored.push(toCandidate(module, row, { matchedField: field, stored, input, matchKind: 'fuzzy', score: Math.round(score * 1000) / 1000 }));
                        break;
                    }
                }
            }
        }
    }
    // Best score first; the query order breaks ties (stable sort).
    return scored.sort((a, b) => (b.score ?? 0) - (a.score ?? 0)).slice(0, req.limit);
}

/** Organization name matches come from the name check's own select, which has no owner columns: read them. */
async function withOwners(db: Db, module: DupModule, rows: CandidateRow[]): Promise<CandidateRow[]> {
    if (rows.length === 0) return rows;
    const owners = await delegate(db, module).findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, assignedTo: true, createdBy: true } });
    const byId = new Map(owners.map((o) => [String(o.id), o]));
    return rows.map((r) => ({ ...r, assignedTo: str(byId.get(r.id)?.assignedTo), createdBy: str(byId.get(r.id)?.createdBy) }));
}

/** The production source: Prisma queries on `db` (a write's transaction, or the shared client for read-only checks). */
export function prismaCandidateSource(db: Db): CandidateSource {
    return {
        async find(req) {
            if (req.values.length === 0 || req.limit <= 0 || req.target.fields.length === 0) return [];
            switch (req.method) {
                case 'phone':
                    return findPhones(db, req);
                case 'email':
                    return findEmails(db, req);
                case 'gstin':
                case 'pan':
                case 'exact':
                    return findEqual(db, req);
                case 'companyName':
                    return findCompanyNames(db, req);
                case 'fuzzyName':
                    return findSimilarNames(db, req);
            }
        },
    };
}
