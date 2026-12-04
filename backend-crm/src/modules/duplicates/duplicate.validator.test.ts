import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_EMAILS_PER_RECORD } from '../shared/entityEmails.js';
import { dismissalListQuerySchema, duplicateCheckSchema, duplicateDismissSchema, duplicateGroupsSchema, finderRulesQuerySchema, MAX_DISMISS_IDS } from './duplicate.validator.js';

/** POST /api/duplicates/check body (DAT-01): a list may hold as many values as a record may. */

const emails = (n: number) => Array.from({ length: n }, (_, i) => `person${i}@acme.in`);

describe('duplicateCheckSchema', () => {
    it("accepts a record's full email list (up to the per-record limit) beside its mobile", () => {
        const parsed = duplicateCheckSchema.safeParse({ module: 'contacts', values: { mobile: '+919811234567', emailAddress: emails(MAX_EMAILS_PER_RECORD) } });
        assert.equal(parsed.success, true);
    });

    it('refuses a list longer than a record may hold', () => {
        const parsed = duplicateCheckSchema.safeParse({ module: 'contacts', values: { emailAddress: emails(MAX_EMAILS_PER_RECORD + 1) } });
        assert.equal(parsed.success, false);
    });
});

describe('duplicate finder schemas (DAT-02)', () => {
    it('groups: a merge module, a rule, a cursor of at most 400 characters and a page of 1–50 (25 by default)', () => {
        assert.deepEqual(duplicateGroupsSchema.parse({ module: 'leads', ruleId: 'leads.mobile' }), { module: 'leads', ruleId: 'leads.mobile', limit: 25 });
        assert.equal(duplicateGroupsSchema.safeParse({ module: 'leads', ruleId: 'leads.mobile', limit: 50, cursor: 'x'.repeat(400) }).success, true);
        for (const bad of [
            { module: 'products', ruleId: 'products.name' },
            { module: 'leads' },
            { module: 'leads', ruleId: 'leads.mobile', limit: 0 },
            { module: 'leads', ruleId: 'leads.mobile', limit: 51 },
            { module: 'leads', ruleId: 'leads.mobile', limit: 2.5 },
            { module: 'leads', ruleId: 'leads.mobile', limit: '10' },
            { module: 'leads', ruleId: 'leads.mobile', cursor: 'x'.repeat(401) },
        ]) {
            assert.equal(duplicateGroupsSchema.safeParse(bad).success, false, JSON.stringify(bad).slice(0, 80));
        }
        assert.equal(finderRulesQuerySchema.safeParse({ module: 'referrals' }).success, false);
    });

    it(`dismissals: a pair of 2–${MAX_DISMISS_IDS} ids, or a rule and a value`, () => {
        const ids = (n: number) => Array.from({ length: n }, (_, i) => `id${i}`);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'pair', ids: ids(2) }).success, true);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'pair', ids: ids(MAX_DISMISS_IDS) }).success, true);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'pair', ids: ids(1) }).success, false);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'pair', ids: ids(MAX_DISMISS_IDS + 1) }).success, false);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'value', ruleId: 'contacts.mobile', value: '+919811234567' }).success, true);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'value', ruleId: 'contacts.mobile', value: '  ' }).success, false);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'value', value: 'x' }).success, false);
        assert.equal(duplicateDismissSchema.safeParse({ module: 'contacts', kind: 'other', ids: ids(2) }).success, false);
        assert.deepEqual(dismissalListQuerySchema.parse({ limit: '20' }), { limit: 20 });
    });
});
