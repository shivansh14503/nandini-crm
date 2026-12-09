import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { NotificationChoices } from '../preferences/preferences.constants.js';
import { bellRows } from './notification.preferences.js';
import { DEDUPE_KEY_READ_CHUNK, type NotificationDb, type NotificationInput } from './notification.producer.js';
import { defaultNotificationCenter, type NotificationCenterSettings } from './notificationCenter.setting.js';

const row = (username: string, kind: NotificationInput['kind'], key = `${kind}:${username}`, extra: Partial<NotificationInput> = {}): NotificationInput => ({
    username,
    kind,
    title: 'A notification',
    dedupeKey: key,
    ...extra,
});

interface FakeUser {
    username: string;
    fullName?: string;
    role?: string;
    isActive?: boolean;
    isGroupUser?: boolean;
    manager?: string;
}

/** UserPreference choices by username (stored case as given), users and roles; records each preference query's usernames. */
function fakeDb(preferences: Record<string, NotificationChoices> = {}, users: FakeUser[] = [], roles: { id: number; name: string }[] = []) {
    const queries: string[][] = [];
    const byName = new Map(users.map((u) => [u.username.toLowerCase(), u]));
    const db = {
        userPreference: {
            async findMany({ where }: { where: { user: { username: { in: string[] } } } }) {
                queries.push(where.user.username.in);
                const wanted = new Set(where.user.username.in);
                return Object.entries(preferences)
                    .filter(([username]) => wanted.has(username.toLowerCase()))
                    .map(([username, choices]) => ({ user: { username }, notificationsJson: JSON.stringify(choices) }));
            },
        },
        user: {
            async findMany({ where }: { where: { username?: { in: string[] }; isActive?: boolean } }) {
                if (where.username) {
                    return where.username.in
                        .map((name) => byName.get(name))
                        .filter((u): u is FakeUser => Boolean(u))
                        .map((u) => {
                            const manager = u.manager ? byName.get(u.manager.toLowerCase()) : undefined;
                            return {
                                username: u.username,
                                fullName: u.fullName ?? '',
                                reportsTo: manager ? { username: manager.username, isActive: manager.isActive ?? true, isGroupUser: manager.isGroupUser ?? false } : null,
                            };
                        });
                }
                return users.filter((u) => (u.isActive ?? true) && !u.isGroupUser).map((u) => ({ username: u.username, role: u.role ?? 'Sales Executive' }));
            },
        },
        role: {
            async findMany({ where }: { where: { id: { in: number[] } } }) {
                return roles.filter((r) => where.id.in.includes(r.id));
            },
        },
        notification: {},
    };
    return { db: db as unknown as NotificationDb, queries };
}

const center = (change: (c: NotificationCenterSettings) => void = () => undefined) => {
    const c = defaultNotificationCenter();
    change(c);
    return c;
};

