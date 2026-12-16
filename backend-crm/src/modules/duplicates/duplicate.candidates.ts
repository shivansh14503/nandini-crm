import type { prisma, TransactionClient } from '../../config/prisma.js';
import { diceSimilarity, findSimilarOrganizations, normalizeOrgText } from '../../utils/organizationName.js';
import { CONVERTED_STATUS } from '../leads/lead.validator.js';
import { opportunityLabel } from '../shared/opportunityLabel.js';
import type { ValueKind } from './core/catalog.js';
import type { DuplicateTarget, DupModule, FieldSpec, MatchMethod } from './core/rules.js';
import { matchKindOf, OPTIONS_SEPARATOR, phoneMatchVariants, type MatchKind, type NormalisedValue } from './match/normalise.js';
import { LIST_ITEM_KEY, MODULE_TABLES, storedSql, valueKeySql, valueSourceSql } from './match/valueSql.js';

/**
 * Duplicate rules (DAT-01): the records a rule's values match in one target module. Every query leaves out the
 * excluded records and soft-deleted rows; scope `open` also leaves out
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
    /** "Same value" rules: how the field holds its value (`DuplicateRule.fieldSpec`). */
    spec?: FieldSpec;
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
    /** Organizations: the record's trade name (the name check's verdict names it). */
    tradeName?: string | null;
}

export interface CandidateSource {
    find(req: CandidateRequest): Promise<CandidateRow[]>;
    /**
     * The matches of many records' values in one read (the import's bulk save, `findDuplicatesBatch`): one row per
     * matching record, column and input value (not only the first), at most `limit` records, oldest first. Optional, and
     * equality kinds only (`BATCH_METHODS`); the batch reads other kinds, or a source without it, one record at a time.
     */
    findAll?(req: CandidateRequest): Promise<CandidateBatch>;
}

/** What `findAll` read. */
export interface CandidateBatch {
    rows: CandidateRow[];
    /** False when the read stopped at `limit` records: a record's own read could find matches this one left out. */
    complete: boolean;
}

/** The methods `findAll` reads in one query. */
export const BATCH_METHODS: ReadonlySet<MatchMethod> = new Set(['phone', 'email', 'gstNumber', 'pan', 'exact']);

/** Rows pulled for an in-memory name comparison (as the organization name check does). */
const NAME_CANDIDATE_LIMIT = 300;
export const FUZZY_MIN_SCORE = 0.75;
const FUZZY_KINDS = new Set(['prefix', 'core', 'fuzzy']);

interface TableConfig {
    model: 'lead' | 'contact' | 'organization' | 'referral' | 'product' | 'opportunity' | 'subOpportunity';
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
    referrals: { model: 'referral', code: null, name: 'name', organizationName: null, owned: true, emailRelation: 'referral' },
    products: { model: 'product', code: 'productCode', name: 'productName', organizationName: null, owned: false, emailRelation: null },
    // CRM-477. An opportunity's name is what forms show (`opportunityLabel`). A sub-opportunity is named by its number
    // and takes its organization and owner columns from the parent opportunity (`PARENT_SELECT`).
    opportunities: { model: 'opportunity', code: 'opportunityCode', name: 'opportunityName', organizationName: 'organizationName', owned: true, emailRelation: null },
    'sub-opportunities': { model: 'subOpportunity', code: 'subOpportunityCode', name: 'subOpportunityCode', organizationName: null, owned: true, emailRelation: null },
};

/** What a sub-opportunity candidate reads of its parent opportunity. */
const PARENT_SELECT = { select: { assignedTo: true, createdBy: true, organizationName: true } } as const;

type Row = Record<string, unknown>;
interface Delegate {
    findMany(args: object): Promise<Row[]>;
}

const delegate = (db: Db, module: DupModule): Delegate => (db as unknown as Record<string, Delegate>)[TABLES[module].model];
const ORDER = [{ createdAt: 'asc' }, { id: 'asc' }] as const;

