import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sameInvoiceTotal, whyNotRestorable } from './subOpportunity.service.js';

const parent = { isDeleted: false, opportunityCode: 'OPP-0042', invoiceNo: null, salesStage: 'PO' };

describe('restoring a deleted sub-opportunity (CRM-693)', () => {
    it('is allowed while its opportunity can still be billed in parts, a won one too', () => {
        assert.equal(whyNotRestorable(parent), '');
        assert.equal(whyNotRestorable({ ...parent, invoiceNo: ' ', salesStage: 'Closed Won' }), '');
    });

    it('is refused when the opportunity is deleted, billed in full or Closed Lost', () => {
        assert.match(whyNotRestorable({ ...parent, isDeleted: true }), /OPP-0042 is deleted/);
        assert.notEqual(whyNotRestorable({ ...parent, invoiceNo: 'INV-7' }), '');
        assert.match(whyNotRestorable({ ...parent, salesStage: 'Closed Lost' }), /Closed Lost/);
    });

    it('a Closed Won one comes back only at the total it was invoiced for, give or take its Round Off', () => {
        assert.equal(sameInvoiceTotal(1180, 1180.6), true);
        assert.equal(sameInvoiceTotal(1180, 1240), false);
    });
});
