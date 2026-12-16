import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { BulkFallback } from '../imports/bulkSave.js';
import {
    duplicateAmongCandidates,
    findExactNameMatch,
    findNameCandidates,
    NAME_CANDIDATE_LIMIT,
    nameSearchTerms,
    type NameCandidate,
} from '../organizations/organization.service.js';
import { acquireLocks } from '../shared/transactions.js';
import type { DuplicateRule, DupModule } from './core/rules.js';
import {
    BATCH_METHODS,
    equalMatches,
    prismaCandidateSource,
    sameNamedOrganizationRow,
    withOwners,
    type CandidateRequest,
    type CandidateRow,
    type CandidateSource,
} from './duplicate.candidates.js';
import { enforceWith, MAX_HITS_PER_RULE, plannedLockKeys, planRules, resolveSubject, ruleRequests, type PlannedRule } from './duplicate.engine.js';
import type { AckEntry } from './duplicate.types.js';
import { currentDuplicatePolicy } from './duplicatePolicy.js';
import { BULK_METHODS, loadDuplicateRules } from './duplicateRules.setting.js';
import { matchKindOf, phoneMatchVariants, type NormalisedValue } from './match/normalise.js';

/**
 * Duplicate rules for the import's bulk save (DAT-01 PR B, imports/bulkSave.ts): a whole chunk of new records checked
 * with the rules in force, as each row's `enforceDuplicateRules` would check it, with far fewer reads:
 *
 *  • every row is planned as a create; all the planned values' locks are taken in one call (with the writer's own);
 *  • matches among stored records: one read per (method, target) for the whole chunk (`CandidateSource.findAll`:
 *    phone, email, GST Number, PAN, exact). A read cut at its limit, and the company-name rule, are read row by row;
 *  • matches among the chunk's own rows: the rows the writer kept before this one, compared in memory with the
 *    candidate source's own comparisons (`ChunkRecord`, through the same normalised keys);
 *  • `enforce(i, earlier)` then runs the engine's own steps (cap of 6 per rule, strongest rule per record, decide, 409,
 *    acknowledged matches) on a source that answers from those reads: stored records first, then earlier rows of the
 *    chunk, as the row path's `ORDER BY createdAt` returns them;
 *  • the company-name rule on organizations, once the chunk has earlier rows, rebuilds the row path's own lookup over
 *    stored records and those rows together (`sameNamedWithChunk`): one exact match, else one capped candidate list,
 *    one winner, and only then the rule's target columns.
 *
 * Similar-name (`fuzzyName`) and "Same value" (`value`, CRM-462) rules aren't batched: an enabled one sends the import
 * row by row (`bulkSaveAllowed`, once per import), and `findDuplicatesBatch` sends the chunk row by row itself
 * (`BulkFallback`), as the rules can be reloaded during a long import.
 */

/** A row of the chunk already kept by the writer (not yet inserted): what a later row's duplicate check compares with. */
export interface ChunkRecord {
    id: string;
    code: string | null;
    name: string;
    organizationName: string | null;
    assignedTo: string | null;
    createdBy: string | null;
    /** Its stored values by target field key (emails as a list of addresses). */
    values: Record<string, unknown>;
}

export interface DuplicateBatch {
    /**
     * Applies the rules to row `i` as `enforceDuplicateRules` would once `earlier` (the rows of the chunk kept before it,
     * in file order) were saved: throws the same 409 `DuplicateError`, or returns the acknowledged matches.
     */
    enforce(i: number, earlier: readonly ChunkRecord[]): Promise<{ acknowledged: AckEntry[] }>;
}

export interface BatchOptions {
    /** The writer's own lock keys, taken in the same call as the duplicate locks. */
    alsoLock?: (string | null | undefined)[];
    /** Tests: these rules and candidate source instead of the stored rules and Prisma. */
    rules?: DuplicateRule[];
    source?: CandidateSource;
}

type Request = Omit<CandidateRequest, 'limit'>;

const groupKey = (r: Request) => JSON.stringify([r.method, r.kind, r.target.module, r.target.scope, r.target.fields]);
const requestKey = (r: Request) => JSON.stringify([groupKey(r), r.values.map((v) => v.key)]);