/** The base `where` of a target: live records, its scope and exclusions. */
export function baseWhere(req: Pick<CandidateRequest, 'target' | 'exclude'>): Row {
    const { module, scope } = req.target;
    const excluded = req.exclude.filter((e) => e.module === module).map((e) => e.id);
    return {
        isDeleted: false,
        ...(scope === 'open' && module === 'leads' ? { status: { not: CONVERTED_STATUS } } : {}),
        ...(excluded.length > 0 ? { id: { notIn: excluded } } : {}),
    };
}

/** The columns a candidate row needs. */
function selectFor(module: DupModule, fields: string[]): Record<string, true | typeof PARENT_SELECT> {
    const t = TABLES[module];
    const select: Record<string, true | typeof PARENT_SELECT> = { id: true, createdBy: true, [t.name]: true };
    if (t.code) select[t.code] = true;
    if (t.organizationName) select[t.organizationName] = true;
    if (module === 'sub-opportunities') select.opportunity = PARENT_SELECT;
    else if (module !== 'products') select.assignedTo = true;
    if (module === 'organizations') select.tradeName = true;
    if (module === 'opportunities') select.productCategoryJson = true;
    for (const f of fields) select[f] = true;
    return select;
}

const str = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function toCandidate(module: DupModule, row: Row, hit: { matchedField: string; stored: string; input: NormalisedValue; matchKind: MatchKind; score?: number }): CandidateRow {
    const t = TABLES[module];
    // A sub-opportunity's organization and owner columns are its parent's.
    const owner = module === 'sub-opportunities' && row.opportunity && typeof row.opportunity === 'object' ? (row.opportunity as Row) : row;
    const name =
        module === 'opportunities'
            ? opportunityLabel({ opportunityName: str(row.opportunityName), productCategoryJson: str(row.productCategoryJson), organizationName: str(row.organizationName) ?? '' })
            : (str(row[t.name]) ?? '');
    return {
        module,
        id: String(row.id),
        code: t.code ? str(row[t.code]) : null,
        name,
        organizationName: (t.organizationName ? str(row[t.organizationName]) : str(owner.organizationName)) || null,
        assignedTo: str(owner.assignedTo),
        createdBy: str(owner.createdBy),
        ...(module === 'organizations' ? { tradeName: str(row.tradeName) } : {}),
        ...hit,
    };
}

/** Phone: any stored form of the number in any of the target's phone columns. */
async function findPhones(db: Db, req: CandidateRequest, all = false): Promise<CandidateBatch> {
    const { module, fields } = req.target;
    const variantsOf = req.values.map((v) => ({ v, variants: phoneMatchVariants(v.key) }));
    const wanted = [...new Set(variantsOf.flatMap((x) => x.variants))];
    if (wanted.length === 0) return { rows: [], complete: true };
    const rows = await delegate(db, module).findMany({
        where: { ...baseWhere(req), OR: fields.map((f) => ({ [f]: { in: wanted } })) },
        select: selectFor(module, fields),
        orderBy: ORDER,
        take: all ? req.limit + 1 : req.limit,
    });
    const out: CandidateRow[] = [];
    for (const row of rows.slice(0, req.limit)) {
        for (const field of fields) {
            const stored = str(row[field]);
            if (stored === null) continue;
            const matches = variantsOf.filter((x) => x.variants.includes(stored));
            for (const match of all ? matches : matches.slice(0, 1)) {
                out.push(toCandidate(module, row, { matchedField: field, stored, input: match.v, matchKind: matchKindOf('phone', stored, match.v.value) }));
            }
            if (!all && matches.length > 0) break;
        }
    }
    return { rows: out, complete: rows.length <= req.limit };
}