describe('bellRows: the user’s own choices', () => {
    it('drops the rows of a type the recipient turned off (usernames compare case-insensitively)', async () => {
        const rows = [
            row('Palak', 'activity_reminder'),
            row('palak', 'activity_assigned'),
            row('ravi', 'activity_reminder'),
            row('asha', 'contract_renewal'),
            row('asha', 'activity_invited'),
        ];
        const { db, queries } = fakeDb({ PALAK: { activity_reminder: { bell: false } }, asha: { contract_renewal: { bell: false }, activity_invited: { bell: false, push: true } } });
        const kept = await bellRows(db, rows, center());
        assert.deepEqual(
            kept.map((item) => `${item.username}/${item.kind}`),
            ['palak/activity_assigned', 'ravi/activity_reminder'],
        );
        assert.equal(queries.length, 1, 'one batched query, not one per recipient');
        assert.deepEqual(queries[0].sort(), ['asha', 'palak', 'ravi']);
    });

    it('keeps everything for users without choices, and an email / push switch alone never drops the bell', async () => {
        const rows = [row('palak', 'activity_reminder'), row('ravi', 'contract_renewal')];
        const { db } = fakeDb({ ravi: { contract_renewal: { email: false, push: false } } });
        assert.deepEqual(await bellRows(db, rows, center()), rows);
    });

    it('ignores choices of a type the admin doesn’t let users change, and reads nothing for such rows', async () => {
        const { db, queries } = fakeDb({ palak: { calendar_sync_issue: { bell: false }, activity_reminder: { bell: false } } });
        const rows = [row('palak', 'calendar_sync_issue')];
        assert.deepEqual(await bellRows(db, rows, center()), rows);
        assert.deepEqual(queries, []);

        const locked = center((c) => (c.activity_reminder.userChoice = false));
        assert.deepEqual(await bellRows(db, [row('palak', 'activity_reminder')], locked), [row('palak', 'activity_reminder')]);
        const opened = center((c) => (c.calendar_sync_issue.userChoice = true));
        assert.deepEqual(await bellRows(db, rows, opened), []);
    });

    it(`reads at most ${DEDUPE_KEY_READ_CHUNK} usernames per query`, async () => {
        const rows = Array.from({ length: DEDUPE_KEY_READ_CHUNK * 2 + 1 }, (_, n) => row(`user${n}`, 'activity_reminder'));
        const { db, queries } = fakeDb({ user7: { activity_reminder: { bell: false } } });
        const kept = await bellRows(db, rows, center());
        assert.deepEqual(
            queries.map((part) => part.length),
            [DEDUPE_KEY_READ_CHUNK, DEDUPE_KEY_READ_CHUNK, 1],
        );
        assert.equal(kept.length, rows.length - 1);
        assert.equal(
            kept.some((item) => item.username === 'user7'),
            false,
        );
    });

    it('returns no rows for no rows, without a query', async () => {
        const { db, queries } = fakeDb();
        assert.deepEqual(await bellRows(db, [], center()), []);
        assert.deepEqual(queries, []);
    });
});

describe('bellRows: Also notify', () => {
    const people: FakeUser[] = [
        { username: 'palak', fullName: 'Palak Shah', manager: 'meera' },
        { username: 'ravi', fullName: 'Ravi Rao', manager: 'meera' },
        { username: 'meera', fullName: 'Meera Iyer', role: 'Sales Manager' },
        { username: 'om', fullName: 'Om Das', role: 'Accounts Manager' },
        { username: 'gone', role: 'Accounts Manager', isActive: false },
    ];

    it('adds one copy per event for the recipients’ manager, with whom it was for', async () => {
        const { db } = fakeDb({}, people);
        const event = { entityModule: 'activities', entityId: 'a1', body: 'Today, 3 pm' };
        const rows = [row('palak', 'activity_invited', 'inv:a1:palak', event), row('ravi', 'activity_invited', 'inv:a1:ravi', event)];
        const out = await bellRows(db, rows, center((c) => (c.activity_invited.alsoManager = true)));
        assert.equal(out.length, 3);
        const copy = out[2];
        assert.equal(copy.username, 'meera');
        assert.equal(copy.body, 'For Palak Shah, Ravi Rao · Today, 3 pm');
        assert.match(copy.dedupeKey, /^cc:[0-9a-f]{32}:meera$/);
        const again = await bellRows(db, [...rows].reverse(), center((c) => (c.activity_invited.alsoManager = true)));
        assert.equal(again[2].dedupeKey, copy.dedupeKey, 'the same event gives the same key whatever the order');
    });

    it('adds the active members of the chosen roles, never someone the event already reaches', async () => {
        const roles = [
            { id: 4, name: 'Accounts Manager' },
            { id: 5, name: 'Sales Manager' },
        ];
        const { db } = fakeDb({}, people, roles);
        const settings = center((c) => (c.contract_renewal.alsoRoleIds = [4, 5]));
        const out = await bellRows(db, [row('meera', 'contract_renewal', 'renewal:c1:meera', { entityModule: 'contracts', entityId: 'c1' })], settings);
        assert.deepEqual(
            out.map((r) => r.username),
            ['meera', 'om'],
        );
        assert.equal(out[1].body, 'For Meera Iyer');
    });

    it('drops a copy whose person turned the type off', async () => {
        const { db } = fakeDb({ meera: { activity_assigned: { bell: false } } }, people);
        const out = await bellRows(db, [row('palak', 'activity_assigned')], center((c) => (c.activity_assigned.alsoManager = true)));
        assert.deepEqual(
            out.map((r) => r.username),
            ['palak'],
        );
    });
});
