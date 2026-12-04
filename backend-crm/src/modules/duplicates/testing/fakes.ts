import type { NextFunction, Request, Response } from 'express';
import type { TransactionClient } from '../../../config/prisma.js';
import { auditContextMiddleware } from '../../../services/auditContext.js';
import type { CandidateRequest, CandidateRow, CandidateSource } from '../duplicate.candidates.js';
import { matchKindOf } from '../match/normalise.js';

/**
 * Test doubles for the duplicate rules engine (DAT-01): a request's audit context (for `X-Duplicate-Ack`), a
 * transaction client that records the application locks taken, and an in-memory candidate source.
 */

/** Runs `fn` inside the audit context of a request carrying `headers` (as the first middleware opens it). */
export function inRequest<T>(headers: Record<string, string>, fn: () => Promise<T> | T): Promise<T> {
    const lower = Object.fromEntries(Object.entries(headers).map(([k, v]) => [k.toLowerCase(), v]));
    const req = { method: 'POST', headers: lower, get: (name: string) => lower[name.toLowerCase()] } as unknown as Request;
    const res = { setHeader: () => undefined } as unknown as Response;
    return new Promise<T>((resolve, reject) => {
        const next: NextFunction = () => {
            Promise.resolve().then(fn).then(resolve, reject);
        };
        auditContextMiddleware(req, res, next);
    });
}

export interface FakeTxOptions {
    /** Document Series modules whose numbers are shown (`shownNumberModules`). */
    shown?: string[];
    users?: { username: string; fullName: string }[];
    /** Stored rows `loadRecordValues` reads, by Prisma model then id. */
    records?: Partial<Record<'lead' | 'contact' | 'organization' | 'partnerCompany' | 'referral' | 'product', Record<string, Record<string, unknown>>>>;
}

/** A transaction client stand-in: `$queryRaw` records the lock resources `acquireLocks` asks for. */
export function fakeTx(options: FakeTxOptions = {}) {
    const locks: string[][] = [];
    const model = (name: keyof NonNullable<FakeTxOptions['records']>) => ({
        async findUnique(args: { where: { id: string } }) {
            const row = options.records?.[name]?.[args.where.id];
            return row ? { ...row } : null;
        },
    });
    const tx = {
        async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
            locks.push(JSON.parse(String(values[0])) as string[]);
            return [{ result: 0 }];
        },
        documentSeries: { findMany: async () => (options.shown ?? []).map((module) => ({ module })) },
        user: {
            findMany: async (args: { where: { username: { in: string[] } } }) =>
                (options.users ?? []).filter((u) => args.where.username.in.some((n) => n.toLowerCase() === u.username.toLowerCase())),
        },
        lead: model('lead'),
        contact: model('contact'),
        organization: model('organization'),
        partnerCompany: model('partnerCompany'),
        referral: model('referral'),
        product: model('product'),
    } as unknown as TransactionClient;
    return { tx, locks };
}

export type FakeCandidate = Omit<CandidateRow, 'input' | 'matchKind' | 'matchedField' | 'stored'> & {
    /** Stored values by column (a list for emails). */
    values: Record<string, string | string[]>;
    /** Leads only: Converted leads are left out of `open` targets. */
    status?: string;
};

/**
 * An in-memory candidate source with the Prisma source's rules for equality matches: exclusions, scope, oldest first
 * (array order), at most `limit` rows. Matches when a stored value equals an input key (case-insensitively).
 */
export function fakeSource(rows: FakeCandidate[]) {
    const requests: CandidateRequest[] = [];
    const source: CandidateSource = {
        async find(req) {
            requests.push(req);
            const out: CandidateRow[] = [];
            for (const row of rows) {
                if (row.module !== req.target.module) continue;
                if (req.exclude.some((e) => e.module === row.module && e.id === row.id)) continue;
                if (row.isDeleted && req.target.scope !== 'all') continue;
                if (req.target.scope === 'open' && row.status === 'Converted') continue;
                let hit: CandidateRow | null = null;
                for (const field of req.target.fields) {
                    const stored = ([] as string[]).concat(row.values[field] ?? []);
                    for (const value of stored) {
                        const input = req.values.find((v) => v.key.toLowerCase() === value.toLowerCase() || v.value.toLowerCase() === value.toLowerCase());
                        if (input) {
                            const { values: _values, status: _status, ...base } = row;
                            hit = { ...base, matchedField: field, stored: value, input, matchKind: matchKindOf(req.method, value, input.value) };
                            break;
                        }
                    }
                    if (hit) break;
                }
                if (hit) out.push(hit);
                if (out.length >= req.limit) break;
            }
            return out;
        },
    };
    return { source, requests };
}