/** GST Number / PAN / exact text: equality on the target columns (the SQL collation ignores case). */
async function findEqual(db: Db, req: CandidateRequest, all = false): Promise<CandidateBatch> {
    const { module, fields } = req.target;
    const wanted = req.values.map((v) => (req.method === 'exact' ? v.value : v.key));
    if (wanted.length === 0) return { rows: [], complete: true };
    const rows = await delegate(db, module).findMany({
        where: { ...baseWhere(req), OR: fields.map((f) => ({ [f]: { in: wanted } })) },
        select: selectFor(module, fields),
        orderBy: ORDER,
        take: all ? req.limit + 1 : req.limit,
    });
    const out: CandidateRow[] = [];
    for (const row of rows.slice(0, req.limit)) {
        for (const field of fields) {
            const stored = str(row[field]);
            if (stored === null) continue;
            const matches = req.values.filter((v) => equalMatches(req.method, stored, v));
            for (const input of all ? matches : matches.slice(0, 1)) out.push(toCandidate(module, row, { matchedField: field, stored, input, matchKind: 'exact' }));
            if (!all && matches.length > 0) break;
        }
    }
    return { rows: out, complete: rows.length <= req.limit };
}

/** Whether a stored GST Number / PAN / exact text equals an input value, as the SQL comparison (any case) found it. */
export function equalMatches(method: MatchMethod, stored: string, input: NormalisedValue): boolean {
    return method === 'exact' ? input.value.toLowerCase() === stored.trim().toLowerCase() : input.key === stored.trim().toUpperCase();
}

/** Email: `EntityEmail.email` joined to its live owner (one hit per owner; with `all`, one per owner and address). */
async function findEmails(db: Db, req: CandidateRequest, all = false): Promise<CandidateBatch> {
    const { module, fields } = req.target;
    const relation = TABLES[module].emailRelation;
    if (!relation || req.values.length === 0) return { rows: [], complete: true };
    // One owner can hold an address twice; take a few extra rows before de-duplicating.
    const take = all ? req.limit + 1 : req.limit * 2;
    const rows = (await db.entityEmail.findMany({
        where: { email: { in: req.values.map((v) => v.key) }, [relation]: { is: baseWhere(req) } },
        select: { email: true, [relation]: { select: selectFor(module, []) } },
        orderBy: [{ [relation]: { createdAt: 'asc' } }, { [relation]: { id: 'asc' } }],
        take,
    } as Parameters<typeof db.entityEmail.findMany>[0])) as unknown as Row[];
    const out: CandidateRow[] = [];
    const seen = new Set<string>();
    for (const row of all ? rows.slice(0, req.limit) : rows) {
        const owner = row[relation] as Row | null;
        if (!owner) continue;
        const stored = String(row.email);
        const input = req.values.find((v) => v.key === stored.trim().toLowerCase());
        if (!input) continue;
        const key = all ? `${String(owner.id)}|${input.key}` : String(owner.id);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push(toCandidate(module, owner, { matchedField: fields[0], stored, input, matchKind: 'exact' }));
        if (!all && out.length >= req.limit) break;
    }
    // Counted in address rows, so a cut read may still have fewer than `limit` owners: `complete` errs on the safe side.
    return { rows: out, complete: rows.length <= (all ? req.limit : take) };
}

/** Live organizations whose name contains one of `name`'s distinctive words (≤ 300). */
async function nameCandidates(db: Db, name: string, req: CandidateRequest): Promise<Row[]> {
    const { nameSearchTerms } = await import('../organizations/organization.service.js');
    const terms = nameSearchTerms(name);
    if (terms.length === 0) return [];
    return delegate(db, 'organizations').findMany({
        where: { ...baseWhere(req), OR: terms.flatMap((term) => req.target.fields.map((c) => ({ [c]: { contains: term } }))) },
        select: selectFor('organizations', ['organizationName', 'tradeName']),
        orderBy: ORDER,
        take: NAME_CANDIDATE_LIMIT,
    });
}

/**
 * Company name: the same legal name written differently. Organizations reuse the organization form's own check
 * (`findSameNamedOrganization`: exact legal name, exact trade name, then the best-ranked canonical twin among ≤ 300
 * candidates).
 */
