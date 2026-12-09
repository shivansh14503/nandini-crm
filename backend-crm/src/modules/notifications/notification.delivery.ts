import { createHash } from 'node:crypto';
import type { NotificationChoices, NotificationChannel } from '../preferences/preferences.constants.js';
import { notificationTypeOf } from './notification.catalog.js';
import type { NotificationKind } from './notification.kinds.js';
import type { NotificationInput } from './notification.producer.js';
import type { NotificationTypeSetting } from './notificationCenter.setting.js';

/**
 * Who gets a notification on which channel (admin plan COM-02, Jira CRM-338). Pure; unit tested in
 * notification.delivery.test.ts. The producer (notification.producer.ts) and the channel sender
 * (notification.channels.ts) do the reading and writing.
 */

export type ChannelPlan = Record<NotificationChannel, boolean>;

/**
 * The channels of one type for one user: the company's setting, then the user's own choices when the company lets
 * users change the type. The bell is the record of a notification: with the bell off nothing else goes out. Email only
 * for types with the generic email (`switch`); a type with its own email sends it on its own.
 */
export function channelsFor(kind: NotificationKind, type: NotificationTypeSetting, choices: NotificationChoices | null | undefined): ChannelPlan {
    const mine = type.userChoice ? choices?.[kind] : undefined;
    const bell = mine?.bell ?? true;
    return {
        bell,
        email: bell && notificationTypeOf(kind).email === 'switch' && type.email && (mine?.email ?? true),
        push: bell && type.push && (mine?.push ?? true),
    };
}

/** Lower-cased username (SQL Server compares usernames without case). */
export const userKey = (username: string): string => username.trim().toLowerCase();

/** What "Also notify" needs to know about people (read by the producer in one go). */
export interface CcDirectory {
    /** The active manager of a recipient (their username), or null. */
    managerOf(username: string): string | null;
    /** Active, non-group users holding one of these roles. */
    roleMembers(roleIds: readonly number[]): readonly string[];
    /** Display name of a recipient. */
    nameOf(username: string): string;
}

/** Names shown on a copy ("For Asha Kulkarni, Rahul Mehta and 2 more"). */
const NAMES_SHOWN = 2;

export function forNames(names: readonly string[]): string {
    const shown = names.slice(0, NAMES_SHOWN).join(', ');
    const rest = names.length - NAMES_SHOWN;
    return rest > 0 ? `For ${shown} and ${rest} more` : `For ${shown}`;
}

/** Dedupe key of a copy: stable for the same event and person, within the 200-character column. */
export function ccDedupeKey(eventKey: string, username: string): string {
    const hash = createHash('sha256').update(eventKey).digest('hex').slice(0, 32);
    return `cc:${hash}:${userKey(username)}`;
}

/** One event = the rows a producer wrote for the same thing (same kind, record and title), one per recipient. */
const eventOf = (row: NotificationInput) => [row.kind, row.entityModule ?? '', row.entityId ?? '', row.title].join('\u0000');

/**
 * `rows` plus the copies "Also notify" adds: per event, the managers of its recipients and the members of the chosen
 * roles, each once, never someone the event already reaches. A copy is the event's row with "For <recipients>" in
 * front of its text and its own dedupe key (from the event's smallest key, so a retry makes the same key).
 */
export function withAlsoNotify(
    rows: readonly NotificationInput[],
    typeOf: (kind: NotificationKind) => NotificationTypeSetting,
    directory: CcDirectory,
): NotificationInput[] {
    const events = new Map<string, NotificationInput[]>();
    for (const row of rows) {
        const type = typeOf(row.kind);
        if (!type.alsoManager && type.alsoRoleIds.length === 0) continue;
        const key = eventOf(row);
        const list = events.get(key);
        if (list) list.push(row);
        else events.set(key, [row]);
    }
    if (events.size === 0) return [...rows];

    const copies: NotificationInput[] = [];
    for (const eventRows of events.values()) {
        const base = [...eventRows].sort((a, b) => (a.dedupeKey < b.dedupeKey ? -1 : a.dedupeKey > b.dedupeKey ? 1 : 0))[0];
        const type = typeOf(base.kind);
        const reached = new Set(eventRows.map((row) => userKey(row.username)));
        const extra = new Map<string, string>();
        const add = (username: string | null) => {
            if (!username) return;
            const key = userKey(username);
            if (!reached.has(key) && !extra.has(key)) extra.set(key, username);
        };
        if (type.alsoManager) for (const row of eventRows) add(directory.managerOf(row.username));
        if (type.alsoRoleIds.length > 0) for (const username of directory.roleMembers(type.alsoRoleIds)) add(username);
        if (extra.size === 0) continue;

        const prefix = forNames(eventRows.map((row) => directory.nameOf(row.username)));
        for (const username of extra.values()) {
            copies.push({ ...base, username, body: base.body ? `${prefix} · ${base.body}` : prefix, dedupeKey: ccDedupeKey(base.dedupeKey, username) });
        }
    }
    return [...rows, ...copies];
}

/** EmailLog dedupe key of a notification's email (the column holds 200 characters). */
export function notificationEmailKey(dedupeKey: string): string {
    const key = `notify:${dedupeKey}`;
    return key.length <= 200 ? key : `notify:#${createHash('sha256').update(dedupeKey).digest('hex')}`;
}
