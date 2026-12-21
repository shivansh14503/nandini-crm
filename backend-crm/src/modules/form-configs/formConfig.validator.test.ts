import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { detachSharedFieldSchema, makeSharedSchema, MODULE_SETTING_AREAS, MODULE_SETTING_SCHEMAS, unshareFieldSchema, updateOptionSchema } from './formConfig.validator.js';
import { EMAIL_HISTORY_FORMS, OWN_SUBMODULE, SUBMODULE_FORMS } from './submodules.setting.js';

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
    it('accepts the submodules the form can list in any order, some off, some left out', () => {
        assert.equal(schema.safeParse([{ id: 'history', shown: true }, { id: 'activities', shown: false }, { id: 'changes', shown: true }]).success, true);
        assert.equal(schema.safeParse([]).success, true);
    });
    it('never lists a module as its own submodule (CRM-299, CRM-303)', () => {
        for (const m of SUBMODULE_FORMS) {
            // There is no Referrals submodule (a referral lists only Customers, Email History and Changes, CRM-659, CRM-666).
            if (m === 'referrals') continue;
            const own = OWN_SUBMODULE[m];
            assert.ok(own, m);
            const parsed = MODULE_SETTING_SCHEMAS[`${m}:submodules`].safeParse([{ id: own, shown: false }]);
            assert.equal(parsed.success, false, m);
            assert.equal(parsed.error?.issues[0]?.message, "A module can't be its own submodule.");
        }
        assert.equal(MODULE_SETTING_SCHEMAS['organizations:submodules'].safeParse([{ id: 'contacts', shown: true }, { id: 'member-organizations', shown: true }]).success, true);
    });
    it('offers Email History only where the record has emails, and Changes everywhere (CRM-299)', () => {
        for (const m of SUBMODULE_FORMS) {
            assert.equal(MODULE_SETTING_SCHEMAS[`${m}:submodules`].safeParse([{ id: 'changes', shown: true }]).success, true, m);
            assert.equal(MODULE_SETTING_SCHEMAS[`${m}:submodules`].safeParse([{ id: 'history', shown: true }]).success, EMAIL_HISTORY_FORMS.includes(m), m);
        }
    });
    it('offers Sub-opportunities only on the Opportunity form (CRM-621)', () => {
        for (const m of SUBMODULE_FORMS) {
            assert.equal(MODULE_SETTING_SCHEMAS[`${m}:submodules`].safeParse([{ id: 'sub-opportunities', shown: true }]).success, m === 'opportunities', m);
        }
    });
    it('offers Customers only on the Organization and Referral forms, and a referral only Customers, Email History and Changes (CRM-659, CRM-666)', () => {
        for (const m of SUBMODULE_FORMS) {
            assert.equal(MODULE_SETTING_SCHEMAS[`${m}:submodules`].safeParse([{ id: 'customers', shown: true }]).success, m === 'organizations' || m === 'referrals', m);
        }
        const referral = MODULE_SETTING_SCHEMAS['referrals:submodules'];
        assert.equal(referral.safeParse([{ id: 'changes', shown: true }, { id: 'history', shown: true }, { id: 'customers', shown: false }]).success, true);
        for (const id of ['activities', 'leads', 'organizations', 'contacts']) assert.equal(referral.safeParse([{ id, shown: true }]).success, false, id);
    });
    it('the sub-opportunity record page has its own list: the opportunity\'s without Sub-opportunities and Changes (CRM-660, CRM-667)', () => {
        const sub = MODULE_SETTING_SCHEMAS['opportunities:subOpportunitySubmodules'];
        assert.ok(sub);
        assert.equal(MODULE_SETTING_AREAS['opportunities:subOpportunitySubmodules'], 'customization');
        assert.equal(
            sub.safeParse(['leads', 'products', 'activities', 'quotations', 'contracts', 'contacts', 'organizations', 'history'].map((id, i) => ({ id, shown: i % 2 === 0 }))).success,
            true,
        );
        for (const id of ['sub-opportunities', 'changes', 'documents', 'customers', 'opportunities']) assert.equal(sub.safeParse([{ id, shown: true }]).success, false, id);
    });
    it('no longer takes Security Groups or Conversion Audit (CRM-299, CRM-303)', () => {
        assert.equal(schema.safeParse([{ id: 'security-groups', shown: false }]).success, false);
        assert.equal(schema.safeParse([{ id: 'conversion-audit', shown: true }]).success, false);
    });
    it('refuses an unknown submodule, a repeat, a missing switch and unknown keys', () => {
        assert.equal(schema.safeParse([{ id: 'quotes', shown: true }]).success, false);
        assert.equal(schema.safeParse([{ id: 'history', shown: true }, { id: 'history', shown: false }]).success, false);
        assert.equal(schema.safeParse([{ id: 'history' }]).success, false);
        assert.equal(schema.safeParse([{ id: 'history', shown: true, label: 'x' }]).success, false);
    });
});

describe('shared fields: make shared and unshare (CRM-535, CRM-536)', () => {
    it('make shared takes the forms picked, or none (all fitting forms)', () => {
        assert.deepEqual(makeSharedSchema.parse({}), {});
        assert.deepEqual(makeSharedSchema.parse({ fieldIds: ['a', 'b'] }).fieldIds, ['a', 'b']);
        assert.equal(makeSharedSchema.safeParse({ fieldIds: [''] }).success, false);
    });
    it('unshare needs the field kept and what the other forms do', () => {
        assert.equal(unshareFieldSchema.safeParse({ keepFieldId: 'f1', others: 'keep' }).success, true);
        assert.equal(unshareFieldSchema.safeParse({ keepFieldId: 'f1', others: 'remove' }).success, true);
        assert.equal(unshareFieldSchema.safeParse({ keepFieldId: 'f1', others: 'delete' }).success, false);
        assert.equal(unshareFieldSchema.safeParse({ others: 'keep' }).success, false);
    });

    it('unshare from some forms names at least one of its fields (CRM-549)', () => {
        assert.equal(detachSharedFieldSchema.safeParse({ fieldIds: ['f1'] }).success, true);
        assert.equal(detachSharedFieldSchema.safeParse({ fieldIds: [] }).success, false);
        assert.equal(detachSharedFieldSchema.safeParse({}).success, false);
    });
});
