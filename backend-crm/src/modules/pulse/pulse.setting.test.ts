import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { noticeHash } from './pulse.notice.js';
import { defaultPulse, pulseSettingsSchema, type PulseSettings } from './pulse.setting.js';

const messageOf = (change: (settings: PulseSettings) => void): string | undefined => {
    const settings = defaultPulse();
    change(settings);
    return pulseSettingsSchema.safeParse(settings).error?.issues[0].message;
};

describe('the Pulse setting', () => {
    it('records nothing until an admin switches it on', () => {
        assert.equal(defaultPulse().enabled, false);
        assert.equal(defaultPulse().notice.ask, true);
    });

    it('lets each attention rule be switched off', () => {
        assert.equal(
            messageOf((s) => (s.attention = { notSignedInBy: null, idleMinutes: null, lateItems: null, onTimeBelow: null })),
            undefined,
        );
    });

    it('refuses a value that is not one of the choices, an odd time and an empty notice', () => {
        assert.equal(
            messageOf((s) => (s.record.idleAfterMinutes = 1)),
            'Pick after how many minutes somebody is idle.',
        );
        assert.equal(
            messageOf((s) => (s.attention.notSignedInBy = '25:00')),
            'Pick a time such as 11:00.',
        );
        assert.equal(
            messageOf((s) => (s.notice.text = '  ')),
            'Write the notice staff see.',
        );
        assert.equal(
            messageOf((s) => (s.keep.detailDays = 9999)),
            'Pick how long the details are kept.',
        );
    });
});

describe('noticeHash', () => {
    it('is the same notice whatever its line ends and outer spaces, and another one when a word changes', () => {
        assert.equal(noticeHash('One\r\ntwo '), noticeHash('One\ntwo'));
        assert.notEqual(noticeHash('One\ntwo'), noticeHash('One\nthree'));
    });
});
