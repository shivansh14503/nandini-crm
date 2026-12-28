import { areasNotHeld, GUARDED_RIGHT_LABELS, type AdminAreaGrant, type GuardedRight } from '../roles/adminAreas.js';

/**
 * Security alert rules (admin plan SEC-12, Jira CRM-223): rule keys, dedupe keys, severities and the wording of an alert.
 * Pure, unit tested in rules.test.ts. The thresholds live in the `security.alertRules` setting (alertRules.setting.ts);
 * frontend `types/securityAlert.types.ts` has the same rule keys, statuses and labels.
 */

export const SECURITY_ALERT_RULES = ['failed_sign_ins', 'mass_deletes', 'large_export', 'many_records', 'new_device', 'admin_granted', 'virus_found'] as const;
export type SecurityAlertRule = (typeof SECURITY_ALERT_RULES)[number];

export const SECURITY_ALERT_RULE_LABELS: Record<SecurityAlertRule, string> = {
    failed_sign_ins: 'Failed sign-ins',
    mass_deletes: 'Many deletes',
    large_export: 'Large export',
    many_records: 'Many records opened',
    new_device: 'Sign-in from a new device',
    admin_granted: 'Admin access granted',
    virus_found: 'Virus found',
};

/** open → acknowledged (someone is looking at it) → resolved (closed, with an optional note). open → resolved too. */
export const SECURITY_ALERT_STATUSES = ['open', 'acknowledged', 'resolved'] as const;
export type SecurityAlertStatus = (typeof SECURITY_ALERT_STATUSES)[number];

export type SecurityAlertSeverity = 'WARNING' | 'CRITICAL';

/** Admin access granted and a virus found are CRITICAL (they can't be undone by waiting); the counted rules are WARNING. */
export const alertSeverity = (rule: SecurityAlertRule): SecurityAlertSeverity => (rule === 'admin_granted' || rule === 'virus_found' ? 'CRITICAL' : 'WARNING');

/** Rules that alert once per event (its own id), with no cooldown: every grant, every virus found, every new device. */
export const isPerEventRule = (rule: SecurityAlertRule): boolean => rule === 'admin_granted' || rule === 'virus_found' || rule === 'new_device';

/**
 * Rules about what one person did, the alert's subject: alerts of them aren't for somebody the person is above (CRM-724,
 * roles/hierarchy.ts). An alert of the other rules is about the CRM's data and accounts, and for every Monitoring admin.
 */
export const PERSONAL_RULES: readonly SecurityAlertRule[] = ['many_records', 'new_device'];

/** Most sample audit entry ids (and granted users) an alert keeps in its details. */
export const ALERT_SAMPLE_MAX = 20;

/** Column widths of SecurityAlert. */
export const SUBJECT_KEY_MAX = 200;
export const TITLE_MAX = 300;
const DEDUPE_KEY_MAX = 300;

/**
 * The race guard of a counted rule's alert: `<rule>:<subject>:<floor(now / cooldown)>`. The cooldown itself is not this
 * key: the buckets are aligned to the clock, so the same burst seen just before and just after a bucket edge would get
 * two keys. `securityAlertService.raise` first skips a subject that already has an alert of the rule younger than
 * `alertQuietMinutes` (a sliding cooldown); this unique key only absorbs two raises at the same moment (the sweep and the
 * sign-in counter, or several processes sweeping without Redis). Subjects compare lower-cased (SQL Server's collation
 * does too).
 */
export function alertDedupeKey(rule: SecurityAlertRule, subjectKey: string, now: Date, cooldownMinutes: number): string {
    const cooldownMs = Math.max(1, cooldownMinutes) * 60_000;
    return `${rule}:${subjectKey.trim().toLowerCase().slice(0, SUBJECT_KEY_MAX)}:${Math.floor(now.getTime() / cooldownMs)}`.slice(0, DEDUPE_KEY_MAX);
}

/**
 * How long after an alert the same rule and subject stay quiet: the cooldown, but never less than the rule's counting
 * window, so the events one alert counted (still inside the sliding window for `windowMinutes`) can't alert again.
 * `windowMinutes` 0 for a rule without a window (a large export).
 */
export const alertQuietMinutes = (cooldownMinutes: number, windowMinutes: number): number => Math.max(cooldownMinutes, windowMinutes, 1);

/** A per-event rule (admin access granted, virus found) alerts once per event: its own event id instead of a bucket. */
export const eventDedupeKey = (rule: SecurityAlertRule, eventId: string): string => `${rule}:${eventId}`.slice(0, DEDUPE_KEY_MAX);

