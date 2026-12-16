import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { subjectValues } from './duplicate.fields.js';
import { duplicateMessage, type MessageHit } from './duplicate.messages.js';

/** CRM-357: a lead's GST Number is compared with organizations too, and only for a GST registration type. */
describe("a lead's GST Number (CRM-357)", () => {
    it('counts only for a GST registration type, as the lead stores it', () => {
        assert.equal(subjectValues('leads', { registrationType: 'Registered', gstNumber: '06ACGPA8657D1ZS' }).gstNumber, '06ACGPA8657D1ZS');
        assert.equal(subjectValues('leads', { registrationType: 'Special Economic Zone (SEZ)', gstNumber: '06ACGPA8657D1ZS' }).gstNumber, '06ACGPA8657D1ZS');
        assert.equal(subjectValues('leads', { registrationType: 'Unregistered', gstNumber: '06ACGPA8657D1ZS' }).gstNumber, null);
        // A source that doesn't say (the as-you-type check) is compared as given.
        assert.equal(subjectValues('leads', { gstNumber: '06ACGPA8657D1ZS' }).gstNumber, '06ACGPA8657D1ZS');
    });

    it('names the organization that holds it', () => {
        const hit = (module: 'leads' | 'organizations', name: string, organizationName: string | null = null): MessageHit =>
            ({
                rule: { id: 'leads.gstNumber' },
                subjectModule: 'leads',
                field: 'gstNumber',
                value: '06ACGPA8657D1ZS',
                visible: true,
                matchKind: 'exact',
                target: { module, id: 'x', code: null, name, organizationName, matchedField: 'gstNumber', stored: '06ACGPA8657D1ZS' },
            }) as unknown as MessageHit;
        assert.equal(duplicateMessage(hit('organizations', 'Acme Pvt Ltd'), new Set()), 'GST Number 06ACGPA8657D1ZS is already registered to organization "Acme Pvt Ltd".');
        assert.equal(duplicateMessage(hit('leads', 'Ravi', 'Acme'), new Set()), 'GST Number 06ACGPA8657D1ZS is already registered to lead "Acme".');
    });
});