async function findCompanyNames(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    if (module !== 'organizations') return [];
    const { findSameNamedOrganization } = await import('../organizations/organization.service.js');
    // Every excluded organization is left out in SQL, so an excluded record (the one being edited) never hides the twin.
    const excluded = req.exclude.filter((e) => e.module === module).map((e) => e.id);
    const out: CandidateRow[] = [];
    for (const input of req.values) {
        const match = await findSameNamedOrganization(db as TransactionClient, input.value, excluded);
        if (!match || excluded.includes(match.record.id) || !fields.includes(match.matchedField)) continue;
        out.push(sameNamedOrganizationRow(match, input));
    }
    return withOwners(db, module, out.slice(0, req.limit));
}

/** A `findSameNamedOrganization` match as a candidate row (no owner columns yet: `withOwners`). */
export function sameNamedOrganizationRow(
    match: { record: Row & { organizationName: string; tradeName: string | null }; matchedField: string; matchKind: 'exact' | 'canonical' },
    input: NormalisedValue,
): CandidateRow {
    const stored = match.matchedField === 'tradeName' ? (match.record.tradeName ?? '') : match.record.organizationName;
    return toCandidate('organizations', { ...match.record }, { matchedField: match.matchedField, stored, input, matchKind: match.matchKind });
}