/**
 * Plans a chunk of new `module` records (`rows`: their inputs, as the create path passes them), takes every planned
 * lock (plus `alsoLock`) in one call, and reads their matches among stored records. Call it after the code counter, as
 * a create does.
 */
export async function findDuplicatesBatch(
    tx: TransactionClient,
    module: DupModule,
    rows: readonly Record<string, unknown>[],
    user: AuthUser,
    options: BatchOptions = {},
): Promise<DuplicateBatch> {
    const rules = options.rules ?? (await loadDuplicateRules(tx)).modules[module];
    // Checked per chunk, before any read or lock: the rules can be reloaded mid-import (`resetImportMemo` after a failed
    // chunk), and `chunkMatches` can't compare a chunk's own rows by similarity. The writer's savepoint is rolled back
    // and the chunk goes through the create path row by row.
    if (rules.some((rule) => rule.enabled && !BULK_METHODS.has(rule.method))) throw new BulkFallback('a similar-name or same-value duplicate rule is on');
    const source = options.source ?? prismaCandidateSource(tx);
    const policy = currentDuplicatePolicy();
    const plans: PlannedRule[][] = [];
    const exclusions: Request['exclude'][] = [];
    for (const row of rows) {
        const resolved = await resolveSubject(tx, { module, trigger: 'create', values: row }, policy);
        plans.push(planRules(rules, { trigger: 'create' }, policy, resolved.values, resolved.previous));
        exclusions.push(resolved.exclude);
    }
    await acquireLocks(tx, [...plans.flatMap(plannedLockKeys), ...(options.alsoLock ?? [])]);

    // Each row's reads, grouped by what one query can answer for many rows.
    const perRow: Request[][] = plans.map((plan, i) => plan.flatMap((p) => ruleRequests(p.rule, module, p.values, exclusions[i])));
    const stored = new Map<string, CandidateRow[]>();
    const groups = new Map<string, { i: number; request: Request }[]>();
    perRow.forEach((requests, i) => {
        for (const request of requests) {
            const key = groupKey(request);
            groups.set(key, [...(groups.get(key) ?? []), { i, request }]);
        }
    });
    for (const members of groups.values()) {
        const first = members[0].request;
        // Read row by row anyway: left to `enforce`, which knows whether the chunk has earlier rows (company names).
        if (!BATCH_METHODS.has(first.method)) continue;
        let batch: { rows: CandidateRow[]; complete: boolean } | null = null;
        if (source.findAll && BATCH_METHODS.has(first.method) && sameExclusions(members.map((m) => m.request))) {
            const values = uniqueValues(members.flatMap((m) => m.request.values));
            batch = await source.findAll({ ...first, values, limit: MAX_HITS_PER_RULE * members.length });
        }
        for (const { i, request } of members) {
            const key = `${i}|${requestKey(request)}`;
            if (stored.has(key)) continue;
            stored.set(key, batch?.complete ? rowsFor(request, batch.rows) : await source.find({ ...request, limit: MAX_HITS_PER_RULE }));
        }
    }

    return {
        async enforce(i, earlier) {
            const rowSource: CandidateSource = {
                async find(req) {
                    if (req.method === 'companyName' && req.target.module === 'organizations' && module === 'organizations' && earlier.length > 0) {
                        return (await sameNamedWithChunk(tx, req, earlier)).slice(0, req.limit);
                    }
                    const own = stored.get(`${i}|${requestKey(req)}`) ?? (await source.find({ ...req, limit: MAX_HITS_PER_RULE }));
                    return [...own, ...chunkMatches(req, module, earlier)].slice(0, req.limit);
                },
            };
            return enforceWith(tx, { module, trigger: 'create', values: rows[i] }, user, rules, rowSource, false);
        },
    };
}

/** The import's rows all carry the same exclusions (the policy's); a batch read needs them equal. */
function sameExclusions(requests: Request[]): boolean {
    const first = JSON.stringify(requests[0].exclude);
    return requests.every((r) => JSON.stringify(r.exclude) === first);
}

function uniqueValues(values: NormalisedValue[]): NormalisedValue[] {
    const seen = new Map<string, NormalisedValue>();
    for (const v of values) if (!seen.has(v.key)) seen.set(v.key, v);
    return [...seen.values()];
}

