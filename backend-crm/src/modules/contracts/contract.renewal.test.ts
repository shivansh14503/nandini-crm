import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { contractRenewalReminder, DEFAULT_RENEWAL_DAYS_BEFORE, renewalDaysBeforeFrom, renewalReminderSettingSchema } from './contract.renewal.js';

describe('contract renewal reminder (CRM-463)', () => {
    const now = '2026-12-14T10:00';

    it('falls the set number of days before the End Date at 11:00', () => {
        assert.equal(contractRenewalReminder('2027-12-14', 15, now), '2027-11-29T11:00');
        assert.equal(contractRenewalReminder('2027-12-14', 30, now), '2027-11-14T11:00');
    });

    it('is blank without an End Date or when it would be in the past', () => {
        assert.equal(contractRenewalReminder('', 15, now), '');
        assert.equal(contractRenewalReminder(null, 15, now), '');
        assert.equal(contractRenewalReminder('2026-12-20', 15, now), '');
    });

    it('keeps a past reminder already stored with that value', () => {
        assert.equal(contractRenewalReminder('2026-12-20', 15, now, '2026-12-05T11:00'), '2026-12-05T11:00');
    });

    it('reads the admin setting, else 15 days', () => {
        assert.equal(renewalDaysBeforeFrom(JSON.stringify({ daysBefore: 30 })), 30);
        assert.equal(renewalDaysBeforeFrom(null), DEFAULT_RENEWAL_DAYS_BEFORE);
        assert.equal(renewalDaysBeforeFrom('not json'), DEFAULT_RENEWAL_DAYS_BEFORE);
        assert.equal(renewalDaysBeforeFrom(JSON.stringify({ daysBefore: 0 })), DEFAULT_RENEWAL_DAYS_BEFORE);
    });

    it('accepts whole days from 1 to 365', () => {
        assert.equal(renewalReminderSettingSchema.safeParse({ daysBefore: 7 }).success, true);
        assert.equal(renewalReminderSettingSchema.safeParse({ daysBefore: 0 }).success, false);
        assert.equal(renewalReminderSettingSchema.safeParse({ daysBefore: 2.5 }).success, false);
        assert.equal(renewalReminderSettingSchema.safeParse({ daysBefore: 400 }).success, false);
    });
});
