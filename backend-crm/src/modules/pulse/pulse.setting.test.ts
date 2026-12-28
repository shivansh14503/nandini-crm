import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultPulse, LEVEL_HIGH_CHOICES, LEVEL_MEDIUM_CHOICES, pulseSettingsSchema, type PulseSettings } from './pulse.setting.js';

const messageOf = (change: (settings: PulseSettings) => void): string | undefined => {
    const settings = defaultPulse();
    change(settings);
    return pulseSettingsSchema.safeParse(settings).error?.issues[0].message;
};

describe('the Pulse setting', () => {
    it('records nothing until an admin switches it on', () => {
        assert.equal(defaultPulse().enabled, false);
    });

    it('reads a setting saved before locations were recorded, with the usual ones', () => {
        const { location, ...before } = defaultPulse();
        assert.deepEqual(pulseSettingsSchema.parse(before).location, location);
        assert.equal(messageOf((s) => (s.location.everyMinutes = 0)), 'Pick how often the location updates.');
    });

    it('reads a setting saved before use had levels, with the usual ones, and takes only the offered ones', () => {
        const { levels, ...before } = defaultPulse();
        assert.deepEqual([pulseSettingsSchema.parse(before).levels, levels], [levels, { highMinutes: 120, mediumMinutes: 30 }]);
        assert.equal(messageOf((s) => (s.levels.highMinutes = 30)), 'Pick from when on use is high.');
        assert.equal(messageOf((s) => (s.levels.mediumMinutes = 90)), 'Pick from when on use is medium.');
        assert.ok(Math.max(...LEVEL_MEDIUM_CHOICES) < Math.min(...LEVEL_HIGH_CHOICES));
    });

    it('lets each attention rule be switched off', () => {
        assert.equal(
            messageOf((s) => (s.attention = { notSignedInBy: null, idleMinutes: null, lateItems: null, onTimeBelow: null })),
            undefined,
        );
    });

    it('refuses a value that is not one of the choices and an odd time', () => {
        assert.equal(
            messageOf((s) => (s.record.idleAfterMinutes = 1)),
            'Pick after how many minutes somebody is idle.',
        );
        assert.equal(
            messageOf((s) => (s.attention.notSignedInBy = '25:00')),
            'Pick a time such as 11:00.',
        );
        assert.equal(
            messageOf((s) => (s.keep.detailDays = 9999)),
            'Pick how long the details are kept.',
        );
    });
});