/** Similar company or person names (score ≥ 0.75), best first. Never exact / canonical: other rules report those. */
async function findSimilarNames(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields } = req.target;
    const scored: CandidateRow[] = [];
    for (const input of req.values) {
        if (module === 'organizations') {
            const rows = await nameCandidates(db, input.value, req);
            const ranked = findSimilarOrganizations(rows as unknown as { id: string; organizationName: string; tradeName: string | null }[], input.value, { limit: NAME_CANDIDATE_LIMIT });
            for (const m of ranked) {
                if (!FUZZY_KINDS.has(m.matchKind) || m.score < FUZZY_MIN_SCORE || !fields.includes(m.matchedField)) continue;
                const row = m.record as unknown as Row;
                const stored = m.matchedField === 'tradeName' ? (str(row.tradeName) ?? '') : (str(row.organizationName) ?? '');
                scored.push(toCandidate(module, row, { matchedField: m.matchedField, stored, input, matchKind: 'fuzzy', score: m.score }));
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

/** A stored value as shown: a list's items joined, a linked record's name, else the text. */
function shownStored(stored: unknown, spec: FieldSpec): string {
    const text = typeof stored === 'string' ? stored.trim() : stored === null || stored === undefined ? '' : String(stored);
    if (spec.valueType !== 'options' && spec.valueType !== 'record') return text;
    try {
        const parsed: unknown = JSON.parse(text);
        if (Array.isArray(parsed)) return parsed.map(String).join(', ');
        if (parsed && typeof parsed === 'object' && typeof (parsed as { label?: unknown }).label === 'string') return (parsed as { label: string }).label;
    } catch {
        // Not JSON: shown as stored.
    }
    return text;
}

/**
 * "Same value" (CRM-462): records whose field holds the same value, by the key `valueKeySql` makes of it (a phone: any
 * stored form of the number; a multi-select: the same options picked, in any order). One field of the subject's own
 * module; live records, the target's scope and the exclusions, oldest first.
 */
async function findSameValues(db: Db, req: CandidateRequest): Promise<CandidateRow[]> {
    const { module, fields, scope } = req.target;
    const field = fields[0];
    const spec = req.spec;
    const source = spec && field ? valueSourceSql(module, field, spec, 'o') : null;
    if (!spec || !source || req.values.length === 0) return [];
    const params: unknown[] = [];
    const param = (value: unknown) => `@P${params.push(value)}`;
    const where = ['o.[isDeleted] = 0'];
    if ('list' in source) {
        // The same set of options, whatever their order: as many distinct options as picked, all of them picked.
        const picked = req.values[0].key.split(OPTIONS_SEPARATOR);
        const count = (extra: string) => `(SELECT COUNT(DISTINCT ${LIST_ITEM_KEY}) FROM OPENJSON(${source.list}) AS [j] WHERE ${LIST_ITEM_KEY} <> N''${extra})`;
        where.push(`${count('')} = ${picked.length}`, `${count(` AND ${LIST_ITEM_KEY} IN (${picked.map(param).join(', ')})`)} = ${picked.length}`);
    } else {
        const wanted = spec.valueType === 'phone' ? [...new Set(req.values.flatMap((v) => phoneMatchVariants(v.key)))] : req.values.map((v) => v.key);
        if (wanted.length === 0) return [];
        where.push(`${valueKeySql(source, spec.valueType)} IN (${wanted.map(param).join(', ')})`);
    }
    if (scope === 'open' && module === 'leads') where.push(`o.[status] <> ${param(CONVERTED_STATUS)}`);
    const excluded = req.exclude.filter((e) => e.module === module).map((e) => e.id);
    if (excluded.length > 0) where.push(`o.[id] NOT IN (${excluded.map(param).join(', ')})`);
    const select = Object.entries(selectFor(module, [])).filter(([, v]) => v === true).map(([c]) => `o.[${c}]`);
    const sql = `SELECT TOP (${Math.max(1, Math.floor(req.limit))}) ${select.join(', ')}, ${storedSql(source)} AS [__stored]
FROM [dbo].[${MODULE_TABLES[module]}] AS o
WHERE ${where.join(' AND ')}
ORDER BY o.[createdAt], o.[id]`;
    const rows = await db.$queryRawUnsafe<Row[]>(sql, ...params);
    return rows.map((row) => {
        const stored = shownStored(row.__stored, spec);
        const input =
            (spec.valueType === 'phone' ? req.values.find((v) => phoneMatchVariants(v.key).includes(stored)) : undefined) ??
            req.values.find((v) => v.key === stored.toLowerCase()) ??
            req.values[0];
        const matchKind: MatchKind = spec.valueType === 'phone' ? matchKindOf('phone', stored, input.value) : 'exact';
        return toCandidate(module, row, { matchedField: field, stored, input, matchKind });
    });
}

/**
 * Organization name matches come from the name check's own select, which has no owner columns: read them. Rows not
 * stored (the import's bulk save passes its chunk's unsaved rows along) keep theirs.
 */
export async function withOwners(db: Db, module: DupModule, rows: CandidateRow[]): Promise<CandidateRow[]> {
    if (rows.length === 0) return rows;
    const owners = await delegate(db, module).findMany({ where: { id: { in: rows.map((r) => r.id) } }, select: { id: true, assignedTo: true, createdBy: true } });
    const byId = new Map(owners.map((o) => [String(o.id), o]));
    return rows.map((r) => {
        const owner = byId.get(r.id);
        return owner ? { ...r, assignedTo: str(owner.assignedTo), createdBy: str(owner.createdBy) } : r;
    });
}

/** The production source: Prisma queries on `db` (a write's transaction, or the shared client for read-only checks). */
export function prismaCandidateSource(db: Db): CandidateSource {
    return {
        async find(req) {
            if (req.values.length === 0 || req.limit <= 0 || req.target.fields.length === 0) return [];
            switch (req.method) {
                case 'phone':
                    return (await findPhones(db, req)).rows;
                case 'email':
                    return (await findEmails(db, req)).rows;
                case 'gstNumber':
                case 'pan':
                case 'exact':
                    return (await findEqual(db, req)).rows;
                case 'companyName':
                    return findCompanyNames(db, req);
                case 'fuzzyName':
                    return findSimilarNames(db, req);
                case 'value':
                    return findSameValues(db, req);
            }
        },
        async findAll(req) {
            if (req.values.length === 0 || req.limit <= 0 || req.target.fields.length === 0) return { rows: [], complete: true };
            switch (req.method) {
                case 'phone':
                    return findPhones(db, req, true);
                case 'email':
                    return findEmails(db, req, true);
                case 'gstNumber':
                case 'pan':
                case 'exact':
                    return findEqual(db, req, true);
                default:
                    throw new Error(`findAll does not read ${req.method} matches.`);
            }
        },
    };
}
