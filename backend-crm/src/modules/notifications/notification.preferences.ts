import { normalizeRole } from '../roles/roleDefaults.js';
import { parseNotificationChoices, type NotificationChoices } from '../preferences/preferences.constants.js';
import { channelsFor, userKey, withAlsoNotify, type CcDirectory } from './notification.delivery.js';
import { chunk, DEDUPE_KEY_READ_CHUNK, type NotificationDb, type NotificationInput } from './notification.producer.js';
import type { NotificationCenterSettings } from './notificationCenter.setting.js';

/**
 * The bell rows to write for a batch (admin plan COM-02, Jira CRM-338), applied by the producer to every batch:
 *   1. "Also notify" (Admin › Notifications) adds a copy for the recipients' managers and the chosen roles;
 *   2. a recipient who turned the type off (My Profile › Notifications, for types the admin lets users change) gets no
 *      row at all, and so no email or push either.
 * Reads cost nothing when no type of the batch uses them. Inside a transaction `db` is that transaction.
 */

const NAME_SELECT = { username: true, fullName: true, reportsTo: { select: { username: true, isActive: true, isGroupUser: true } } } as const;

/** Managers and display names of the recipients, and the members of the roles "Also notify" names. */
async function ccDirectory(db: NotificationDb, rows: readonly NotificationInput[], center: NotificationCenterSettings): Promise<CcDirectory> {
    const usernames = [...new Set(rows.map((row) => userKey(row.username)))];
    const people = new Map<string, { name: string; manager: string | null }>();
    for (const part of chunk(usernames, DEDUPE_KEY_READ_CHUNK)) {
        const found = await db.user.findMany({ where: { username: { in: part } }, select: NAME_SELECT });
        for (const user of found) {
            const manager = user.reportsTo && user.reportsTo.isActive && !user.reportsTo.isGroupUser ? user.reportsTo.username : null;
            people.set(userKey(user.username), { name: user.fullName.trim() || user.username, manager });
        }
    }

    const roleIds = [...new Set(rows.flatMap((row) => center[row.kind].alsoRoleIds))];
    const membersByRole = new Map<number, string[]>();
    if (roleIds.length > 0) {
        const roles = await db.role.findMany({ where: { id: { in: roleIds } }, select: { id: true, name: true } });
        const roleOfName = new Map(roles.map((role) => [normalizeRole(role.name), role.id]));
        const users = await db.user.findMany({ where: { isActive: true, isGroupUser: false }, select: { username: true, role: true } });
        for (const user of users) {
            const id = roleOfName.get(normalizeRole(user.role));
            if (id === undefined) continue;
            const list = membersByRole.get(id);
            if (list) list.push(user.username);
            else membersByRole.set(id, [user.username]);
        }
    }

    return {
        managerOf: (username) => people.get(userKey(username))?.manager ?? null,
        roleMembers: (ids) => ids.flatMap((id) => membersByRole.get(id) ?? []),
        nameOf: (username) => people.get(userKey(username))?.name ?? username,
    };
}

/** The stored choices of these users (lower-cased usernames), in batched reads. */
export async function choicesOf(db: NotificationDb, usernames: readonly string[]): Promise<Map<string, NotificationChoices>> {
    const choices = new Map<string, NotificationChoices>();
    for (const part of chunk([...new Set(usernames.map(userKey))], DEDUPE_KEY_READ_CHUNK)) {
        const prefs = await db.userPreference.findMany({
            where: { user: { username: { in: part } }, notificationsJson: { not: null } },
            select: { user: { select: { username: true } }, notificationsJson: true },
        });
        for (const pref of prefs) choices.set(userKey(pref.user.username), parseNotificationChoices(pref.notificationsJson));
    }
    return choices;
}

/** `rows` with the "Also notify" copies, without those whose recipient turned the type off. */
export async function bellRows(db: NotificationDb, rows: readonly NotificationInput[], center: NotificationCenterSettings): Promise<NotificationInput[]> {
    const needsCc = rows.some((row) => center[row.kind].alsoManager || center[row.kind].alsoRoleIds.length > 0);
    const all = needsCc ? withAlsoNotify(rows, (kind) => center[kind], await ccDirectory(db, rows, center)) : [...rows];

    const changeable = all.filter((row) => center[row.kind].userChoice);
    if (changeable.length === 0) return all;
    const choices = await choicesOf(db, changeable.map((row) => row.username));
    if (choices.size === 0) return all;
    return all.filter((row) => channelsFor(row.kind, center[row.kind], choices.get(userKey(row.username))).bell);
}
