import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { NOTIFICATION_GROUPS, NOTIFICATION_TYPES, notificationTypeOf } from './notification.catalog.js';
import { NOTIFICATION_KINDS } from './notification.kinds.js';
import { defaultNotificationCenter, NOTIFICATION_CENTER_SETTING, notificationCenterSchema } from './notificationCenter.setting.js';

describe('notification catalog', () => {
    it('has every kind exactly once, in a known group, with words for the screens', () => {
        assert.deepEqual(NOTIFICATION_TYPES.map((t) => t.kind).sort(), [...NOTIFICATION_KINDS].sort());
        for (const type of NOTIFICATION_TYPES) {
            assert.ok(NOTIFICATION_GROUPS.includes(type.group), type.kind);
            assert.ok(type.label && type.description && type.recipients, type.kind);
            if (type.email === 'own') assert.ok(type.emailNote && type.emailHref, `${type.kind} says where its own email is set up`);
            if (type.email === 'none') assert.ok(type.emailNote, `${type.kind} says why it has no email`);
            assert.equal(notificationTypeOf(type.kind), type);
        }
    });

    it('lists the groups together (the screens show one heading per group)', () => {
        const order = NOTIFICATION_TYPES.map((t) => t.group).filter((g, i, all) => i === 0 || all[i - 1] !== g);
        assert.deepEqual(order, [...new Set(order)]);
    });

    it('lets users change by default only the four types My Profile always offered', () => {
        assert.deepEqual(
            NOTIFICATION_TYPES.filter((t) => t.userChoiceDefault).map((t) => t.kind),
            ['activity_reminder', 'activity_assigned', 'activity_invited', 'contract_renewal'],
        );
    });
});

describe('notifications.center setting', () => {
    it('defaults to the bell as before (no email), push on, no extra recipients', () => {
        const value = defaultNotificationCenter();
        assert.deepEqual(Object.keys(value).sort(), [...NOTIFICATION_KINDS].sort());
        for (const kind of NOTIFICATION_KINDS) {
            assert.deepEqual(value[kind], { email: false, push: true, userChoice: notificationTypeOf(kind).userChoiceDefault, alsoManager: false, alsoRoleIds: [] });
        }
        assert.equal(NOTIFICATION_CENTER_SETTING.area, 'channels');
    });

    it('fills a type missing from a stored value with its default and drops unknown types', () => {
        const parsed = notificationCenterSchema.parse({
            activity_reminder: { email: true, push: false, userChoice: false, alsoManager: true, alsoRoleIds: [3, 3, 7] },
            retired_kind: { email: true },
        });
        assert.deepEqual(parsed.activity_reminder, { email: true, push: false, userChoice: false, alsoManager: true, alsoRoleIds: [3, 7] });
        assert.deepEqual(parsed.contract_renewal, defaultNotificationCenter().contract_renewal);
        assert.equal('retired_kind' in parsed, false);
    });

    it('forces email off for types without the generic email', () => {
        const parsed = notificationCenterSchema.parse({
            security_alert: { email: true, push: true, userChoice: false, alsoManager: false, alsoRoleIds: [] },
            workers_down: { email: true, push: true, userChoice: false, alsoManager: false, alsoRoleIds: [] },
        });
        assert.equal(parsed.security_alert.email, false);
        assert.equal(parsed.workers_down.email, false);
    });

    it('names the type and field of a bad value', () => {
        const result = notificationCenterSchema.safeParse({ booking_created: { email: 'yes', push: true, userChoice: false, alsoManager: false, alsoRoleIds: [] } });
        assert.equal(result.success, false);
        assert.deepEqual(result.error?.issues.map((i) => i.path.join('.')), ['booking_created.email']);
    });
});