/**
 * One row's matches out of a batch read, as its own read would return them: the records matching any of its values,
 * oldest first, each once, on its first matching column (in the target's order) and its first matching value (in the
 * row's order); emails on the address the read met first. At most 6.
 */
export function rowsFor(request: Request, batchRows: readonly CandidateRow[]): CandidateRow[] {
    const order = new Map(request.values.map((v, index) => [v.key, index]));
    const byRecord = new Map<string, CandidateRow[]>();
    for (const row of batchRows) {
        if (!order.has(row.input.key)) continue;
        const id = `${row.module}|${row.id}`;
        byRecord.set(id, [...(byRecord.get(id) ?? []), row]);
    }
    const out: CandidateRow[] = [];
    for (const matches of byRecord.values()) {
        let best = matches[0];
        if (request.method !== 'email') {
            const rank = (r: CandidateRow) => request.target.fields.indexOf(r.matchedField) * 10_000 + (order.get(r.input.key) ?? 0);
            best = matches.reduce((a, b) => (rank(b) < rank(a) ? b : a));
        }
        const input = request.values[order.get(best.input.key)!];
        const matchKind = request.method === 'phone' ? matchKindOf('phone', best.stored, input.value) : best.matchKind;
        out.push({ ...best, input, matchKind });
        if (out.length >= MAX_HITS_PER_RULE) break;
    }
    return out;
}

/** SQL Server's `=` under the database's case-insensitive collation (trailing spaces ignored). */
const sqlEqual = (a: string | null | undefined, b: string) => typeof a === 'string' && a.trimEnd().toLowerCase() === b.trimEnd().toLowerCase();
const text = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const strings = (value: unknown): string[] => (Array.isArray(value) ? value : [value]).filter((v): v is string => typeof v === 'string');

const toRow = (module: DupModule, record: ChunkRecord, hit: Pick<CandidateRow, 'matchedField' | 'stored' | 'input' | 'matchKind'>): CandidateRow => ({
    module,
    id: record.id,
    code: record.code,
    name: record.name,
    organizationName: record.organizationName,
    assignedTo: record.assignedTo,
    createdBy: record.createdBy,
    ...(module === 'organizations' ? { tradeName: text(record.values.tradeName) } : {}),
    ...hit,
});

/** Whether a stored value of the chunk matches an input value, as the candidate source's query and check would. */
function chunkValueMatches(method: CandidateRequest['method'], stored: string, input: NormalisedValue): boolean {
    switch (method) {
        case 'phone':
            return phoneMatchVariants(input.key).includes(stored);
        case 'email':
            return stored.trim().toLowerCase() === input.key;
        case 'gstNumber':
        case 'pan':
        case 'exact':
            return equalMatches(method, stored, input);
        default:
            return false;
    }
}

/**
 * The earlier rows of the chunk a read would also return (they are saved by the time the row path reads), oldest
 * first. Only reads of the chunk's own module; new rows are live and not Converted, so every scope includes them.
 * Not for company names (`sameNamedWithChunk` picks one match out of stored records and these rows together) nor
 * similar names (never batched).
 */
export function chunkMatches(req: Omit<CandidateRequest, 'limit'>, module: DupModule, earlier: readonly ChunkRecord[]): CandidateRow[] {
    if (req.target.module !== module || earlier.length === 0) return [];
    if (req.method === 'companyName' || req.method === 'fuzzyName' || req.method === 'value') throw new BulkFallback(`${req.method} matches among a chunk's rows`);
    const excluded = new Set(req.exclude.filter((e) => e.module === module).map((e) => e.id));
    const records = earlier.filter((r) => !excluded.has(r.id));
    const out: CandidateRow[] = [];
    for (const record of records) {
        let hit: CandidateRow | null = null;
        for (const field of req.target.fields) {
            for (const stored of strings(record.values[field])) {
                const input = req.values.find((v) => chunkValueMatches(req.method, stored, v));
                if (input) {
                    hit = toRow(module, record, { matchedField: field, stored, input, matchKind: req.method === 'phone' ? matchKindOf('phone', stored, input.value) : 'exact' });
                    break;
                }
            }
            if (hit) break;
        }
        if (hit) out.push(hit);
    }
    return out;
}

