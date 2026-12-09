import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { channelsFor, ccDedupeKey, forNames, notificationEmailKey } from './notification.delivery.js';
import { defaultTypeSetting } from './notificationCenter.setting.js';

describe('channelsFor', () => {
    const reminder = { ...defaultTypeSetting('activity_reminder'), email: true };

    it('follows the company setting for users without choices', () => {
        assert.deepEqual(channelsFor('activity_reminder', reminder, {}), { bell: true, email: true, push: true });
        assert.deepEqual(channelsFor('activity_reminder', { ...reminder, email: false, push: false }, null), { bell: true, email: false, push: false });
    });

    it('applies the user’s switches; the bell off turns the whole type off', () => {
        assert.deepEqual(channelsFor('activity_reminder', reminder, { activity_reminder: { email: false } }), { bell: true, email: false, push: true });
        assert.deepEqual(channelsFor('activity_reminder', reminder, { activity_reminder: { bell: false, email: true, push: true } }), { bell: false, email: false, push: false });
    });

    it('never turns on a channel the company keeps off', () => {
        assert.deepEqual(channelsFor('activity_reminder', { ...reminder, push: false }, { activity_reminder: { push: true } }).push, false);
    });

    it('ignores the user’s choices when the company doesn’t let users change the type', () => {
        assert.deepEqual(channelsFor('activity_reminder', { ...reminder, userChoice: false }, { activity_reminder: { bell: false } }), { bell: true, email: true, push: true });
    });

    it('sends no generic email for a type that has its own or none', () => {
        assert.equal(channelsFor('security_alert', { ...defaultTypeSetting('security_alert'), email: true }, null).email, false);
        assert.equal(channelsFor('workers_down', { ...defaultTypeSetting('workers_down'), email: true }, null).email, false);
    });
});

describe('copy and email keys', () => {
    it('names up to two recipients', () => {
        assert.equal(forNames(['Asha']), 'For Asha');
        assert.equal(forNames(['Asha', 'Ravi']), 'For Asha, Ravi');
        assert.equal(forNames(['Asha', 'Ravi', 'Om', 'Meera']), 'For Asha, Ravi and 2 more');
    });

    it('keeps keys within 200 characters', () => {
        assert.ok(ccDedupeKey('x'.repeat(200), 'A.Very.Long.Username.Indeed').length <= 200);
        assert.equal(ccDedupeKey('k', 'Palak'), ccDedupeKey('k', 'palak'));
        assert.equal(notificationEmailKey('activity_reminder:a1:palak'), 'notify:activity_reminder:a1:palak');
        assert.ok(notificationEmailKey('x'.repeat(200)).length <= 200);
    });
});
