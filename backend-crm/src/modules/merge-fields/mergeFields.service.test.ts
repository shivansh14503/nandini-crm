import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { recordMergeValues, userMergeValues } from './mergeFields.service.js';

describe('merge data of a record', () => {
    it('lifts custom fields, adds the record No. and the link', () => {
        const values = recordMergeValues('leads', { id: 'L 1', leadCode: 'LD-0001', name: 'Acme', customFields: { po_number: 'PO-9', name: 'shadowed' } }, 'https://crm.example.in/');
        assert.equal(values.name, 'Acme', 'a built-in field wins over a custom field of the same key');
        assert.equal(values.po_number, 'PO-9');
        assert.equal(values.code, 'LD-0001');
        assert.equal(values.link, 'https://crm.example.in/leads/L%201');
        assert.equal('customFields' in values, false);
    });

    it('has no record No. for modules without one', () => {
        assert.equal('code' in recordMergeValues('referrals', { id: 'r1' }, 'https://crm.example.in'), false);
    });

    it('writes a user with a first name taken from the full name when missing', () => {
        const user = userMergeValues({
            username: 'asha.k',
            fullName: 'Asha Kulkarni',
            firstName: null,
            lastName: null,
            email: 'asha@x.in',
            phone: null,
            officePhone: null,
            jobTitle: 'Inside Sales',
            department: null,
        });
        assert.equal(user.firstName, 'Asha');
        assert.equal(user.jobTitle, 'Inside Sales');
        assert.equal(user.phone, '');
        assert.equal(userMergeValues(null).fullName, '');
    });
});
