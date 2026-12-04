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