/** SQL Server's `ORDER BY organizationName` under the case-insensitive collation, as close as JS gets. */
const byName = new Intl.Collator(undefined, { sensitivity: 'accent' });

/**
 * The row path's candidate list (`findNameCandidates`) when the chunk's earlier rows are saved too: the stored list
 * (already in the database's order and cut at the limit) with the chunk's candidates placed by legal name (after stored
 * rows of an equal name), cut at the limit again. Exported for tests.
 */
export function mergeNameCandidates<T extends { organizationName: string }>(stored: readonly T[], chunk: readonly T[], limit = NAME_CANDIDATE_LIMIT): T[] {
    const sorted = [...chunk].sort((a, b) => byName.compare(a.organizationName, b.organizationName));
    const out: T[] = [];
    let s = 0;
    let c = 0;
    while (out.length < limit && (s < stored.length || c < sorted.length)) {
        if (c >= sorted.length || (s < stored.length && byName.compare(stored[s].organizationName, sorted[c].organizationName) <= 0)) out.push(stored[s++]);
        else out.push(sorted[c++]);
    }
    return out;
}

/**
 * `findSameNamedOrganization` over stored organizations and the chunk's earlier rows together (the row path has saved
 * them): an exact legal name (stored first, the older record), an exact trade name (likewise), else the best-ranked
 * candidate of the one capped candidate list when it is the same legal name. Only that one winner is then held against
 * the rule's target columns, as `findCompanyNames` does. Stored reads run on `tx`, inside the chunk's transaction.
 */
async function sameNamedWithChunk(tx: TransactionClient, req: Omit<CandidateRequest, 'limit'>, earlier: readonly ChunkRecord[]): Promise<CandidateRow[]> {
    const excluded = req.exclude.filter((e) => e.module === 'organizations').map((e) => e.id);
    const records = earlier.filter((r) => !excluded.includes(r.id));
    const out: CandidateRow[] = [];
    for (const input of req.values) {
        const name = input.value;
        let row: CandidateRow | null = null;
        const chunkHit = (record: ChunkRecord, matchedField: string, matchKind: 'exact' | 'canonical') =>
            toRow('organizations', record, { matchedField, stored: text(record.values[matchedField]) ?? '', input, matchKind });
        const exact = await findExactNameMatch(tx, name, excluded);
        const chunkLegal = exact?.matchedField === 'organizationName' ? undefined : records.find((r) => sqlEqual(text(r.values.organizationName), name));
        const chunkTrade = exact || chunkLegal ? undefined : records.find((r) => sqlEqual(text(r.values.tradeName), name));
        if (exact?.matchedField === 'organizationName') row = sameNamedOrganizationRow(exact, input);
        else if (chunkLegal) row = chunkHit(chunkLegal, 'organizationName', 'exact');
        else if (exact) row = sameNamedOrganizationRow(exact, input);
        else if (chunkTrade) row = chunkHit(chunkTrade, 'tradeName', 'exact');
        else {
            const terms = nameSearchTerms(name).map((t) => t.toLowerCase());
            if (terms.length > 0) {
                const fromChunk = new Map<NameCandidate, ChunkRecord>();
                for (const r of records) {
                    if (!terms.some((t) => [text(r.values.organizationName), text(r.values.tradeName)].some((v) => v?.toLowerCase().includes(t)))) continue;
                    fromChunk.set(
                        {
                            id: r.id,
                            accountCode: r.code ?? '',
                            organizationName: text(r.values.organizationName) ?? '',
                            tradeName: text(r.values.tradeName),
                            billingCity: null,
                            billingState: null,
                            accountStatus: '',
                            gstNumber: null,
                        },
                        r,
                    );
                }
                const candidates = mergeNameCandidates(await findNameCandidates(tx, name, excluded), [...fromChunk.keys()]);
                const found = duplicateAmongCandidates(candidates, name);
                const record = found && fromChunk.get(found.record);
                if (found) row = record ? chunkHit(record, found.matchedField, found.matchKind) : sameNamedOrganizationRow(found, input);
            }
        }
        if (row && req.target.fields.includes(row.matchedField)) out.push(row);
    }
    return withOwners(tx, 'organizations', out);
}
