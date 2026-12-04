import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { defaultRulesFor } from './core/rules.js';
import { BulkFallback } from '../imports/bulkSave.js';
import { chunkMatches, findDuplicatesBatch, mergeNameCandidates, rowsFor, type ChunkRecord } from './duplicate.batch.js';
import type { CandidateRequest, CandidateRow } from './duplicate.candidates.js';
import { memoryDb } from './testing/fakes.js';
import { dupLockKey, normaliseValues } from './match/normalise.js';

/** DAT-01 PR B: the bulk save's batch duplicate check (its parity with the row path: imports/duplicateParity.test.ts). */

const admin: AuthUser = { id: 1, username: 'asha', role: 'Super Admin' };
const phones = (...list: string[]) => normaliseValues('phone', list);

const request = (method: CandidateRequest['method'], module: CandidateRequest['target']['module'], fields: string[], values: CandidateRequest['values']): Omit<CandidateRequest, 'limit'> => ({
    method,
    kind: method === 'exact' ? 'productName' : (method as 'phone'),
    target: { module, fields, scope: 'live' },
    values,
    exclude: [],
});

const candidate = (id: string, matchedField: string, stored: string, key: string): CandidateRow => ({
    module: 'contacts',
    id,
    code: null,
    name: id,
    organizationName: null,
    assignedTo: 'asha',
    createdBy: 'asha',
    matchedField,
    stored,
    input: { value: key, key },
    matchKind: 'exact',
});

const record = (id: string, values: Record<string, unknown>): ChunkRecord => ({ id, code: null, name: id, organizationName: null, assignedTo: 'asha', createdBy: 'asha', values });

