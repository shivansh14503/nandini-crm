import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import { baseWhere, prismaCandidateSource, type CandidateRequest } from './duplicate.candidates.js';
import { DUP_MODULES } from './core/rules.js';
import { normaliseValues } from './match/normalise.js';

/**
 * Duplicate rules (DAT-01): the Prisma candidate source over an in-memory organization table. Only what the company-name
 * lookup reads is faked: equality on plain columns (ignoring case, as the SQL collation does), `id: { in / notIn }`,
 * `NOT`, and the name candidate query (`OR` of `contains`, treated as every live row; the in-memory ranking decides).
 */

type Row = Record<string, unknown> & { id: string };

const same = (a: unknown, b: unknown) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);

function matches(row: Row, where: Record<string, unknown>): boolean {
    return Object.entries(where).every(([key, value]) => {
        if (key === 'OR' || key === 'AND') return true;
        if (key === 'NOT') return !matches(row, value as Record<string, unknown>);
        if (value && typeof value === 'object' && !Array.isArray(value)) {
            const op = value as { in?: unknown[]; notIn?: unknown[] };
            if (op.in) return op.in.some((v) => same(row[key], v));
            if (op.notIn) return !op.notIn.some((v) => same(row[key], v));
        }
        return same(row[key], value);
    });
}

function fakeDb(organizations: Row[]): TransactionClient {
    const sorted = () => [...organizations].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
    return {
        organization: {
            async findFirst({ where }: { where: Record<string, unknown> }) {
                return sorted().find((row) => matches(row, where)) ?? null;
            },
            async findMany({ where, take }: { where: Record<string, unknown>; take?: number }) {
                const found = sorted().filter((row) => matches(row, where));
                return take === undefined ? found : found.slice(0, take);
            },
        },
    } as unknown as TransactionClient;
}

const org = (id: string, organizationName: string, tradeName: string | null, createdAt: string): Row => ({
    id,
    accountCode: `ORG-${id}`,
    organizationName,
    tradeName,
    billingCity: null,
    billingState: null,
    accountStatus: 'Active',
    gstNumber: null,
    isDeleted: false,
    assignedTo: 'asha',
    createdBy: 'asha',
    createdAt,
});

const companyNameRequest = (name: string, exclude: CandidateRequest['exclude']): CandidateRequest => ({
    method: 'companyName',
    kind: 'companyName',
    target: { module: 'organizations', fields: ['organizationName', 'tradeName'], scope: 'live' },
    values: normaliseValues('companyName', name),
    exclude,
    limit: 6,
});

describe('duplicate candidates: organization company names', () => {
    it('leaves out every excluded organization, so the record being edited never hides a real twin', async () => {
        // R (being edited) has the typed name as its trade name; Z is another exclusion; Y is the real canonical twin.
        const rows = [
            org('Z', 'ZED INDUSTRIES PVT LTD', null, '2026-01-01'),
            org('R', 'REX HOLDINGS PVT LTD', 'FOO TRADERS PVT LTD', '2026-01-02'),
            org('Y', 'FOO TRADERS PRIVATE LIMITED', null, '2026-01-03'),
        ];
        const source = prismaCandidateSource(fakeDb(rows));
        const found = await source.find(
            companyNameRequest('Foo Traders Pvt Ltd', [
                { module: 'organizations', id: 'Z' },
                { module: 'organizations', id: 'R' },
            ]),
        );
        assert.deepEqual(
            found.map((r) => [r.id, r.matchedField, r.matchKind]),
            [['Y', 'organizationName', 'canonical']],
        );
        // Without the exclusions the exact trade name leads, as the organization form's check reports it.
        const open = await source.find(companyNameRequest('Foo Traders Pvt Ltd', []));
        assert.deepEqual(
            open.map((r) => [r.id, r.matchedField, r.matchKind]),
            [['R', 'tradeName', 'exact']],
        );
    });
});

describe('duplicate candidates: base where', () => {
    const where = (module: CandidateRequest['target']['module'], scope: CandidateRequest['target']['scope']) => baseWhere({ target: { module, fields: [], scope }, exclude: [] });

    it('takes live records only (a merged record is soft-deleted), and open leads for scope `open`', () => {
        for (const module of DUP_MODULES) assert.deepEqual(where(module, 'live'), { isDeleted: false });
        assert.deepEqual(where('leads', 'open'), { isDeleted: false, status: { not: 'Converted' } });
    });
});
