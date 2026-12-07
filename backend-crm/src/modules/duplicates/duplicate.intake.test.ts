import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { DuplicateError } from './duplicate.errors.js';
import { intakeRecord, type IntakeArgs, type IntakeDeps } from './duplicate.intake.js';
import type { DuplicateMatchDto } from './duplicate.types.js';
import { currentDuplicatePolicy } from './duplicatePolicy.js';

const user: AuthUser = { id: 9, username: 'indiamart', role: 'Admin' };

const match = (over: Partial<DuplicateMatchDto>): DuplicateMatchDto => ({
    ref: 'r'.repeat(22),
    ruleId: 'leads.mobile',
    ruleLabel: 'Same mobile number',
    action: 'warn',
    acknowledged: false,
    field: 'mobile',
    fieldLabel: 'Mobile',
    method: 'phone',
    value: '+919811234567',
    module: 'contacts',
    matchedField: 'mobile',
    matchKind: 'exact',
    visible: true,
    id: 'c1',
    ...over,
});

const refusal = (code: 'DUPLICATE_RECORD' | 'DUPLICATE_WARNING', matches: DuplicateMatchDto[]) =>
    new DuplicateError('Possible duplicate.', code, [{ message: 'Possible duplicate.', path: ['mobile'] }], { ackToken: null, expiresAt: null, matches, moreCount: 0 }, []);

function deps() {
    const after: string[] = [];
    const d: IntakeDeps = {
        transaction: (fn) => fn({} as TransactionClient),
        afterCreate: async (module, id) => {
            after.push(`${module}:${id}`);
        },
    };
    return { d, after };
}

const args = (over: Partial<IntakeArgs>): IntakeArgs => ({
    module: 'leads',
    source: 'indiamart',
    user,
    onWarn: 'skip',
    onBlock: 'fail',
    create: async () => ({ id: 'l9' }),
    ...over,
});

describe('intakeRecord', () => {
    it('creates the record and does the post-commit work; "create" accepts warn matches', async () => {
        const { d, after } = deps();
        let policy = '';
        const result = await intakeRecord(
            args({
                onWarn: 'create',
                create: async () => {
                    policy = currentDuplicatePolicy().onWarn;
                    return { id: 'l9' };
                },
            }),
            d,
        );
        assert.deepEqual(result, { outcome: 'created', record: { module: 'leads', id: 'l9' }, matches: [] });
        assert.equal(policy, 'accept');
        assert.deepEqual(after, ['leads:l9']);
    });

    it('links the first visible exact match, with its module (a lead can match a contact)', async () => {
        const matches = [match({ visible: false, id: undefined, module: 'leads' }), match({ matchKind: 'variant', id: 'c0' }), match({ id: 'c1' })];
        const { d, after } = deps();
        const result = await intakeRecord(args({ onWarn: 'link', create: async () => Promise.reject(refusal('DUPLICATE_WARNING', matches)) }), d);
        assert.deepEqual(result.outcome, 'linked');
        assert.deepEqual(result.record, { module: 'contacts', id: 'c1' });
        assert.equal(result.matches.length, 3);
        assert.deepEqual(after, []);
    });

    it('skips when asked to, or when there is nothing visible to link', async () => {
        const { d } = deps();
        const hidden = [match({ visible: false, id: undefined })];
        assert.equal((await intakeRecord(args({ onWarn: 'link', create: async () => Promise.reject(refusal('DUPLICATE_WARNING', hidden)) }), d)).outcome, 'skipped');
        const skipped = await intakeRecord(args({ onWarn: 'skip', create: async () => Promise.reject(refusal('DUPLICATE_WARNING', [match({})])) }), d);
        assert.deepEqual([skipped.outcome, skipped.record], ['skipped', null]);
        assert.equal((await intakeRecord(args({ onBlock: 'skip', create: async () => Promise.reject(refusal('DUPLICATE_RECORD', [match({ action: 'block' })])) }), d)).outcome, 'skipped');
    });

    it('rethrows a block under "fail", and any other error', async () => {
        const { d } = deps();
        await assert.rejects(intakeRecord(args({ onBlock: 'fail', create: async () => Promise.reject(refusal('DUPLICATE_RECORD', [])) }), d), DuplicateError);
        await assert.rejects(intakeRecord(args({ create: async () => Promise.reject(new Error('boom')) }), d), /boom/);
    });

    it('"linkElseCreate" links an exact match, else creates the record anyway (keeping the matches)', async () => {
        const { d, after } = deps();
        const linked = await intakeRecord(args({ onWarn: 'linkElseCreate', create: async () => Promise.reject(refusal('DUPLICATE_WARNING', [match({})])) }), d);
        assert.deepEqual([linked.outcome, linked.record], ['linked', { module: 'contacts', id: 'c1' }]);

        let calls = 0;
        const policies: string[] = [];
        const variant = [match({ matchKind: 'variant' })];
        const created = await intakeRecord(
            args({
                onWarn: 'linkElseCreate',
                create: async () => {
                    calls += 1;
                    policies.push(currentDuplicatePolicy().onWarn);
                    if (calls === 1) throw refusal('DUPLICATE_WARNING', variant);
                    return { id: 'l10' };
                },
            }),
            d,
        );
        assert.deepEqual([created.outcome, created.record, created.matches.length], ['created', { module: 'leads', id: 'l10' }, 1]);
        assert.deepEqual(policies, ['refuse', 'accept']);
        assert.deepEqual(after, ['leads:l10']);
    });

    it('never links to a deleted record', async () => {
        const { d } = deps();
        const deleted = [match({ deleted: true })];
        const result = await intakeRecord(args({ onBlock: 'link', create: async () => Promise.reject(refusal('DUPLICATE_RECORD', deleted)) }), d);
        assert.deepEqual([result.outcome, result.record], ['skipped', null]);
    });
});
