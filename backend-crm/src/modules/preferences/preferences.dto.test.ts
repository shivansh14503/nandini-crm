import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultNotificationCenter } from '../notifications/notificationCenter.setting.js';
import { PREFERENCE_DEFAULTS } from './preferences.constants.js';
import { outOfOfficeOf, preferenceAuditSnapshot, toPreferencesDto, type PreferenceRow } from './preferences.dto.js';

const day = (value: string) => new Date(`${value}T00:00:00.000Z`);
const ctx = { center: defaultNotificationCenter(), today: '2026-11-26', onLeave: false, email: ' palak@nandiniinfosys.com ', summaryEnabled: true, mailEnabled: false };
const row = (overrides: Partial<PreferenceRow> = {}): PreferenceRow => ({
    ...PREFERENCE_DEFAULTS,
    updatedAt: new Date('2026-11-25T10:00:00.000Z'),
    ...overrides,
});

describe('toPreferencesDto', () => {
    it('gives every default when the user has no row (the four types users may change by default)', () => {
        const dto0 = toPreferencesDto(null, { ...ctx, email: null });
        assert.deepEqual(dto0, {
            notifications: ['activity_reminder', 'activity_assigned', 'activity_invited', 'contract_renewal'].map((kind) => ({
                kind,
                group: kind === 'contract_renewal' ? 'Contracts' : 'Activities',
                label: { activity_reminder: 'Activity reminders', activity_assigned: 'Activity assignments', activity_invited: 'Activity invitations', contract_renewal: 'Contract renewals' }[kind],
                description: dto0.notifications.find((n) => n.kind === kind)?.description,
                channels: { email: false, push: true },
                values: { bell: true, email: true, push: true },
            })),
            morningSummaryEmail: true,
            defaultReminder: null,
            outOfOffice: null,
            onLeave: false,
            emailSignature: '',
            email: '',
            mail: { summaryEnabled: true, mailEnabled: false },
            updatedAt: null,
        });
    });

    it('maps the stored switches, default reminder and the server switches', () => {
        const dto = toPreferencesDto(
            row({ notificationsJson: '{"activity_invited":{"bell":false},"contract_renewal":{"push":false}}', emailMorningSummary: false, defaultReminder: 'none' }),
            { ...ctx, onLeave: true },
        );
        assert.deepEqual(
            dto.notifications.map((n) => [n.kind, n.values]),
            [
                ['activity_reminder', { bell: true, email: true, push: true }],
                ['activity_assigned', { bell: true, email: true, push: true }],
                ['activity_invited', { bell: false, email: true, push: true }],
                ['contract_renewal', { bell: true, email: true, push: false }],
            ],
        );
        assert.equal(dto.morningSummaryEmail, false);
        assert.equal(dto.defaultReminder, 'none');
        assert.equal(dto.onLeave, true);
        assert.equal(dto.email, 'palak@nandiniinfosys.com');
        assert.equal(dto.updatedAt, '2026-11-25T10:00:00.000Z');
    });

    it('lists only the types the admin lets users change, with the channels the company sends them on', () => {
        const center = defaultNotificationCenter();
        center.activity_reminder = { ...center.activity_reminder, email: true, push: false };
        center.contract_renewal = { ...center.contract_renewal, userChoice: false };
        center.security_alert = { ...center.security_alert, userChoice: true };
        const dto = toPreferencesDto(null, { ...ctx, center });
        assert.deepEqual(
            dto.notifications.map((n) => [n.kind, n.channels]),
            [
                ['activity_reminder', { email: true, push: false }],
                ['activity_assigned', { email: false, push: true }],
                ['activity_invited', { email: false, push: true }],
                ['security_alert', { email: false, push: true }],
            ],
        );
    });

    it('shows a scheduled range as not active, a current one as active, and an ended one as none', () => {
        const range = { outOfOfficeFrom: day('2026-12-01'), outOfOfficeTo: day('2026-12-05'), outOfOfficeMessage: 'Travelling' };
        assert.deepEqual(toPreferencesDto(row(range), ctx).outOfOffice, { from: '2026-12-01', to: '2026-12-05', message: 'Travelling', active: false });
        assert.equal(toPreferencesDto(row(range), { ...ctx, today: '2026-12-01' }).outOfOffice?.active, true);
        assert.equal(toPreferencesDto(row(range), { ...ctx, today: '2026-12-05' }).outOfOffice?.active, true);
        assert.equal(toPreferencesDto(row(range), { ...ctx, today: '2026-12-06' }).outOfOffice, null);
    });
});

describe('outOfOfficeOf', () => {
    it('is null when unset, half set or ended, and the range with its message otherwise', () => {
        assert.equal(outOfOfficeOf(null, '2026-11-26'), null);
        assert.equal(outOfOfficeOf({ outOfOfficeFrom: day('2026-12-01'), outOfOfficeTo: null, outOfOfficeMessage: null }, '2026-11-26'), null);
        const pref = { outOfOfficeFrom: day('2026-11-20'), outOfOfficeTo: day('2026-11-26'), outOfOfficeMessage: null };
        assert.deepEqual(outOfOfficeOf(pref, '2026-11-26'), { from: '2026-11-20', to: '2026-11-26', message: null });
        assert.equal(outOfOfficeOf(pref, '2026-11-27'), null);
    });
});

describe('preferenceAuditSnapshot', () => {
    it('has the stored values with dates as YYYY-MM-DD and each stored notification choice as its own key', () => {
        const snapshot = preferenceAuditSnapshot(
            row({ notificationsJson: '{"activity_invited":{"bell":false,"push":false}}', outOfOfficeFrom: day('2026-12-01'), outOfOfficeTo: day('2026-12-05'), outOfOfficeMessage: 'Away' }),
        );
        assert.deepEqual(snapshot, {
            'notification.activity_invited.bell': false,
            'notification.activity_invited.push': false,
            emailMorningSummary: true,
            defaultReminder: null,
            outOfOfficeFrom: '2026-12-01',
            outOfOfficeTo: '2026-12-05',
            outOfOfficeMessage: 'Away',
            emailSignature: null,
        });
        assert.equal('updatedAt' in snapshot, false);
        assert.equal(preferenceAuditSnapshot(PREFERENCE_DEFAULTS).outOfOfficeFrom, null);
    });
});