// ── An in-memory database for the real Prisma candidate source ───────────────

export type MemoryRow = Record<string, unknown> & { id: string };

/** The tables `prismaCandidateSource` and the name lookups read, by Prisma model; `entityEmail` rows carry `<model>Id`. */
export interface MemoryTables {
    lead?: MemoryRow[];
    contact?: MemoryRow[];
    organization?: MemoryRow[];
    partnerCompany?: MemoryRow[];
    referral?: MemoryRow[];
    product?: MemoryRow[];
    entityEmail?: Record<string, unknown>[];
    /** "Not duplicates" marks (DAT-02 finder). */
    duplicateDismissal?: MemoryRow[];
}

/** Raw SQL the finder's scan sends (`$queryRawUnsafe`): the test answers it. */
export type RawHandler = (sql: string, params: unknown[]) => unknown[] | Promise<unknown[]>;

const MODELS = ['lead', 'contact', 'organization', 'partnerCompany', 'referral', 'product'] as const;
type Model = (typeof MODELS)[number];

/** SQL Server's comparison under a case-insensitive collation (trailing spaces ignored); a missing column is NULL. */
const sqlSame = (a: unknown, b: unknown) =>
    typeof a === 'string' && typeof b === 'string' ? a.trimEnd().toLowerCase() === b.trimEnd().toLowerCase() : (a ?? null) === (b ?? null);

/**
 * A transaction client over in-memory tables, enough for `prismaCandidateSource` (phone / email / GSTIN / PAN / exact /
 * company-name reads, `findAll` included), `acquireLocks` (recorded) and the 409's lookups. It evaluates the `where`
 * operators those reads use (`in`, `notIn`, `not`, `contains`, `startsWith`, `OR`, `AND`, `NOT`, relation `is`) with
 * the collation's case-insensitive comparison, `orderBy` (plain and relation columns) and `take`. `select` is ignored
 * (whole rows come back). Rows sort by `createdAt` as given (numbers).
 */
