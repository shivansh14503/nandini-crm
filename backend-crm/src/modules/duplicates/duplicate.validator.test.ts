import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MAX_EMAILS_PER_RECORD } from '../shared/entityEmails.js';
import { duplicateCheckSchema } from './duplicate.validator.js';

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
