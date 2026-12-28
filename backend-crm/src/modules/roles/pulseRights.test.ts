import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { describePulseRights, FULL_PULSE, NO_PULSE, pulseRightsOf, TEAM_PULSE } from './pulseRights.js';

describe('the Pulse rights of a role', () => {
    it('reads what is stored', () => {
        assert.deepEqual(pulseRightsOf({ pulseView: 'all', pulseExport: true, pulseLocation: true }), FULL_PULSE);
        assert.deepEqual(pulseRightsOf({ pulseView: 'team', pulseExport: false, pulseLocation: false }), TEAM_PULSE);
    });

    it('sees nobody for a value it doesn’t know, and exports and locates nobody when it sees nobody', () => {
        assert.deepEqual(pulseRightsOf({ pulseView: 'everybody', pulseExport: true, pulseLocation: true }), NO_PULSE);
        assert.deepEqual(pulseRightsOf({ pulseView: 'none', pulseExport: true, pulseLocation: true }), NO_PULSE);
    });

    it('reads as one line in the audit log', () => {
        assert.equal(describePulseRights(FULL_PULSE), 'Everyone, can export, sees locations');
        assert.equal(describePulseRights(TEAM_PULSE), 'People who report to them');
    });
});
