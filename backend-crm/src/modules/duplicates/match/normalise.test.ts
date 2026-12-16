import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { canonicalizeOrgName } from '../../../utils/organizationName.js';
import { dupLockKey, lockKeysFor, matchKeysFor, matchKindOf, normaliseFor, normaliseValues, phoneMatchVariants } from './normalise.js';

describe('normaliseFor', () => {
    it('gives phone numbers their E.164 key, and none for an invalid number', () => {
        assert.deepEqual(normaliseFor('phone', '98112 34567'), ['+919811234567']);
        assert.deepEqual(normaliseFor('phone', '+1 (415) 555-0123'), ['+14155550123']);
        assert.deepEqual(normaliseFor('phone', '12345'), []);
        assert.deepEqual(normaliseFor('phone', '  '), []);
        assert.deepEqual(normaliseFor('phone', undefined), []);
    });

    it('lower-cases emails, one key per address of a list (strings or { email })', () => {
        assert.deepEqual(normaliseFor('email', ' Ravi@Acme.IN '), ['ravi@acme.in']);
        assert.deepEqual(normaliseFor('email', [{ email: 'A@x.in' }, { email: 'a@X.in' }, { email: 'b@x.in' }]), ['a@x.in', 'b@x.in']);
        assert.deepEqual(normaliseFor('email', ['c@x.in', '']), ['c@x.in']);
    });

    it('strips spaces from GST Number / PAN and upper-cases them', () => {
        assert.deepEqual(normaliseFor('gstNumber', ' 27aapfu 0939f1zv '), ['27AAPFU0939F1ZV']);
        assert.deepEqual(normaliseFor('pan', 'aapfu0939f'), ['AAPFU0939F']);
    });

    it('keys company names on the canonical legal name, as the organization name lock does', () => {
        assert.deepEqual(normaliseFor('companyName', 'ABC Pvt Ltd'), normaliseFor('companyName', 'ABC Private Limited'));
        assert.deepEqual(normaliseFor('companyName', ' ABC Pvt Ltd '), [canonicalizeOrgName('ABC Pvt Ltd')]);
        // The value shown back to the user stays as typed (trimmed).
        assert.deepEqual(normaliseValues('companyName', ' ABC Pvt Ltd '), [{ value: 'ABC Pvt Ltd', key: canonicalizeOrgName('ABC Pvt Ltd') }]);
        assert.deepEqual(normaliseValues('exact', ' Tally Prime '), [{ value: 'Tally Prime', key: 'tally prime' }]);
    });
});

describe('phoneMatchVariants', () => {
    it("doesn't let +1 and +91 numbers sharing their last ten digits collide", () => {
        const us = phoneMatchVariants('+14155550123');
        const india = phoneMatchVariants('+914155550123');
        assert.ok(!us.some((v) => india.includes(v)));
        assert.deepEqual(us.sort(), ['+14155550123', '14155550123']);
    });

    it('treats the +91 national and 0 + national forms as variants', () => {
        assert.deepEqual(phoneMatchVariants('+919811234567').sort(), ['+919811234567', '09811234567', '919811234567', '9811234567'].sort());
        assert.equal(matchKindOf('phone', '+919811234567', '+919811234567'), 'exact');
        assert.equal(matchKindOf('phone', '9811234567', '+919811234567'), 'variant');
        assert.equal(matchKindOf('companyName', 'abc pvt ltd', 'ABC Pvt Ltd'), 'exact');
        assert.equal(matchKindOf('companyName', 'ABC Private Limited', 'ABC Pvt Ltd'), 'canonical');
    });
});

describe('lock keys', () => {
    it('are dup:<space>:<key>, global per kind of value', () => {
        assert.equal(dupLockKey('phone', '+919811234567'), 'dup:phone:+919811234567');
        assert.deepEqual(lockKeysFor({ method: 'phone', field: 'mobile' }, '9811234567'), ['dup:phone:+919811234567']);
        assert.deepEqual(lockKeysFor({ method: 'email', field: 'emailAddress' }, ['A@x.in']), ['dup:email:a@x.in']);
        assert.deepEqual(lockKeysFor({ method: 'gstNumber', field: 'gstNumber' }, '27aapfu0939f1zv'), ['dup:gstNumber:27AAPFU0939F1ZV']);
        assert.deepEqual(lockKeysFor({ method: 'pan', field: 'panNumber' }, 'aapfu0939f'), ['dup:pan:AAPFU0939F']);
        assert.deepEqual(lockKeysFor({ method: 'exact', field: 'productName' }, ' Tally Prime '), ['dup:exact:tally prime']);
        assert.deepEqual(lockKeysFor({ method: 'exact', field: 'name' }, 'Ravi Kumar'), ['dup:name:ravi kumar']);
        assert.deepEqual(lockKeysFor({ method: 'fuzzyName', field: 'name' }, 'Ravi Kumar'), []);
    });

    it('lock the legal-name floor and the company-name rule on one key', () => {
        const floor = lockKeysFor({ method: 'exact', field: 'organizationName' }, 'ABC Pvt Ltd');
        assert.deepEqual(floor, lockKeysFor({ method: 'companyName', field: 'organizationName' }, 'ABC Private Limited'));
        assert.deepEqual(floor, [dupLockKey('org', canonicalizeOrgName('ABC Pvt Ltd'))]);
        // Partner names use the exact space (case-insensitive), not the org space.
        assert.deepEqual(lockKeysFor({ method: 'exact', field: 'partnerName' }, 'Acme Partners'), ['dup:exact:acme partners']);
    });
});

describe('matchKeysFor', () => {
    it("gives a record's keys for one rule", () => {
        assert.deepEqual(matchKeysFor({ method: 'phone', field: 'mobile' }, { mobile: '+919811234567', name: 'x' }), ['+919811234567']);
        assert.deepEqual(matchKeysFor({ method: 'email', field: 'emailAddress' }, {}), []);
    });
});
