import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { MODULE_SETTING_SCHEMAS, updateOptionSchema } from './formConfig.validator.js';
import { SUBMODULE_FORMS } from './submodules.setting.js';

describe('option meta: calendarSync (Admin › Integrations › Calendar & email)', () => {
    it('accepts on / off and leaves other meta keys alone', () => {
        assert.equal(updateOptionSchema.safeParse({ meta: { calendarSync: false, icon: 'call' } }).success, true);
        assert.equal(updateOptionSchema.safeParse({ meta: { calendarSync: true } }).success, true);
    });
    it('refuses a non-boolean', () => {
        const parsed = updateOptionSchema.safeParse({ meta: { calendarSync: 'no' } });
        assert.equal(parsed.success, false);
        assert.equal(parsed.error?.issues[0]?.message, '"Send to calendars" must be on or off.');
    });
});

describe('option meta: videoMeeting (Video meeting on a Followup Type)', () => {
    it('accepts on / off', () => {
        assert.equal(updateOptionSchema.safeParse({ meta: { videoMeeting: true, icon: 'meeting' } }).success, true);
        assert.equal(updateOptionSchema.safeParse({ meta: { videoMeeting: false } }).success, true);
    });
    it('refuses a non-boolean', () => {
        const parsed = updateOptionSchema.safeParse({ meta: { videoMeeting: 'yes' } });
        assert.equal(parsed.success, false);
        assert.equal(parsed.error?.issues[0]?.message, '"Video meeting" must be on or off.');
    });
});

describe('option meta: description (quotation Terms / Payment Terms templates, CRM-99)', () => {
    it('accepts any text, with no length limit, and an empty one', () => {
        assert.equal(updateOptionSchema.safeParse({ meta: { description: '1. Prices exclude GST.\n2. '.padEnd(20_000, 'x') } }).success, true);
        assert.equal(updateOptionSchema.safeParse({ meta: { description: '' } }).success, true);
    });
    it('rejects a description that is not text', () => {
        const parsed = updateOptionSchema.safeParse({ meta: { description: 42 } });
        assert.equal(parsed.success, false);
        assert.deepEqual(parsed.error?.issues[0]?.path, ['meta', 'description']);
    });
});

describe('module setting activities:calendarSync', () => {
    const schema = MODULE_SETTING_SCHEMAS['activities:calendarSync'];

    it('is registered and fills the defaults', () => {
        assert.ok(schema);
        assert.deepEqual(schema.parse({}), {
            companyDomains: ['nandiniinfosys.com'],
            followUpReminder: '15 minutes before',
            backfillDays: 60,
            eventVisibility: 'private',
            followUpActivities: true,
            allowMeetingImport: false,
            importFollowupType: 'Meeting',
        });
    });
    it('normalizes domains and refuses bad values and unknown keys', () => {
        assert.deepEqual((schema.parse({ companyDomains: [' @NandiniInfosys.com', 'nandiniinfosys.com', 'nipl.in'] }) as { companyDomains: string[] }).companyDomains, [
            'nandiniinfosys.com',
            'nipl.in',
        ]);
        assert.equal(schema.safeParse({ companyDomains: [] }).success, false);
        assert.equal(schema.safeParse({ companyDomains: ['not a domain'] }).success, false);
        assert.equal(schema.safeParse({ backfillDays: 45 }).success, false);
        assert.equal(schema.safeParse({ followUpReminder: '3 minutes before' }).success, false);
        assert.equal(schema.safeParse({ eventVisibility: 'public' }).success, false);
        assert.equal(schema.safeParse({ somethingElse: true }).success, false);
    });
});

describe('module setting <form>:submodules (Form Builder › Submodules)', () => {
    const schema = MODULE_SETTING_SCHEMAS['contacts:submodules'];

    it('is registered for every form with a detail view sidebar, and only those', () => {
        for (const m of SUBMODULE_FORMS) assert.ok(MODULE_SETTING_SCHEMAS[`${m}:submodules`], m);
        assert.equal(MODULE_SETTING_SCHEMAS['activities:submodules'], undefined);
    });
    it('accepts any submodule of the CRM in any order, some off, some left out', () => {
        assert.equal(schema.safeParse([{ id: 'history', shown: true }, { id: 'activities', shown: false }, { id: 'conversion-audit', shown: true }]).success, true);
        assert.equal(schema.safeParse([]).success, true);
    });
    it('refuses an unknown submodule, a repeat, a missing switch and unknown keys', () => {
        assert.equal(schema.safeParse([{ id: 'quotes', shown: true }]).success, false);
        assert.equal(schema.safeParse([{ id: 'history', shown: true }, { id: 'history', shown: false }]).success, false);
        assert.equal(schema.safeParse([{ id: 'history' }]).success, false);
        assert.equal(schema.safeParse([{ id: 'history', shown: true, label: 'x' }]).success, false);
    });
});