/** Subject of a large export: who exported which module (`ravi:leads`, `ravi:audit-log`). */
export const exportSubjectKey = (username: string, module: string): string => `${username.trim().toLowerCase()}:${module}`.slice(0, SUBJECT_KEY_MAX);

/** `4,812` (Indian grouping past a lakh: `1,00,000`). */
export const countText = (n: number): string => Math.round(n).toLocaleString('en-IN');

/** `10 minutes`, `1 minute`, `2 hours`, `1 hour`. */
export function windowText(minutes: number): string {
    if (minutes >= 60 && minutes % 60 === 0) {
        const hours = minutes / 60;
        return `${hours} hour${hours === 1 ? '' : 's'}`;
    }
    return `${minutes} minute${minutes === 1 ? '' : 's'}`;
}

const clipTitle = (title: string): string => (title.length > TITLE_MAX ? `${title.slice(0, TITLE_MAX - 1)}…` : title);

/** "6 failed sign-ins from 203.0.113.5 in 10 minutes". */
export const failedSignInsTitle = (count: number, ip: string, windowMinutes: number): string =>
    clipTitle(`${countText(count)} failed sign-in${count === 1 ? '' : 's'} from ${ip} in ${windowText(windowMinutes)}`);

/** "72 records deleted by asha in 10 minutes". */
export const massDeletesTitle = (count: number, username: string, windowMinutes: number): string =>
    clipTitle(`${countText(count)} record${count === 1 ? '' : 's'} deleted by ${username} in ${windowText(windowMinutes)}`);

/** "Leads export of 4,812 rows by ravi" / "Audit Log export of 1,20,000 rows by ravi". */
export const largeExportTitle = (moduleLabel: string, rows: number, username: string): string =>
    clipTitle(`${moduleLabel} export of ${countText(rows)} row${rows === 1 ? '' : 's'} by ${username}`);

/** "240 records opened by asha in a day, usually 48" (`usual` null: nothing is known of the days before). */
export const manyRecordsTitle = (count: number, username: string, usual: number | null): string =>
    clipTitle(`${countText(count)} records opened by ${username} in a day${usual === null ? '' : `, usually ${countText(usual)}`}`);

/** "Sign-in by asha from a new device: Chrome on Windows, 203.0.113.5". */
export const newDeviceTitle = (username: string, device: string, ip: string | null): string => clipTitle(`Sign-in by ${username} from a new device: ${device}${ip ? `, ${ip}` : ''}`);

/** "Virus found in an upload by ravi: Win.Test.EICAR_HDB-1" / "Virus found in a stored file: …" (the rescan). */
export const virusFoundTitle = (signature: string, username: string | null): string =>
    clipTitle(username ? `Virus found in an upload by ${username}: ${signature}` : `Virus found in a stored file: ${signature}`);

/**
 * What `after` holds that `before` didn't: `'full'` when it became a full admin, else the areas gained (empty = nothing
 * gained: unchanged, or areas taken away). A full admin before gains nothing.
 */
export function gainedAdminAreas(before: AdminAreaGrant, after: AdminAreaGrant): GuardedRight[] | 'full' {
    return areasNotHeld(before, after);
}

export const gainsAny = (gained: GuardedRight[] | 'full'): boolean => gained === 'full' || gained.length > 0;

/** `['Full admin']` or `['Users and security', 'Data']`. */
export const gainedAreaLabels = (gained: GuardedRight[] | 'full'): string[] => (gained === 'full' ? ['Full admin'] : gained.map((right) => GUARDED_RIGHT_LABELS[right]));

/** One person who gained admin areas (details of an admin_granted alert; frontend SecurityAlertGrantedUser). */
export interface GrantedUser {
    username: string;
    name: string;
    /** Role name after the change. */
    role: string;
    /** Areas gained, as labels, or `Full admin`. */
    areas: string[];
}

/**
 * "Admin access granted: Ravi Kumar is now Sales Admin (Users and security, Data)" for one person;
 * "Admin access granted: Sales Admin now holds Data (4 people)" for a role edit; "Admin access granted: 3 people are
 * now Sales Admin (Data)" / "Admin access granted to 3 people" for several people.
 */