describe('duplicate batch', () => {
    it('takes every planned lock and the writer\'s own in one call, before reading', async () => {
        const { tx, locks } = memoryDb({ contact: [] });
        const rows = [{ mobile: '+919811111111' }, { mobile: '+919822222222', emailAddress: [{ email: 'A@x.in' }] }];
        await findDuplicatesBatch(tx, 'contacts', rows, admin, { rules: defaultRulesFor('contacts'), alsoLock: ['contact:primary:o1', null] });
        assert.equal(locks.length, 1);
        assert.deepEqual(
            locks[0],
            ['contact:primary:o1', dupLockKey('email', 'a@x.in'), dupLockKey('phone', '+919811111111'), dupLockKey('phone', '+919822222222')].map((k) => `crm:${k}`).sort(),
        );
    });

    it("splits a batch read per row: its own values only, first column then first value, at most 6", () => {
        const req = request('phone', 'contacts', ['mobile', 'officePhone'], phones('+919811111111', '+919822222222'));
        const rows = [
            candidate('c1', 'officePhone', '+919811111111', '+919811111111'),
            candidate('c1', 'mobile', '+919822222222', '+919822222222'),
            candidate('c2', 'mobile', '+919833333333', '+919833333333'),
            ...Array.from({ length: 8 }, (_, i) => candidate(`d${i}`, 'mobile', '9811111111', '+919811111111')),
        ];
        const out = rowsFor(req, rows);
        assert.deepEqual(out.map((r) => [r.id, r.matchedField]), [['c1', 'mobile'], ['d0', 'mobile'], ['d1', 'mobile'], ['d2', 'mobile'], ['d3', 'mobile'], ['d4', 'mobile']]);
        assert.equal(out[1].matchKind, 'variant');
    });

    it('matches earlier rows of the chunk as the database would: phone forms, emails in any case, other modules never', () => {
        const earlier = [record('n1', { mobile: '9811111111', emailAddress: ['a@x.in'] }), record('n2', { mobile: '+919811111111' })];
        const byPhone = chunkMatches(request('phone', 'contacts', ['mobile'], phones('+919811111111')), 'contacts', earlier);
        assert.deepEqual(byPhone.map((r) => [r.id, r.matchKind]), [['n1', 'variant'], ['n2', 'exact']]);
        const byEmail = chunkMatches({ ...request('email', 'contacts', ['emailAddress'], normaliseValues('email', 'A@X.in')), kind: 'email' }, 'contacts', earlier);
        assert.deepEqual(byEmail.map((r) => r.id), ['n1']);
        assert.deepEqual(chunkMatches(request('phone', 'leads', ['mobile'], phones('+919811111111')), 'contacts', earlier), []);
    });

    it('company names: the row path\'s one candidate list, stored rows first on an equal name, cut at the limit', () => {
        const stored = [{ organizationName: 'Alpha', id: 's1' }, { organizationName: 'gamma', id: 's2' }, { organizationName: 'Omega', id: 's3' }];
        const chunk = [{ organizationName: 'Zeta', id: 'n1' }, { organizationName: 'Gamma', id: 'n2' }, { organizationName: 'beta', id: 'n3' }];
        assert.deepEqual(mergeNameCandidates(stored, chunk, 10).map((c) => c.id), ['s1', 'n3', 's2', 'n2', 's3', 'n1']);
        assert.deepEqual(mergeNameCandidates(stored, chunk, 4).map((c) => c.id), ['s1', 'n3', 's2', 'n2']);
        // Company and similar names are never matched against the chunk's rows by `chunkMatches`.
        const req = { ...request('companyName', 'organizations', ['organizationName'], normaliseValues('companyName', 'Gamma Pvt Ltd')), kind: 'companyName' as const };
        assert.throws(() => chunkMatches(req, 'organizations', [record('n1', { organizationName: 'Gamma Pvt Ltd' })]), BulkFallback);
        // Other methods: stored first, then the chunk (`enforce` concatenates).
        assert.deepEqual(chunkMatches(request('phone', 'contacts', ['mobile'], phones('+919811111111')), 'contacts', [record('n1', { mobile: '+919811111111' })]).map((r) => r.id), ['n1']);
    });

    it('sends the chunk row by row (BulkFallback) when a similar-name rule is on, before any lock or read', async () => {
        const { tx, locks } = memoryDb({ contact: [] });
        const rules = [
            ...defaultRulesFor('contacts'),
            { id: 'r_similar001', label: 'Similar name', enabled: true, field: 'name', method: 'fuzzyName' as const, targets: [{ module: 'contacts' as const, fields: ['name'], scope: 'live' as const }], action: 'warn' as const, onUpdate: 'whenChanged' as const, builtIn: false },
        ];
        await assert.rejects(findDuplicatesBatch(tx, 'contacts', [{ name: 'Ravi', mobile: '+919811111111' }], admin, { rules }), BulkFallback);
        assert.equal(locks.length, 0);
        // A disabled one doesn't.
        await findDuplicatesBatch(tx, 'contacts', [{ name: 'Ravi', mobile: '+919811111111' }], admin, { rules: rules.map((r) => ({ ...r, enabled: r.method !== 'fuzzyName' && r.enabled })) });
        assert.equal(locks.length, 1);
    });
});

describe('duplicate batch: merged records (DAT-02)', () => {
    const contact = (id: string, mobile: string, extra: Record<string, unknown> = {}) => ({
        id,
        contactCode: `CON-${id}`,
        name: `Contact ${id}`,
        organizationName: null,
        assignedTo: 'asha',
        createdBy: 'asha',
        createdAt: 1,
        mobile,
        officePhone: null,
        isDeleted: false,
        ...extra,
    });

    it('never matches a merged record: it is deleted, and the live-scope reads leave it out', async () => {
        const { tx } = memoryDb({ contact: [contact('m1', '+919811111111', { isDeleted: true, mergedIntoId: 's1', createdAt: 1 }), contact('s1', '+919822222222', { createdAt: 2 })] });
        const rows = [{ mobile: '+919811111111' }, { mobile: '+919822222222' }];
        const batch = await findDuplicatesBatch(tx, 'contacts', rows, admin, { rules: defaultRulesFor('contacts') });
        assert.deepEqual(await batch.enforce(0, []), { acknowledged: [] });
        // The live record holding the other number still warns (control).
        await assert.rejects(batch.enforce(1, []), (err: unknown) => (err as { code?: string }).code === 'DUPLICATE_WARNING');
    });
});