export function memoryDb(tables: MemoryTables, options: FakeTxOptions & { raw?: RawHandler } = {}) {
    const locks: string[][] = [];
    const rawCalls: { sql: string; params: unknown[] }[] = [];
    const owner = (row: Record<string, unknown>, relation: Model) => (tables[relation] ?? []).find((r) => r.id === row[`${relation}Id`]);
    const matches = (row: Record<string, unknown>, where: Record<string, unknown> | undefined): boolean =>
        Object.entries(where ?? {}).every(([key, value]) => {
            if (key === 'OR') return (value as Record<string, unknown>[]).some((w) => matches(row, w));
            if (key === 'AND') return (value as Record<string, unknown>[]).every((w) => matches(row, w));
            if (key === 'NOT') return !matches(row, value as Record<string, unknown>);
            if ((MODELS as readonly string[]).includes(key) && value && typeof value === 'object' && 'is' in value) {
                const o = owner(row, key as Model);
                return Boolean(o) && matches(o!, (value as { is: Record<string, unknown> }).is);
            }
            const cell = row[key];
            if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
                const op = value as { in?: unknown[]; notIn?: unknown[]; not?: unknown; contains?: string; startsWith?: string };
                if (op.in) return op.in.some((v) => sqlSame(cell, v));
                if (op.notIn) return !op.notIn.some((v) => sqlSame(cell, v));
                if ('not' in op) return !sqlSame(cell, op.not);
                if (op.contains !== undefined) return typeof cell === 'string' && cell.toLowerCase().includes(op.contains.toLowerCase());
                if (op.startsWith !== undefined) return typeof cell === 'string' && cell.toLowerCase().startsWith(op.startsWith.toLowerCase());
                return false;
            }
            return sqlSame(cell, value);
        });
    const compare = (a: unknown, b: unknown) =>
        typeof a === 'number' && typeof b === 'number' ? a - b : String(a ?? '').localeCompare(String(b ?? ''));
    const sorter = (orderBy: unknown) => (a: Record<string, unknown>, b: Record<string, unknown>) => {
        for (const spec of [orderBy ?? []].flat() as Record<string, unknown>[]) {
            for (const [key, dir] of Object.entries(spec)) {
                let diff: number;
                if (dir && typeof dir === 'object') {
                    const [inner, innerDir] = Object.entries(dir)[0] as [string, string];
                    diff = compare(owner(a, key as Model)?.[inner], owner(b, key as Model)?.[inner]) * (innerDir === 'desc' ? -1 : 1);
                } else {
                    diff = compare(a[key], b[key]) * (dir === 'desc' ? -1 : 1);
                }
                if (diff !== 0) return diff;
            }
        }
        return 0;
    };
    const read = (rows: Record<string, unknown>[], args: { where?: Record<string, unknown>; orderBy?: unknown; take?: number }) => {
        const found = rows.filter((row) => matches(row, args.where)).sort(sorter(args.orderBy));
        return args.take === undefined ? found : found.slice(0, args.take);
    };
    const model = (name: Model) => ({
        async findMany(args: { where?: Record<string, unknown>; orderBy?: unknown; take?: number }) {
            return read(tables[name] ?? [], args).map((row) => ({ ...row }));
        },
        async findFirst(args: { where?: Record<string, unknown>; orderBy?: unknown }) {
            const [row] = read(tables[name] ?? [], { ...args, orderBy: args.orderBy ?? [{ createdAt: 'asc' }, { id: 'asc' }], take: 1 });
            return row ? { ...row } : null;
        },
        async findUnique(args: { where: { id: string } }) {
            const row = (tables[name] ?? []).find((r) => r.id === args.where.id);
            return row ? { ...row } : null;
        },
    });
    const tx = {
        async $queryRaw(_strings: TemplateStringsArray, ...values: unknown[]) {
            locks.push(JSON.parse(String(values[0])) as string[]);
            return [{ result: 0 }];
        },
        documentSeries: { findMany: async () => (options.shown ?? []).map((module) => ({ module })) },
        user: {
            findMany: async (args: { where: { username: { in: string[] } } }) =>
                (options.users ?? []).filter((u) => args.where.username.in.some((n) => n.toLowerCase() === u.username.toLowerCase())),
        },
        entityEmail: {
            async findMany(args: { where?: Record<string, unknown>; orderBy?: unknown; take?: number; select?: Record<string, unknown> }) {
                const relation = MODELS.find((m) => args.select && m in args.select);
                return read(tables.entityEmail ?? [], args).map((row) => ({ email: row.email, ...(relation ? { [relation]: owner(row, relation) ?? null } : {}) }));
            },
        },
        ...Object.fromEntries(MODELS.map((m) => [m, model(m)])),
        async $queryRawUnsafe(sql: string, ...params: unknown[]) {
            rawCalls.push({ sql, params });
            return options.raw ? options.raw(sql, params) : [];
        },
        duplicateDismissal: {
            async findMany(args: { where?: Record<string, unknown>; orderBy?: unknown; take?: number }) {
                return read(tables.duplicateDismissal ?? [], args).map((row) => ({ ...row }));
            },
            async findFirst(args: { where?: Record<string, unknown> }) {
                const [row] = read(tables.duplicateDismissal ?? [], { ...args, take: 1 });
                return row ? { ...row } : null;
            },
            async findUnique(args: { where: { id: string } }) {
                const row = (tables.duplicateDismissal ?? []).find((r) => r.id === args.where.id);
                return row ? { ...row } : null;
            },
            async create(args: { data: Record<string, unknown> }) {
                const row = { id: `dd${(tables.duplicateDismissal ?? []).length + 1}`, dismissedAt: new Date(), ...args.data } as MemoryRow;
                (tables.duplicateDismissal ??= []).push(row);
                return { ...row };
            },
            async createMany(args: { data: Record<string, unknown>[] }) {
                for (const data of args.data) {
                    (tables.duplicateDismissal ??= []).push({ id: `dd${tables.duplicateDismissal.length + 1}`, dismissedAt: new Date(), ...data } as MemoryRow);
                }
                return { count: args.data.length };
            },
            async delete(args: { where: { id: string } }) {
                const list = tables.duplicateDismissal ?? [];
                const i = list.findIndex((r) => r.id === args.where.id);
                const [row] = list.splice(i, 1);
                return row;
            },
        },
    } as unknown as TransactionClient;
    return { tx, locks, tables, rawCalls };
}
