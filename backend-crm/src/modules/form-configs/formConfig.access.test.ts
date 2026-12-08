import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { changesOnlyRuleMeta } from './formConfig.access.js';
import { MODULE_SETTING_AREAS, MODULE_SETTING_SCHEMAS, moduleSettingArea } from './formConfig.validator.js';

/** What an Automation-only admin (Rating & Response Rules pages) may change through Form Customization (SEC-10). */

const option = {
    label: 'Interested',
    isDefault: false,
    metaJson: JSON.stringify({ ratingRule: { rule: 'followUpGap', hot: 5, warm: 'noLimit' }, color: '#22c55e', description: 'Wants a demo' }),
};

describe('changesOnlyRuleMeta', () => {
    it('allows what the rules panels send: the whole meta with one rule key changed', () => {
        const meta = { color: '#22c55e', description: 'Wants a demo', ratingRule: { rule: 'unansweredCalls', hot: 2, warm: 4 } };
        assert.equal(changesOnlyRuleMeta({ meta }, option), true);
        assert.equal(changesOnlyRuleMeta({ meta: { ...meta, closesLead: true, noFollowUp: true, opportunityStages: ['Proposal'] } }, option), true);
    });

    it('allows removing a rule key (a response ticked at every stage stores no list)', () => {
        const before = { ...option, metaJson: JSON.stringify({ color: 'red', opportunityStages: ['Proposal'] }) };
        assert.equal(changesOnlyRuleMeta({ meta: { color: 'red' } }, before), true);
    });

    it('compares other meta keys by value, whatever their key order', () => {
        const before = { ...option, metaJson: JSON.stringify({ extra: { a: 1, b: 2 } }) };
        assert.equal(changesOnlyRuleMeta({ meta: { extra: { b: 2, a: 1 }, closesLead: false } }, before), true);
    });

    it('refuses any other change: another meta key, clearing the meta, a rename or the default flag', () => {
        const meta = JSON.parse(option.metaJson) as Record<string, unknown>;
        assert.equal(changesOnlyRuleMeta({ meta: { ...meta, color: '#ef4444' } }, option), false);
        assert.equal(changesOnlyRuleMeta({ meta: { ...meta, calendarSync: true } }, option), false);
        assert.equal(changesOnlyRuleMeta({ meta: null }, option), false);
        assert.equal(changesOnlyRuleMeta({ label: 'Keen', meta }, option), false);
        assert.equal(changesOnlyRuleMeta({ isDefault: true }, option), false);
    });

    it('lets an unchanged name or default flag through, and an option without meta take rule keys', () => {
        assert.equal(changesOnlyRuleMeta({ label: 'Interested', isDefault: false }, option), true);
        assert.equal(changesOnlyRuleMeta({ meta: { closesLead: true } }, { label: 'Lost', isDefault: false, metaJson: null }), true);
    });
});

describe('module setting areas', () => {
    it('names an admin area for every module setting', () => {
        assert.deepEqual(Object.keys(MODULE_SETTING_AREAS).sort(), Object.keys(MODULE_SETTING_SCHEMAS).sort());
    });

    it('gives the new-lead Rating limits to Automation, Convert Lead to Customization, the activity switches to Channels', () => {
        assert.equal(moduleSettingArea('leads', 'ratingNewLead'), 'automation');
        assert.equal(moduleSettingArea('opportunities', 'convertSections'), 'customization');
        assert.equal(moduleSettingArea('activities', 'calendarSync'), 'channels');
        assert.equal(moduleSettingArea('activities', 'bookingLinks'), 'channels');
        assert.equal(moduleSettingArea('activities', 'emailLogging'), 'channels');
        assert.equal(moduleSettingArea('leads', 'nowhere'), 'customization');
    });
});
