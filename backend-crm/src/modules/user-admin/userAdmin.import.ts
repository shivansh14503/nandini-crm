import { randomUUID } from 'node:crypto';
import { ZodError } from 'zod';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { currentAuditOrigin, runWithAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { importRunStore } from '../imports/importRun.store.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { inviteService, type InviteRecipient, type InviteSendOutcome } from '../auth/invite.service.js';
import { loadEnrolmentContext, reconcileUserQuietly, type EnrolmentContext, type ReconcileOptions } from '../calendar-sync/enrolment.js';
import { loadCalendarSettings } from '../integrations/integration.settings.js';
import { joinFullName } from '../profile/profile.dto.js';
import { adminAreaNotHeldMessage, NO_ADMIN_AREAS, type AdminAreaGrant } from '../roles/adminAreas.js';
import { normalizeRole } from '../roles/roleDefaults.js';
import { grantIn, grantOfRow } from '../roles/roleGrants.js';
import { noteAdminGrants } from '../security-alerts/securityAlert.signals.js';
import { assertCompanyEmailAllowed, holdsAddress, invalidateUserCaches, normalizeUserEmail } from '../users/userEmail.service.js';
import { canonicalDepartment } from './userAdmin.dto.js';
import { adminAreasNotHeldIssue, fullNameLengthIssue, MANAGER_MESSAGES, SUPER_ADMIN_ONLY_MESSAGE, superAdminOnly } from './userAdmin.rules.js';
import { createUserRecord, type CreatedUserRecord, type UserImportRowKey } from './userAdmin.service.js';
import { createUserSchema, type CreateUserInput, type UserImportBody, type UserImportField, type UserImportRow } from './userAdmin.validator.js';
import { canonicalRoleName } from './roles.js';
import { firstFreeUsername, normalizeUsername, RESERVED_USERNAMES, suggestUsername, usernameIssue } from './username.js';

/**
 * Admin › Users › Bulk add (POST /api/admin/users/import, SEC-11b): users from a spreadsheet the browser parsed and
 * mapped. A dry run checks every row against the same rules as Add user (`createUserRecord`) without writing; a commit
 * re-checks the rows (the data may have changed since the preview) and adds the ready ones one by one, each in its own
 * transaction, so one bad row never stops the others. Caches, calendar enrolment and the invite emails run once per
 * request after the rows are saved. The pure classifier is unit tested in userAdmin.import.test.ts.
 */

// ── Types ────────────────────────────────────────────────────────────────────

/** `ready` / `error` in a dry run; `created` / `failed` when adding. */
export type UserImportOutcome = 'ready' | 'created' | 'error' | 'failed';

export interface UserImportFieldError {
    /** The sheet column (`firstName`, `email`, `reportsTo`, …), or `row` for a problem with the row as a whole. */
    field: UserImportField | 'row';
    message: string;
}

export interface UserImportRowResult {
    rowNumber: number;
    outcome: UserImportOutcome;
    /** The username the user gets (as typed, or made from the name when the cell is blank). */
    username: string | null;
    /** First and last name as saved (name-cased). */
    fullName: string | null;
    email: string | null;
    /** The Admin › Roles spelling when the role matches one, else as typed. */
    role: string | null;
    /** The existing spelling when the department matches one in any case, else as typed. */
    department: string | null;
    /** The manager: `id` null for someone added further up the same sheet (not saved yet in a dry run). */
    reportsTo: { id: number | null; name: string } | null;
    isGroupUser: boolean;
    errors: UserImportFieldError[];
    /** The new user's id (`created`). */
    userId?: number;
    /** The invite email of a `created` row: the user is added either way ("Resend invite" sends another). */
    invite?: { status: InviteSendOutcome['status']; error: string | null };
}

export interface UserImportCheckResult {
    dryRun: true;
    total: number;
    ready: number;
    errors: number;
    rows: UserImportRowResult[];
}

export interface UserImportCommitResult {
    dryRun: false;
    total: number;
    created: number;
    failed: number;
    rows: UserImportRowResult[];
}

export type UserImportResult = UserImportCheckResult | UserImportCommitResult;

/** An active, non-group user: someone a row may report to. */
export interface ImportManager {
    id: number;
    username: string;
    fullName: string;
    email: string | null;
}

/** What the rows are checked against, loaded once per request (`loadUserImportContext`). */
export interface UserImportContext {
    /** The acting admin's role (SEC-10 checks). */
    actorRole: string;
    /** Every role's admin areas, by `normalizeRole` key (`roleGrantsIn`). */
    grants: ReadonlyMap<string, AdminAreaGrant>;
    /** Admin › Roles names. */
    roleNames: readonly string[];
    /** Every username in use (any status), lower-cased. */
    takenUsernames: ReadonlySet<string>;
    /** Addresses held by active, non-group users (lower-cased) → who holds them. */
    heldEmails: ReadonlyMap<string, { username: string; fullName: string }>;
    /** Active, non-group users. */
    managers: readonly ImportManager[];
    /** Departments in use (any spelling). */
    departments: readonly string[];
    companyDomains: readonly string[];
}

export interface UserImportOptions {
    defaultRole?: string;
    allowOtherDomain: boolean;
}

/** Who a ready row reports to: a saved user, or an earlier row of the same sheet (saved before it when adding). */
export type ImportManagerRef = { kind: 'user'; id: number } | { kind: 'row'; rowNumber: number };

export interface ClassifiedUserRow {
    result: UserImportRowResult;
    /** Set when the row is ready: the Add user body, without `reportsToId` (see `manager`). */
    input?: CreateUserInput;
    manager?: ImportManagerRef;
}

// ── Classifier (pure) ────────────────────────────────────────────────────────

/** A sheet row as other rows may name it in Reports to. */
interface FilePerson {
    rowNumber: number;
    username: string | null;
    email: string | null;
    /** Lower-cased. */
    fullName: string | null;
    shownName: string;
    isGroupUser: boolean;
    ready: boolean;
}

const fieldShape = createUserSchema.shape;
type ShapeKey = keyof typeof fieldShape;

/** Lower-cased with spaces tidied, for matching names, usernames and addresses. */
const matchKey = (value: string | null | undefined) => (value ?? '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Group User cells: Yes / No / True / False / 1 / 0 (any case); blank = No. `invalid` for anything else. */
export function readGroupUserCell(value: string | undefined): boolean | 'invalid' {
    const text = (value ?? '').trim().toLowerCase();
    if (text === '' || text === 'no' || text === 'false' || text === '0') return false;
    if (text === 'yes' || text === 'true' || text === '1') return true;
    return 'invalid';
}

const personKeys = (p: Pick<FilePerson, 'username' | 'email' | 'fullName'>) => [p.username, p.email, p.fullName].filter((k): k is string => Boolean(k));

/**
 * Checks bulk-add rows against the rules of Add user, in sheet order: an earlier row counts as taken (username, email)
 * and may be named in Reports to; a later one may not. Only rows that would be added (no problems) count, so a dry run
 * and the add that follows it (which receives only the ready rows) agree. Pure.
 */
export function classifyUserImportRows(rows: readonly UserImportRow[], ctx: UserImportContext, options: UserImportOptions): ClassifiedUserRow[] {
    const actorGrant = grantIn(ctx.grants, ctx.actorRole);
    const takenUsernames = new Set([...ctx.takenUsernames, ...RESERVED_USERNAMES]);
    const departments = [...ctx.departments];
    const managersByKey = {
        username: new Map(ctx.managers.map((m) => [matchKey(m.username), m])),
        email: new Map(ctx.managers.filter((m) => m.email).map((m) => [matchKey(m.email), m])),
    };
    const earlier: FilePerson[] = [];
    const earlierUsernames = new Map<string, number>();
    const earlierEmails = new Map<string, number>();

    // What later rows will be called, so "Reports to" can tell "further down the sheet" from "not found".
    const rawPeople = rows.map(({ rowNumber, values }) => ({
        rowNumber,
        username: matchKey(values.username) || suggestUsername(values.firstName, values.lastName) || null,
        email: matchKey(values.email) || null,
        fullName: matchKey(joinFullName(values.firstName, values.lastName)) || null,
    }));

    return rows.map(({ rowNumber, values }, index): ClassifiedUserRow => {
        const errors: UserImportFieldError[] = [];
        const fail = (field: UserImportFieldError['field'], message: string) => {
            if (!errors.some((e) => e.field === field && e.message === message)) errors.push({ field, message });
        };
        /** One column through Add user's own field rule (same messages); undefined when it fails. */
        const parse = <K extends ShapeKey>(key: K, value: unknown, field: UserImportField = key as UserImportField) => {
            const parsed = fieldShape[key].safeParse(value);
            if (parsed.success) return parsed.data as CreateUserInput[K];
            fail(field, parsed.error.issues[0]?.message ?? 'This value is not valid.');
            return undefined;
        };

        // Names.
        const firstName = parse('firstName', values.firstName ?? '');
        const lastName = parse('lastName', values.lastName ?? '');
        const fullName = joinFullName(firstName ?? values.firstName, lastName === undefined ? values.lastName : lastName);
        if (firstName !== undefined && lastName !== undefined) {
            const issue = fullNameLengthIssue(fullName);
            if (issue) fail(lastName ? 'lastName' : 'firstName', issue);
        }

        // Group user (decides whether the email must be unique).
        const groupCell = readGroupUserCell(values.isGroupUser);
        if (groupCell === 'invalid') fail('isGroupUser', 'Group User must be Yes or No.');
        const isGroupUser = groupCell === true;

        // Email.
        const email = parse('email', values.email ?? '');
        if (email) {
            try {
                assertCompanyEmailAllowed(email, options.allowOtherDomain, ctx.companyDomains);
            } catch (err) {
                fail('email', (err as Error).message);
            }
            if (holdsAddress({ isActive: true, isGroupUser })) {
                const holder = ctx.heldEmails.get(email);
                const earlierRow = earlierEmails.get(email);
                if (holder) fail('email', `${holder.fullName || holder.username} (${holder.username}) already uses this email.`);
                else if (earlierRow !== undefined) fail('email', `Row ${earlierRow} already uses this email.`);
            }
        }

        // Username: as typed, else made from the name like Add user suggests it.
        const typedUsername = (values.username ?? '').trim();
        let username: string | null = null;
        if (typedUsername) {
            const checked = parse('username', typedUsername);
            if (checked) {
                username = checked;
                const earlierRow = earlierUsernames.get(checked);
                if (ctx.takenUsernames.has(checked)) fail('username', `The username "${checked}" is already taken.`);
                else if (earlierRow !== undefined) fail('username', `Row ${earlierRow} already uses the username "${checked}".`);
            } else {
                username = normalizeUsername(typedUsername);
            }
        } else {
            const base = suggestUsername(firstName ?? values.firstName, lastName === undefined ? values.lastName : lastName);
            const derived = firstFreeUsername(base, new Set([...takenUsernames, ...earlierUsernames.keys()]));
            const issue = derived ? usernameIssue(derived) : null;
            if (derived && !issue) username = derived;
            else if (firstName !== undefined) {
                fail('username', derived ? `Add a username: "${derived}", made from the name, can't be used. ${issue}` : 'Add a username: none can be made from this name.');
                username = derived || null;
            }
        }

        // Role, and whether this admin may give it (SEC-10, as Add user's 403).
        const typedRole = (values.role ?? '').trim() || (options.defaultRole ?? '').trim();
        let role: string | null = typedRole || null;
        const roleText = parse('role', typedRole);
        if (roleText) {
            const canonical = canonicalRoleName(roleText, ctx.roleNames);
            if (!canonical) fail('role', `"${roleText}" is not a role. Pick one from the list (Admin › Roles).`);
            else {
                role = canonical;
                if (superAdminOnly(ctx.actorRole, null, canonical)) fail('role', SUPER_ADMIN_ONLY_MESSAGE);
                else {
                    const missing = adminAreasNotHeldIssue(actorGrant, null, grantIn(ctx.grants, canonical));
                    if (missing) fail('role', adminAreaNotHeldMessage(missing));
                }
            }
        }

        // Department (an existing spelling in any case), job title, phones.
        const departmentText = parse('department', values.department ?? '');
        const department = departmentText ? canonicalDepartment(departmentText, departments) : departmentText === undefined ? values.department || null : null;
        const jobTitle = parse('jobTitle', values.jobTitle ?? '');
        const mobile = parse('mobile', values.mobile ?? '');
        const officePhone = parse('officePhone', values.officePhone ?? '');

        // Reports to: a saved active non-group user, or an earlier row that will be added.
        const self = { username, email: email ?? null, fullName: matchKey(fullName) || null };
        const reportsToText = (values.reportsTo ?? '').trim().replace(/\s+/g, ' ');
        let reportsTo: UserImportRowResult['reportsTo'] = null;
        let manager: ImportManagerRef | undefined;
        if (reportsToText) {
            const found = resolveManager(reportsToText, self, index);
            if ('error' in found) {
                fail('reportsTo', found.error);
                reportsTo = { id: null, name: reportsToText };
            } else {
                reportsTo = { id: found.ref.kind === 'user' ? found.ref.id : null, name: found.name };
                manager = found.ref;
            }
        }

        const result: UserImportRowResult = {
            rowNumber,
            outcome: errors.length ? 'error' : 'ready',
            username,
            fullName: fullName || null,
            email: email ?? (normalizeUserEmail(values.email) || null),
            role,
            department,
            reportsTo,
            isGroupUser,
            errors,
        };

        let input: CreateUserInput | undefined;
        if (!errors.length) {
            const full = createUserSchema.safeParse({
                username,
                firstName: values.firstName ?? '',
                lastName: values.lastName ?? '',
                email: values.email ?? '',
                allowOtherDomain: options.allowOtherDomain,
                role: role ?? '',
                department: department ?? '',
                jobTitle: jobTitle ?? '',
                mobile: values.mobile ?? '',
                officePhone: values.officePhone ?? '',
                isGroupUser,
            });
            if (full.success) input = full.data;
            else for (const issue of full.error.issues) fail(rowField(issue.path), issue.message);
            if (!input) result.outcome = 'error';
        }

        const person: FilePerson = {
            rowNumber,
            username,
            email: email ?? null,
            fullName: matchKey(fullName) || null,
            shownName: fullName || username || `Row ${rowNumber}`,
            isGroupUser,
            ready: Boolean(input),
        };
        earlier.push(person);
        if (input) {
            if (username) earlierUsernames.set(username, rowNumber);
            if (email && holdsAddress({ isActive: true, isGroupUser })) earlierEmails.set(email, rowNumber);
            if (department && !departments.some((d) => d.trim().toLowerCase() === department.toLowerCase())) departments.push(department);
        }
        return { result, ...(input ? { input, manager } : {}) };
    });

    function resolveManager(
        text: string,
        self: Pick<FilePerson, 'username' | 'email' | 'fullName'>,
        index: number,
    ): { ref: ImportManagerRef; name: string } | { error: string } {
        const key = matchKey(text);
        // A row's username is its own (free in the database and among earlier rows), so only it names the row itself
        // for certain. Its full name or address may also be someone else's (a namesake; a group login sharing its
        // manager's address): those are looked up first, and only name the row itself when nobody else has them.
        if (self.username && key === self.username) return { error: MANAGER_MESSAGES.self };
        const userRef = (m: ImportManager) => ({ ref: { kind: 'user' as const, id: m.id }, name: m.fullName.trim() || m.username });
        const rowRef = (p: FilePerson) => ({ ref: { kind: 'row' as const, rowNumber: p.rowNumber }, name: p.shownName });
        const ready = earlier.filter((p) => p.ready);

        // A username or an address names one person (addresses are unique among people; group logins may share one).
        const byLogin = managersByKey.username.get(key) ?? managersByKey.email.get(key);
        if (byLogin) return userRef(byLogin);
        const loginMatches = ready.filter((p) => p.username === key || p.email === key);
        const personByLogin = loginMatches.find((p) => !p.isGroupUser);
        if (personByLogin) return rowRef(personByLogin);
        if (loginMatches.length) return { error: MANAGER_MESSAGES.group };

        // A full name may name several; the row itself counts when someone else has its name too.
        const named = [
            ...ctx.managers.filter((m) => matchKey(m.fullName) === key).map(userRef),
            ...ready.filter((p) => !p.isGroupUser && p.fullName === key).map(rowRef),
        ];
        const count = named.length + (named.length && self.fullName === key ? 1 : 0);
        if (count === 1) return named[0];
        if (count > 1) return { error: `${count === 2 ? 'Two' : count} people are called ${text}: use their username or email.` };
        if (personKeys(self).includes(key)) return { error: MANAGER_MESSAGES.self };

        const earlierMatches = earlier.filter((p) => personKeys(p).includes(key));
        const earlierPerson = earlierMatches.find((p) => !p.isGroupUser);
        if (earlierPerson) return { error: `${text} (row ${earlierPerson.rowNumber}) has problems and won't be added: fix that row first, or leave Reports to blank.` };
        if (earlierMatches.length) return { error: MANAGER_MESSAGES.group };
        if (rawPeople.slice(index + 1).some((p) => personKeys(p).includes(key))) {
            return { error: `${text} is further down the sheet: put managers above the people who report to them.` };
        }
        return { error: `No active user matches "${text}": use their username, email or full name.` };
    }
}

// ── Row errors when adding ───────────────────────────────────────────────────

const FIELD_OF_PATH: Record<string, UserImportField> = { reportsToId: 'reportsTo', phone: 'mobile' };
const IMPORT_FIELDS = new Set<string>(['firstName', 'lastName', 'email', 'username', 'role', 'department', 'jobTitle', 'reportsTo', 'mobile', 'officePhone', 'isGroupUser']);

const rowField = (path: readonly PropertyKey[] | undefined): UserImportFieldError['field'] => {
    const first = String(path?.[0] ?? '');
    const field = FIELD_OF_PATH[first] ?? first;
    return IMPORT_FIELDS.has(field) ? (field as UserImportField) : 'row';
};

/** Why a row couldn't be added, by column (an Add user 4xx answer, a race on a unique key, or an unexpected error). */
export function describeRowError(err: unknown): UserImportFieldError[] {
    if (err instanceof ZodError) return err.issues.map((issue) => ({ field: rowField(issue.path), message: issue.message }));
    if (err instanceof HttpError) {
        if (err.errors?.length) return err.errors.map((e) => ({ field: rowField(e.path), message: e.message }));
        return [{ field: 'row', message: err.message }];
    }
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
        return [{ field: 'row', message: 'Someone else added a user with this username or email meanwhile.' }];
    }
    logger.error({ err }, 'Unexpected error adding a user from a sheet');
    return [{ field: 'row', message: 'Unexpected error: this user was not added.' }];
}

// ── Service ──────────────────────────────────────────────────────────────────

/** A row's invite email as reported (and kept in `UserImportRows`). */
export type UserImportInvite = NonNullable<UserImportRowResult['invite']>;

/** A sheet row this import already added (`UserImportRows`): a batch sent again reports it instead of adding it twice. */
export interface ImportedUserRow {
    userId: number;
    username: string;
    email: string | null;
    fullName: string;
    role: string;
    department: string | null;
    isGroupUser: boolean;
    reportsTo: { id: number; name: string } | null;
    /** Null when the first request never got as far as the invite (or its answer was lost before it was kept). */
    invite: UserImportInvite | null;
}

/**
 * Invites stop being sent once a request has run this long: each one is a synchronous email that can wait up to
 * ~20 s per step on a slow mail server, and the browser gives an add request 2 minutes
 * (`USER_IMPORT_COMMIT_TIMEOUT_MS`). The users are added either way; the rest are reported "not sent" (Resend invite).
 */
export const USER_IMPORT_INVITE_BUDGET_MS = 15_000;

export const INVITE_MESSAGES = {
    outOfTime: 'Not sent: emailing was too slow to send every invite in one go. Send it with Resend invite in the user’s menu.',
    unknown: 'This row was added by an earlier try whose answer was lost, so whether its invite went out isn’t known. If they didn’t get it, use Resend invite in the user’s menu.',
    crashed: 'The invite email could not be sent. Send it with Resend invite in the user’s menu.',
} as const;

/** The database and side effects bulk add uses: real ones in `userImportService`, doubles in the tests. */
export interface UserImportDeps {
    loadContext(actor: AuthUser): Promise<UserImportContext>;
    /** The rows of `rowNumbers` that import `importId` of this admin already added. */
    findImported(actor: AuthUser, importId: string, rowNumbers: readonly number[]): Promise<ReadonlyMap<number, ImportedUserRow>>;
    createRecord(actor: AuthUser, input: CreateUserInput, ctx: { companyDomains: readonly string[]; importRow: UserImportRowKey }): Promise<CreatedUserRecord>;
    /** Keeps a row's invite outcome, so a batch sent again can report it. */
    recordInvite(key: UserImportRowKey, invite: UserImportInvite): Promise<void>;
    invalidateCaches(): Promise<void>;
    loadEnrolmentContext(): Promise<EnrolmentContext>;
    reconcile(username: string, reason: string, options: ReconcileOptions): Promise<void>;
    sendInvite(actor: AuthUser, user: InviteRecipient): Promise<InviteSendOutcome>;
    audit(entry: AuditEntry): Promise<void>;
    /**
     * Security alerts (SEC-12): the new users whose role holds admin areas, once per request (one alert listing them).
     * Never throws. Left out (tests): no alert.
     */
    noteAdminGrants?(actor: string, users: readonly CreatedUserRecord[]): Promise<void>;
    /**
     * Import history (DAT-04): adds the batch's counts to the import's `ImportRun` (entity `users`, listed read-only in
     * Admin › Data › Import history). Left out (tests): nothing recorded.
     */
    recordRun?(batch: { id: string; fileName?: string | null; user: { id: number; username: string }; origin?: AuditOrigin; rows: number; created: number; failed: number }): Promise<void>;
    origin(): AuditOrigin | undefined;
    /** Milliseconds (the invite time budget). */
    now(): number;
}

/** Everything the rows are checked against, read once: users (any status), roles, departments, company domains. */
export async function loadUserImportContext(actor: AuthUser): Promise<UserImportContext> {
    const [users, roles, settings] = await Promise.all([
        prisma.user.findMany({ select: { id: true, username: true, email: true, fullName: true, department: true, isActive: true, isGroupUser: true } }),
        prisma.role.findMany({ select: { name: true, adminPanel: true, adminAreasJson: true } }),
        loadCalendarSettings(),
    ]);
    const holders = users.filter((u) => holdsAddress(u));
    const heldEmails = new Map<string, { username: string; fullName: string }>();
    for (const u of holders) {
        const email = normalizeUserEmail(u.email);
        if (email && !heldEmails.has(email)) heldEmails.set(email, { username: u.username, fullName: u.fullName });
    }
    return {
        actorRole: actor.role,
        grants: new Map(roles.map((r) => [normalizeRole(r.name), grantOfRow(r)])),
        roleNames: roles.map((r) => r.name),
        takenUsernames: new Set(users.map((u) => u.username.trim().toLowerCase())),
        heldEmails,
        managers: holders.map((u) => ({ id: u.id, username: u.username, fullName: u.fullName, email: normalizeUserEmail(u.email) })),
        departments: [...new Set(users.map((u) => u.department?.trim() ?? '').filter(Boolean))],
        companyDomains: [...settings.companyDomains],
    };
}

const INVITE_STATUSES = new Set<string>(['sent', 'failed', 'mail_disabled']);

/**
 * Which `UserImportRows` a batch sent again may report: its import's rows, and only those whose user this admin created
 * (`importId` comes from the browser; another admin's import id finds nothing, and adding the row is then refused).
 */
export const importedRowsWhere = (actor: Pick<AuthUser, 'username'>, importId: string, rowNumbers: readonly number[]) => ({
    importId,
    rowNumber: { in: [...rowNumbers] },
    user: { createdBy: actor.username },
});

/** The users rows of an import added (`UserImportRows`), with what a results row shows of them. */
export async function findImportedUserRows(actor: AuthUser, importId: string, rowNumbers: readonly number[]): Promise<Map<number, ImportedUserRow>> {
    if (rowNumbers.length === 0) return new Map();
    const found = await prisma.userImportRow.findMany({
        where: importedRowsWhere(actor, importId, rowNumbers),
        select: {
            rowNumber: true,
            inviteStatus: true,
            inviteError: true,
            user: {
                select: {
                    id: true,
                    username: true,
                    email: true,
                    fullName: true,
                    role: true,
                    department: true,
                    isGroupUser: true,
                    reportsTo: { select: { id: true, username: true, fullName: true } },
                },
            },
        },
    });
    return new Map(
        found.map(({ rowNumber, inviteStatus, inviteError, user }) => [
            rowNumber,
            {
                userId: user.id,
                username: user.username,
                email: user.email,
                fullName: user.fullName,
                role: user.role,
                department: user.department,
                isGroupUser: user.isGroupUser,
                reportsTo: user.reportsTo ? { id: user.reportsTo.id, name: user.reportsTo.fullName.trim() || user.reportsTo.username } : null,
                invite: inviteStatus && INVITE_STATUSES.has(inviteStatus) ? { status: inviteStatus as UserImportInvite['status'], error: inviteError } : null,
            },
        ]),
    );
}

async function recordImportInvite(key: UserImportRowKey, invite: UserImportInvite): Promise<void> {
    await prisma.userImportRow.update({
        where: { importId_rowNumber: key },
        data: { inviteStatus: invite.status, inviteError: invite.error ? invite.error.slice(0, 500) : null },
    });
}

/** A results row for a sheet row an earlier try of this import already added. */
function replayedRow(rowNumber: number, seen: ImportedUserRow): UserImportRowResult {
    return {
        rowNumber,
        outcome: 'created',
        username: seen.username,
        fullName: seen.fullName || null,
        email: seen.email,
        role: seen.role,
        department: seen.department,
        reportsTo: seen.reportsTo,
        isGroupUser: seen.isGroupUser,
        errors: [],
        userId: seen.userId,
        invite: seen.invite ?? { status: 'failed', error: INVITE_MESSAGES.unknown },
    };
}

export function createUserImportService(deps: UserImportDeps) {
    /** An after-commit step that must not fail the answer: the users are saved by now. */
    const quietly = async (what: string, step: () => Promise<unknown>) => {
        try {
            await step();
        } catch (err) {
            logger.warn({ err: (err as Error).message }, `Bulk add of users: ${what} failed`);
        }
    };

    return {
        /**
         * Checks (dry run) or adds bulk-add rows. Adding re-checks every row, then saves the ready ones in sheet order
         * (an earlier row saved in this request counts as an existing manager); a row that fails is reported and the
         * rest go on. Each saved row is kept with the import's id (`UserImportRows`): a batch sent again (its answer
         * was lost to a timeout) reports the rows already added as added, without re-checking or adding them again.
         * Then: caches dropped once, calendar enrolment per new user, and the invite emails one by one until
         * `USER_IMPORT_INVITE_BUDGET_MS` has passed (the user stays added when theirs fails or isn't sent). None of
         * these after-save steps fails the request. Audited per user (CREATE, INVITE_SENT) and once per request
         * (Import IMPORT summary), all tagged source IMPORT with `importId` as the request id.
         */
        async import(actor: AuthUser, body: UserImportBody): Promise<UserImportResult> {
            const startedAt = deps.now();
            const options = { defaultRole: body.defaultRole, allowOtherDomain: body.allowOtherDomain };
            const ctx = await deps.loadContext(actor);
            if (body.dryRun) {
                const rows = classifyUserImportRows(body.rows, ctx, options).map((c) => c.result);
                const ready = rows.filter((r) => r.outcome === 'ready').length;
                return { dryRun: true, total: rows.length, ready, errors: rows.length - ready, rows };
            }

            const importId = body.importId ?? randomUUID();
            // Read after the context: a row saved since then is found by createRecord under its row lock instead.
            const seen = body.importId ? await deps.findImported(actor, importId, body.rows.map((r) => r.rowNumber)) : new Map<number, ImportedUserRow>();
            const classified = new Map(classifyUserImportRows(body.rows.filter((r) => !seen.has(r.rowNumber)), ctx, options).map((c) => [c.result.rowNumber, c]));

            return runWithAuditOrigin({ ...deps.origin(), source: 'IMPORT', requestId: importId }, async (): Promise<UserImportCommitResult> => {
                const rows: UserImportRowResult[] = [];
                const createdByRow = new Map<number, number>();
                const added: { row: UserImportRowResult; record: CreatedUserRecord }[] = [];
                let alreadyAdded = 0;

                for (const { rowNumber } of body.rows) {
                    const before = seen.get(rowNumber);
                    if (before) {
                        rows.push(replayedRow(rowNumber, before));
                        createdByRow.set(rowNumber, before.userId);
                        alreadyAdded++;
                        continue;
                    }
                    const { result, input, manager } = classified.get(rowNumber)!;
                    if (!input) {
                        rows.push({ ...result, outcome: 'failed' });
                        continue;
                    }
                    let reportsToId: number | null = null;
                    if (manager?.kind === 'user') reportsToId = manager.id;
                    if (manager?.kind === 'row') {
                        const bossId = createdByRow.get(manager.rowNumber);
                        if (bossId === undefined) {
                            const name = result.reportsTo?.name ?? `row ${manager.rowNumber}`;
                            rows.push({ ...result, outcome: 'failed', errors: [{ field: 'reportsTo', message: `${name} (row ${manager.rowNumber}) was not added, so this user can't report to them yet.` }] });
                            continue;
                        }
                        reportsToId = bossId;
                    }
                    try {
                        const record = await deps.createRecord(actor, { ...input, reportsToId }, { companyDomains: ctx.companyDomains, importRow: { importId, rowNumber } });
                        createdByRow.set(rowNumber, record.id);
                        const row: UserImportRowResult = {
                            ...result,
                            outcome: 'created',
                            username: record.username,
                            userId: record.id,
                            reportsTo: result.reportsTo && reportsToId !== null ? { ...result.reportsTo, id: reportsToId } : result.reportsTo,
                        };
                        rows.push(row);
                        // Added meanwhile by an overlapping try of the same batch: that one enrols and invites them.
                        if (record.replayed) {
                            row.invite = { status: 'failed', error: INVITE_MESSAGES.unknown };
                            alreadyAdded++;
                        } else added.push({ row, record });
                    } catch (err) {
                        rows.push({ ...result, outcome: 'failed', errors: describeRowError(err) });
                    }
                }

                if (added.length) {
                    if (deps.noteAdminGrants) void deps.noteAdminGrants(actor.username, added.map((a) => a.record));
                    await quietly('refreshing the user caches', () => deps.invalidateCaches());
                    // Read once for every new user; when it can't be read, each reconcile reads it itself (and logs).
                    const context = await deps.loadEnrolmentContext().catch((err: Error) => {
                        logger.warn({ err: err.message }, 'Calendar enrolment context could not be read for a bulk add');
                        return undefined;
                    });
                    for (const { record } of added) {
                        // A new person with a company email on a served domain starts syncing their calendar (P2-2b).
                        await quietly(`calendar enrolment of ${record.username}`, () => deps.reconcile(record.username, 'user_created', { actor: actor.username, ...(context ? { context } : {}) }));
                    }
                    for (const { row, record } of added) {
                        let invite: UserImportInvite;
                        if (deps.now() - startedAt >= USER_IMPORT_INVITE_BUDGET_MS) {
                            invite = { status: 'failed', error: INVITE_MESSAGES.outOfTime };
                        } else {
                            try {
                                const outcome = await deps.sendInvite(actor, { id: record.id, username: record.username, email: record.email, firstName: record.firstName, fullName: record.fullName });
                                invite = { status: outcome.status, error: outcome.status === 'sent' ? null : outcome.error };
                            } catch (err) {
                                logger.error({ err: (err as Error).message, userId: record.id }, 'Invite email could not be sent during a bulk add of users');
                                invite = { status: 'failed', error: INVITE_MESSAGES.crashed };
                            }
                        }
                        row.invite = invite;
                        await quietly(`keeping the invite outcome of row ${row.rowNumber}`, () => deps.recordInvite({ importId, rowNumber: row.rowNumber }, invite));
                    }
                }

                const created = rows.filter((r) => r.outcome === 'created').length;
                const failed = rows.length - created;
                await quietly('the import summary audit', () =>
                    deps.audit({
                        entityType: 'Import',
                        entityId: importId,
                        action: 'IMPORT',
                        changedBy: actor.username,
                        // `created` counts the users this request added; `alreadyAdded` rows an earlier try of the batch did.
                        changes: { entity: 'users', fileName: body.fileName, total: rows.length, created: created - alreadyAdded, failed, ...(alreadyAdded ? { alreadyAdded } : {}) },
                    }),
                );
                // Rows an earlier try of this batch added were counted by that try.
                const recordRun = deps.recordRun;
                if (recordRun) {
                    await quietly('the import history', () =>
                        recordRun({ id: importId, fileName: body.fileName, user: { id: actor.id, username: actor.username }, origin: deps.origin(), rows: rows.length - alreadyAdded, created: created - alreadyAdded, failed }),
                    );
                }
                return { dryRun: false, total: rows.length, created, failed, rows };
            });
        },
    };
}

export const userImportService = createUserImportService({
    loadContext: loadUserImportContext,
    findImported: findImportedUserRows,
    createRecord: createUserRecord,
    recordInvite: recordImportInvite,
    invalidateCaches: invalidateUserCaches,
    loadEnrolmentContext,
    reconcile: reconcileUserQuietly,
    sendInvite: (actor, user) => inviteService.send(actor, user, 'invite'),
    audit: (entry) => auditService.enqueue(entry),
    noteAdminGrants: (actor, users) =>
        noteAdminGrants(
            actor,
            users.map((u) => ({ username: u.username, name: u.fullName, role: u.role, before: NO_ADMIN_AREAS, after: u.adminGrant })),
            { via: 'user_import' },
        ),
    recordRun: (batch) => importRunStore.recordUserBatch(batch),
    origin: currentAuditOrigin,
    now: Date.now,
});
