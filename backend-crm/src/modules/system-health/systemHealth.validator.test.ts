import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { findSetting } from '../settings/settings.registry.js';
import { parseStored, type StoredSetting } from '../settings/settings.service.js';
import { defaultHealthWarningSettings, HEALTH_WARNINGS_SETTING, healthWarningSettingsSchema } from './systemHealth.setting.js';
import { restoreDrillBodySchema } from './systemHealth.validator.js';

const TODAY = '2026-12-04';
const schema = restoreDrillBodySchema(TODAY);
const valid = { performedOn: '2026-12-01', result: 'passed', stepsDone: ['pick_backup', 'verify'] };

const issuesOf = (body: unknown) => {
    const result = schema.safeParse(body);
    return result.success ? [] : result.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
};

describe('restore drill body', () => {
    it('accepts a drill with only the required fields, steps defaulting to none', () => {
        const parsed = schema.parse({ performedOn: TODAY, result: 'failed' });
        assert.deepEqual(JSON.parse(JSON.stringify(parsed)), { performedOn: TODAY, result: 'failed', stepsDone: [] });
    });

    it('accepts every field, normalising the backup time to UTC and blanks to nothing', () => {
        const parsed = schema.parse({ ...valid, backupFinishedAt: '2026-11-30T23:15:00+05:30', restoreMinutes: 42, note: '  Took longer than last time.  ' });
        assert.equal(parsed.backupFinishedAt, '2026-11-30T17:45:00.000Z');
        assert.equal(parsed.restoreMinutes, 42);
        assert.equal(parsed.note, 'Took longer than last time.');
        const blanks = schema.parse({ ...valid, backupFinishedAt: '', restoreMinutes: null, note: '' });
        assert.equal(blanks.backupFinishedAt, undefined);
        assert.equal(blanks.restoreMinutes, undefined);
        assert.equal(blanks.note, undefined);
    });

    it('refuses a date in the future (IST today is the latest) or before 2020', () => {
        assert.match(issuesOf({ ...valid, performedOn: '2026-12-05' }).join(), /performedOn: Date can’t be in the future/);
        assert.match(issuesOf({ ...valid, performedOn: '2019-12-31' }).join(), /performedOn: Date can’t be before 2020/);
        assert.match(issuesOf({ ...valid, performedOn: '2026-02-31' }).join(), /performedOn: Date must be a valid date/);
        assert.match(issuesOf({ ...valid, performedOn: undefined }).join(), /performedOn: Date is required/);
    });

    it('refuses an unknown result, minutes out of range, unknown or repeated steps, unknown keys', () => {
        assert.match(issuesOf({ ...valid, result: 'partial' }).join(), /result: Result must be passed or failed/);
        assert.match(issuesOf({ ...valid, restoreMinutes: -1 }).join(), /restoreMinutes/);
        assert.match(issuesOf({ ...valid, restoreMinutes: 10_081 }).join(), /restoreMinutes: Restore time can be at most/);
        assert.match(issuesOf({ ...valid, restoreMinutes: 2.5 }).join(), /whole number/);
        assert.equal(issuesOf({ ...valid, restoreMinutes: 10_080 }).length, 0);
        assert.match(issuesOf({ ...valid, stepsDone: ['verify', 'reboot'] }).join(), /stepsDone.1: Unknown checklist step/);
        assert.match(issuesOf({ ...valid, stepsDone: ['verify', 'verify'] }).join(), /listed twice/);
        assert.match(issuesOf({ ...valid, backupFinishedAt: '2026-11-30T23:15' }).join(), /backupFinishedAt: Backup must include a timezone/);
        assert.ok(issuesOf({ ...valid, recordedBy: 'someone' }).length > 0, 'strict');
    });

    it('takes a note of any length (long text)', () => {
        assert.equal(issuesOf({ ...valid, note: 'Step. '.repeat(20_000) }).length, 0);
    });
});

describe('system.healthWarnings setting', () => {
    it('is a Monitoring setting with both warnings, an automatic size limit, a 26-hour backup age and email on by default', () => {
        assert.equal(findSetting('system.healthWarnings'), HEALTH_WARNINGS_SETTING);
        assert.equal(HEALTH_WARNINGS_SETTING.area, 'monitoring');
        assert.deepEqual(defaultHealthWarningSettings(), { storage: { enabled: true, limitGb: null }, backups: { enabled: true, maxAgeHours: 26 }, emailAdmins: true });
    });

    it('takes a max backup age of 6 to 168 whole hours', () => {
        const withAge = (maxAgeHours: unknown) => healthWarningSettingsSchema.safeParse({ ...defaultHealthWarningSettings(), backups: { enabled: true, maxAgeHours } });
        assert.equal(withAge(6).success, true);
        assert.equal(withAge(168).success, true);
        assert.equal(withAge(5).success, false);
        assert.equal(withAge(169).success, false);
        assert.equal(withAge(12.5).success, false);
        const message = withAge(200);
        assert.equal(message.success ? '' : message.error.issues[0].message, 'Maximum backup age can be at most 168.');
    });

    it('takes an own size limit of 1 to 1,00,000 whole GB, or null for automatic', () => {
        const withLimit = (limitGb: unknown) => healthWarningSettingsSchema.safeParse({ ...defaultHealthWarningSettings(), storage: { enabled: true, limitGb } });
        const messageOf = (limitGb: unknown) => {
            const result = withLimit(limitGb);
            return result.success ? '' : result.error.issues[0].message;
        };
        assert.equal(withLimit(null).success, true);
        assert.equal(withLimit(1).success, true);
        assert.equal(withLimit(100_000).success, true);
        assert.equal(messageOf(0), 'Size limit must be at least 1 GB.');
        assert.equal(messageOf(100_001), 'Size limit can be at most 1,00,000 GB.');
        assert.equal(messageOf(12.5), 'Size limit must be a whole number of GB.');
        assert.equal(messageOf('40'), 'Size limit must be a number of GB.');
    });

    it('reads a value stored before CRM-259 (no size limit) as automatic, keeping its other fields', () => {
        const old = { storage: { enabled: false }, backups: { enabled: true, maxAgeHours: 48 }, emailAdmins: false };
        const stored = (value: unknown): StoredSetting => ({ valueJson: JSON.stringify(value), version: 3, updatedBy: 'mona', updatedAt: '2026-11-01T10:00:00.000Z' });
        const row = stored(old);
        assert.deepEqual(parseStored(HEALTH_WARNINGS_SETTING, row), { storage: { enabled: false, limitGb: null }, backups: { enabled: true, maxAgeHours: 48 }, emailAdmins: false });
        const saved = stored({ ...old, storage: { enabled: true, limitGb: 40 } });
        assert.equal(parseStored(HEALTH_WARNINGS_SETTING, saved)?.storage.limitGb, 40);
    });
});