export function adminGrantedTitle(users: readonly GrantedUser[], opts: { roleEdited?: string; userCount?: number } = {}): string {
    const count = opts.userCount ?? users.length;
    const first = users[0];
    if (!first) return 'Admin access granted';
    const areas = (u: GrantedUser) => u.areas.join(', ');
    if (opts.roleEdited) {
        return clipTitle(`Admin access granted: ${opts.roleEdited} now holds ${areas(first)} (${count} ${count === 1 ? 'person' : 'people'})`);
    }
    if (count === 1) return clipTitle(`Admin access granted: ${first.name} is now ${first.role} (${areas(first)})`);
    const sameGrant = users.every((u) => u.role === first.role && areas(u) === areas(first));
    if (sameGrant) return clipTitle(`Admin access granted: ${countText(count)} people are now ${first.role} (${areas(first)})`);
    return clipTitle(`Admin access granted to ${countText(count)} people`);
}

/** Plain-text lines describing an alert (the email body under the title). */
export function alertDetailLines(rule: string, details: Record<string, unknown>, eventCount: number): string[] {
    const str = (value: unknown) => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
    const num = (value: unknown) => (typeof value === 'number' && Number.isFinite(value) ? value : undefined);
    const moduleCounts = (value: unknown) =>
        (Array.isArray(value) ? (value as { label?: unknown; count?: unknown }[]) : [])
            .filter((m) => str(m.label) && num(m.count) !== undefined)
            .map((m) => `${str(m.label)} ${countText(num(m.count)!)}`);
    const lines: string[] = [];
    const window = num(details.windowMinutes);
    switch (rule) {
        case 'failed_sign_ins': {
            if (str(details.ip)) lines.push(`IP address: ${str(details.ip)}`);
            lines.push(`Failed sign-ins: ${countText(eventCount)}${window ? ` in ${windowText(window)}` : ''}`);
            const names = Array.isArray(details.usernames) ? details.usernames.filter((n): n is string => typeof n === 'string') : [];
            if (names.length) lines.push(`Accounts tried: ${names.join(', ')}`);
            break;
        }
        case 'mass_deletes': {
            if (str(details.username)) lines.push(`Deleted by: ${str(details.username)}`);
            lines.push(`Records deleted: ${countText(eventCount)}${window ? ` in ${windowText(window)}` : ''}`);
            const parts = moduleCounts(details.modules);
            if (parts.length) lines.push(`By module: ${parts.join(', ')}`);
            break;
        }
        case 'large_export': {
            if (str(details.username)) lines.push(`Exported by: ${str(details.username)}`);
            if (str(details.moduleLabel)) lines.push(`From: ${str(details.moduleLabel)}`);
            lines.push(`Rows: ${countText(num(details.rows) ?? eventCount)}${details.truncated === true ? ' (cut at the export limit)' : ''}`);
            break;
        }
        case 'many_records': {
            if (str(details.username)) lines.push(`Opened by: ${str(details.username)}`);
            const usual = num(details.usual);
            lines.push(`Records opened in a day: ${countText(eventCount)}${usual === undefined ? '' : ` (usually ${countText(usual)})`}`);
            const parts = moduleCounts(details.modules);
            if (parts.length) lines.push(`By module: ${parts.join(', ')}`);
            break;
        }
        case 'new_device': {
            if (str(details.username)) lines.push(`Signed in: ${str(details.username)}`);
            if (str(details.device)) lines.push(`Device: ${str(details.device)}`);
            lines.push(`IP address: ${str(details.ip) ?? 'unknown'}`);
            lines.push('Neither the device nor the address was used by them before. They were told too: ask them whether it was them.');
            break;
        }
        case 'admin_granted': {
            if (str(details.actor)) lines.push(`Changed by: ${str(details.actor)}`);
            const users = Array.isArray(details.users) ? (details.users as Partial<GrantedUser>[]) : [];
            for (const u of users) {
                if (str(u.name) || str(u.username)) lines.push(`${str(u.name) ?? str(u.username)} (${str(u.username) ?? ''}): ${str(u.role) ?? ''}, ${(u.areas ?? []).join(', ')}`);
            }
            const total = num(details.userCount);
            if (total !== undefined && total > users.length) lines.push(`and ${countText(total - users.length)} more`);
            break;
        }
        case 'virus_found': {
            if (str(details.signature)) lines.push(`Virus: ${str(details.signature)}`);
            if (str(details.fileName)) lines.push(`File: ${str(details.fileName)}`);
            if (str(details.whereLabel)) lines.push(`Uploaded to: ${str(details.whereLabel)}`);
            if (str(details.username)) lines.push(`Uploaded by: ${str(details.username)}`);
            lines.push(details.stored ? 'Found by the stored-file scan: downloads of this file are blocked.' : 'The upload was refused: the file was not saved.');
            break;
        }
        default:
            lines.push(`Events: ${countText(eventCount)}`);
    }
    return lines;
}
