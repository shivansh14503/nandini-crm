import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contactMobileLockKey } from '../contacts/contact.service.js';
import { dupLockKey } from '../duplicates/match/normalise.js';
import { organizationPanLockKey } from '../organizations/organization.import.js';
import { organizationGstLockKey, organizationNameLockKey } from '../organizations/organization.service.js';
import { productNameLockKey } from '../products/product.service.js';
import { ackChanges, DUPLICATES_ACKNOWLEDGED_KEY, restoreAckChanges } from './duplicateAudit.js';

/**
 * DAT-01 §7 / D4: the import's bulk writers keep their own duplicate checks in PR A, but take the duplicate rules' lock
 * keys (`dup:<space>:<key>`), so a bulk chunk and a form save of the same value queue behind each other.
 */
describe('delegated duplicate lock keys', () => {
    it('contact mobile uses the phone space', () => {
        assert.equal(contactMobileLockKey('+919811234567'), dupLockKey('phone', '+919811234567'));
        assert.equal(contactMobileLockKey('+919811234567'), 'dup:phone:+919811234567');
    });

    it('organization name uses the org space on the canonical name, so "Pvt Ltd" twins share it', () => {
        assert.equal(organizationNameLockKey('ABC Pvt Ltd'), organizationNameLockKey('ABC Private Limited'));
        assert.equal(organizationNameLockKey('  ABC Pvt Ltd '), organizationNameLockKey('ABC Pvt Ltd'));
        assert.ok(organizationNameLockKey('ABC Pvt Ltd').startsWith('dup:org:'));
    });

    it('GSTIN, PAN and product name use the gstin, pan and exact spaces', () => {
        assert.equal(organizationGstLockKey('27AAPFU0939F1ZV'), dupLockKey('gstin', '27AAPFU0939F1ZV'));
        assert.equal(organizationPanLockKey('AAPFU0939F'), dupLockKey('pan', 'AAPFU0939F'));
        assert.equal(productNameLockKey('  Tally Prime '), dupLockKey('exact', 'tally prime'));
        assert.equal(productNameLockKey('TALLY PRIME'), productNameLockKey('tally prime'));
    });
});

describe('acknowledged duplicates on the audit entry', () => {
    const ack = [{ ruleId: 'contacts.mobile', module: 'contacts', id: 'c1', code: 'CON-1', field: 'mobile', value: '+919811234567' }];

    it('adds _duplicatesAcknowledged only when something was acknowledged', () => {
        assert.deepEqual(ackChanges([]), {});
        assert.deepEqual(ackChanges(ack), { [DUPLICATES_ACKNOWLEDGED_KEY]: ack });
        assert.equal(DUPLICATES_ACKNOWLEDGED_KEY, '_duplicatesAcknowledged');
    });

    it('gives a RESTORE entry changes only for acknowledged duplicates', () => {
        assert.equal(restoreAckChanges([]), undefined);
        assert.deepEqual(restoreAckChanges(ack), { _duplicatesAcknowledged: ack });
    });
});
