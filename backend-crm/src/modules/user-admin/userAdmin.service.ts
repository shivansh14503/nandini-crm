import { randomBytes } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { businessToday } from '../../validators/notInPast.js';
import { hashPassword } from '../auth/auth.service.js';
import { inviteService, revokeOutstandingInvites, type InviteSendOutcome } from '../auth/invite.service.js';
import type { InvitePurpose } from '../auth/invite.token.js';
import { sessionService } from '../auth/session.service.js';
import { forgetAccountStatus } from '../auth/accountStatus.js';
import { hasLockoutState, isLocked, LOCKOUT_CLEARED } from '../auth/accountLockout.js';
import { loadCalendarSettings } from '../integrations/integration.settings.js';
import { joinFullName, photoUrlOf, resolveNameParts } from '../profile/profile.dto.js';
import { applyUserGroups, SECURITY_GROUPS_LOCK } from '../security-groups/securityGroup.service.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { calendarConnectionUserLockKey } from '../calendar-sync/connection.constants.js';
import { reconcileUserQuietly } from '../calendar-sync/enrolment.js';
import {
    assertCompanyEmailAllowed,
    assertUserEmailFree,
    duplicateEmailsAmong,
    holdsAddress,
    invalidateUserCaches,
    normalizeUserEmail,
    userEmailLockKey,
    userEmailService,
} from '../users/userEmail.service.js';
import {
    ADMIN_USER_SELECT,
    adminUserAuditSnapshot,
    canonicalDepartment,
    departmentOptionsFrom,
    toAdminUserDto,
    type AdminUserDto,
    type DepartmentOption,
    type EmailRuleContext,
} from './userAdmin.dto.js';
import {
    ADMIN_GUARD_MESSAGES,
    adminAreasNotHeldIssue,
    adminGuardIssue,
    fullNameLengthIssue,
    losesAdminAccess,
    MANAGER_MESSAGES,
    managerIssue,
    SUPER_ADMIN_ONLY_MESSAGE,
    superAdminOnly,
} from './userAdmin.rules.js';
import type { CreateUserInput, ListUsersQuery, UpdateUserInput } from './userAdmin.validator.js';
import { canonicalRoleName, roleOptionsFrom, type RoleOption } from './roles.js';
import { adminAreaNotHeldMessage, NO_ADMIN_AREAS, type AdminAreaGrant } from '../roles/adminAreas.js';
import { noteAdminGrants } from '../security-alerts/securityAlert.signals.js';
import { normalizePermissions } from '../roles/permissions.js';
import { ADMIN_ROSTER_LOCK, grantIn, roleGrantsIn } from '../roles/role.service.js';
import { assertMayManageUser, userLockKey, type RoleGrants } from './manageGuard.js';

/**
 * Admin › Users (/api/admin/users): list, add (with an emailed invite link), edit, deactivate / activate CRM users and
 * email them set-password links (auth/invite.service.ts).
 * A user's role is one of Admin › Roles (modules/roles), which decides what it allows. Every write is audited as the acting admin and drops the user
 * lookup caches. Writes to one user serialize on the same lock as My Profile (`user:id:<id>`).
 */

// ── Locks ────────────────────────────────────────────────────────────────────

const userLock = userLockKey;
const usernameLock = (username: string) => `user-username:${username}`;
/** Serializes changes that can take admin access away, so two admins can't demote each other at once. */
/** Serializes "reports to" changes, so two edits can't close a cycle between them. */
const REPORTS_TO_LOCK = 'user-admin:reports-to';

// ── Errors ───────────────────────────────────────────────────────────────────

const fieldError = (message: string, status: number, code: string, path?: string) =>
    new HttpError(message, status, { code, ...(path ? { errors: [{ message, path: [path] }] satisfies ApiFieldError[] } : {}) });

const userNotFound = () => HttpError.notFound('User not found.');
const assertMayManage = assertMayManageUser;

const invalidManager = (message: string) => fieldError(message, StatusCodes.BAD_REQUEST, 'INVALID_MANAGER', 'reportsToId');

// ── Reads ────────────────────────────────────────────────────────────────────

/** Duplicates among active non-group users and the company domains, for each row's `emailIssue`. */
async function emailRuleContext(): Promise<EmailRuleContext> {
    const [users, settings] = await Promise.all([userEmailService.listForEmailRule(), loadCalendarSettings()]);
    return { duplicates: duplicateEmailsAmong(users), companyDomains: settings.companyDomains };
}

async function loadDto(id: number): Promise<AdminUserDto> {
    const [row, emailRule] = await Promise.all([prisma.user.findUnique({ where: { id }, select: ADMIN_USER_SELECT }), emailRuleContext()]);
    if (!row) throw userNotFound();
    return toAdminUserDto(row, emailRule, businessToday());
}

/** The Admin › Roles spelling of the picked role; 400 VALIDATION_ERROR (role) when no role matches. */
async function pickedRole(tx: TransactionClient, input: string): Promise<string> {
    const rows = await tx.role.findMany({ select: { name: true } });
    const role = canonicalRoleName(input, rows.map((r) => r.name));
    if (!role) throw fieldError(`"${input}" is not a role. Pick one from the list (Admin › Roles).`, StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'role');
    return role;
}

async function knownDepartments(tx: TransactionClient): Promise<string[]> {
    const rows = await tx.user.findMany({ where: { department: { not: null } }, distinct: ['department'], select: { department: true } });
    return rows.map((r) => r.department?.trim() ?? '').filter(Boolean);
}

/** Active users whose role is a full admin, with the roles read in the transaction (`grants`). */
async function countActiveFullAdmins(tx: TransactionClient, grants: RoleGrants): Promise<number> {
    const rows = await tx.user.findMany({ where: { isActive: true }, select: { role: true } });
    return rows.filter((r) => grantIn(grants, r.role).fullAdmin).length;
}

const safeJson = (json: string): unknown => {
    try {
        return JSON.parse(json);
    } catch {
        return {};
    }
};

// ── Write checks ─────────────────────────────────────────────────────────────

/**
 * 400 INVALID_MANAGER unless `managerId` is an existing, active, non-group user and `userId` (null for a new user)
 * isn't up their chain. The caller holds REPORTS_TO_LOCK.
 */
async function assertManager(tx: TransactionClient, userId: number | null, managerId: number): Promise<void> {
    if (userId === managerId) throw invalidManager(MANAGER_MESSAGES.self);
    const manager = await tx.user.findUnique({ where: { id: managerId }, select: { isActive: true, isGroupUser: true } });
    if (!manager) throw invalidManager(MANAGER_MESSAGES.missing);
    if (!manager.isActive) throw invalidManager(MANAGER_MESSAGES.inactive);
    if (manager.isGroupUser) throw invalidManager(MANAGER_MESSAGES.group);
    const links = await tx.user.findMany({ where: { reportsToId: { not: null } }, select: { id: true, reportsToId: true } });
    const issue = managerIssue(userId, managerId, new Map(links.map((l) => [l.id, l.reportsToId])));
    if (issue) throw invalidManager(MANAGER_MESSAGES[issue]);
}

/**
 * 400 SELF_LOCKOUT / LAST_ADMIN when the change would take admin areas from the actor, or leave no active full admin
 * (`grants`: the roles read in the transaction). The caller holds ADMIN_ROSTER_LOCK.
 */
async function assertAdminsKept(
    tx: TransactionClient,
    actor: AuthUser,
    grants: RoleGrants,
    target: { id: number; role: string; isActive: boolean },
    next: { role: string; isActive: boolean },
    path?: string,
): Promise<void> {
    const before = { id: target.id, grant: grantIn(grants, target.role), isActive: target.isActive };
    const after = { grant: grantIn(grants, next.role), isActive: next.isActive };
    // Most changes don't take admin access from anybody: no need to count the admins.
    if (!losesAdminAccess(before, after)) return;
    const issue = adminGuardIssue({ actorId: actor.id, target: before, next: after, activeFullAdminCount: await countActiveFullAdmins(tx, grants) });
    if (issue) throw fieldError(ADMIN_GUARD_MESSAGES[issue], StatusCodes.BAD_REQUEST, issue, path);
}

/**
 * The stored hash of a new (Invited) user: of 32 random bytes nobody ever sees, so no password works until they set
 * one from their link (sign-in also refuses Invited accounts: INVITE_PENDING).
 */
const unusablePasswordHash = () => hashPassword(randomBytes(32).toString('base64url'));

/** Why a set-password email couldn't go out, as the admin sees it (the user and anything else saved stay saved). */
function inviteEmailError(outcome: Extract<InviteSendOutcome, { error: string }>): HttpError {
    if (outcome.status === 'mail_disabled') {
        return new HttpError(`The email to ${outcome.sentTo} could not be sent: ${outcome.error}`, StatusCodes.SERVICE_UNAVAILABLE, { code: 'MAIL_DISABLED' });
    }
    return new HttpError(`The email to ${outcome.sentTo} could not be sent: ${outcome.error}`, StatusCodes.BAD_GATEWAY, { code: 'INVITE_EMAIL_FAILED' });
}

function assertFullNameFits(fullName: string, path: string): void {
    const issue = fullNameLengthIssue(fullName);
    if (issue) throw fieldError(issue, StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', path);
}

/** A user's admin areas before and after a change, for the admin access granted alert (SEC-12). */
const adminGrantChange = (user: { username: string; fullName: string; role: string }, before: AdminAreaGrant, after: AdminAreaGrant) => ({
    username: user.username,
    name: user.fullName,
    role: user.role,
    before,
    after,
});

const audit = (tx: TransactionClient, actor: AuthUser, id: number, action: 'CREATE' | 'UPDATE' | 'STATUS_CHANGE' | 'DELETE', changes: unknown) =>
    auditService.record(tx, { entityType: 'User', entityId: String(id), action, changedBy: actor.username, changes });

// ── Create ───────────────────────────────────────────────────────────────────

/** What `createUserRecord` saved: enough for the after-commit steps (caches, calendar enrolment, the invite). */
export interface CreatedUserRecord {
    id: number;
    username: string;
    email: string;
    firstName: string | null;
    fullName: string;
    isGroupUser: boolean;
    /** Their role (Users.Role). */
    role: string;
    /** The admin areas the role gave them, read in the save's transaction (security alerts, SEC-12); none on a replay. */
    adminGrant: AdminAreaGrant;
    /** Bulk add only: this sheet row of this import had already added the user (a batch sent again), nothing was saved. */
    replayed?: boolean;
}

/** Bulk add (SEC-11b): the import and sheet row a new user comes from (`UserImportRows`). */
export interface UserImportRowKey {
    importId: string;
    rowNumber: number;
}

const importRowLock = (key: UserImportRowKey) => `user-import-row:${key.importId}:${key.rowNumber}`;

/**
 * Bulk add: a `UserImportRows` row counts as this admin's only when its user was created by them (`Users.createdBy`,
 * the admin's username, which never changes). `importId` comes from the browser, so another admin sending the same id
 * is refused the row instead of being told (or credited with) the user it added.
 */
export const importRowOwnedBy = (createdBy: string | null, actor: Pick<AuthUser, 'username'>): boolean =>
    (createdBy ?? '').trim().toLowerCase() === actor.username.trim().toLowerCase();
export const IMPORT_ID_IN_USE_MESSAGE = 'This import’s id was already used by another admin’s import, so this row was not added. Close Bulk add and upload the file again.';

/**
 * Saves a new user (active, Invited) with every create rule, lock and the CREATE audit entry, in its own transaction.
 * No after-commit effects: the caller drops the user caches, reconciles calendar enrolment and sends the invite (Add
 * user does it per user, bulk add once per request). `companyDomains`: Admin › Integrations' company domains.
 * 409 DUPLICATE_RECORD (username | email) · 400 VALIDATION_ERROR (email domain, names too long, role) · 400
 * INVALID_MANAGER · 403 SUPER_ADMIN_ONLY / ADMIN_AREA_NOT_HELD (role).
 * `importRow` (bulk add): the row is recorded with the user, and a row this import already added (a batch sent again
 * after its answer was lost) returns that user with `replayed: true` instead of adding another; under a lock per row,
 * so two overlapping requests can't both add it. A row another admin's import added: 409 IMPORT_ID_IN_USE.
 */
export async function createUserRecord(
    actor: AuthUser,
    input: CreateUserInput,
    ctx: { companyDomains: readonly string[]; importRow?: UserImportRowKey },
): Promise<CreatedUserRecord> {
    const email = input.email;
    const isGroupUser = input.isGroupUser ?? false;
    assertCompanyEmailAllowed(email, input.allowOtherDomain ?? false, ctx.companyDomains);
    const lastName = input.lastName ?? null;
    const fullName = joinFullName(input.firstName, lastName);
    assertFullNameFits(fullName, lastName ? 'lastName' : 'firstName');
    // Hashed before the transaction: bcrypt takes ~a quarter second and needs no lock.
    const passwordHash = await unusablePasswordHash();

    const { importRow } = ctx;
    const saved = await runInTransaction(async (tx) => {
        const checksEmail = holdsAddress({ isActive: true, isGroupUser });
        await acquireLocks(tx, [
            usernameLock(input.username),
            checksEmail ? userEmailLockKey(email) : null,
            input.reportsToId ? REPORTS_TO_LOCK : null,
            importRow ? importRowLock(importRow) : null,
            input.groupIds?.length ? SECURITY_GROUPS_LOCK : null,
        ]);
        if (importRow) {
            const seen = await tx.userImportRow.findUnique({
                where: { importId_rowNumber: importRow },
                select: { user: { select: { id: true, username: true, email: true, firstName: true, fullName: true, isGroupUser: true, createdBy: true } } },
            });
            if (seen) {
                if (!importRowOwnedBy(seen.user.createdBy, actor)) throw new HttpError(IMPORT_ID_IN_USE_MESSAGE, StatusCodes.CONFLICT, { code: 'IMPORT_ID_IN_USE' });
                return { replayed: true as const, user: seen.user };
            }
        }
        // Case-insensitive (SQL Server collation): "Palak" already taken blocks "palak".
        if (await tx.user.findFirst({ where: { username: input.username }, select: { id: true } })) {
            throw fieldError(`The username "${input.username}" is already taken.`, StatusCodes.CONFLICT, 'DUPLICATE_RECORD', 'username');
        }
        if (checksEmail) await assertUserEmailFree(tx, email, null);
        if (input.reportsToId) await assertManager(tx, null, input.reportsToId);
        const role = await pickedRole(tx, input.role);
        const grants = await assertMayManage(tx, actor, null, role, 'role');
        const department = input.department ? canonicalDepartment(input.department, await knownDepartments(tx)) : null;

        const created = await tx.user.create({
            data: {
                username: input.username,
                passwordHash,
                role,
                email,
                fullName,
                firstName: input.firstName,
                lastName,
                phone: input.mobile ?? null,
                officePhone: input.officePhone ?? null,
                department,
                jobTitle: input.jobTitle ?? null,
                reportsToId: input.reportsToId ?? null,
                isActive: true,
                isGroupUser,
                onLeave: false,
                invitePending: true,
                createdBy: actor.username,
            },
            select: ADMIN_USER_SELECT,
        });
        // A snapshot of the new user: no password or hash.
        await audit(tx, actor, created.id, 'CREATE', adminUserAuditSnapshot(created));
        // Groups picked on Add user (CRM-499): saved with the user, so a refused group adds no user.
        if (input.groupIds?.length) await applyUserGroups(tx, actor, created.id, input.groupIds);
        if (importRow) await tx.userImportRow.create({ data: { ...importRow, userId: created.id } });
        return { replayed: false as const, user: created, adminGrant: grantIn(grants, role) };
    });
    if (saved.replayed) {
        const u = saved.user;
        return { id: u.id, username: u.username, email: u.email ?? email, firstName: u.firstName, fullName: u.fullName, isGroupUser: u.isGroupUser, role: input.role, adminGrant: NO_ADMIN_AREAS, replayed: true };
    }
    const row = saved.user;
    return { id: row.id, username: row.username, email, firstName: row.firstName, fullName: row.fullName, isGroupUser, role: row.role, adminGrant: saved.adminGrant };
}

// ── Service ──────────────────────────────────────────────────────────────────

export interface AdminUserListResult {
    data: AdminUserDto[];
    meta: { total: number; page: number; pageSize: number };
}

export interface AdminUsersMeta {
    roles: RoleOption[];
    departments: DepartmentOption[];
    /** Who a user can report to: active, non-group users, by name. */
    managers: { id: number; name: string; username: string; photoUrl: string | null }[];
    companyDomains: string[];
}

export interface CreateUserResult {
    user: AdminUserDto;
    /**
     * The invite email: `sent` (with `expiresAt`), or `failed` / `mail_disabled` with the reason to show the admin. The
     * user is added either way (Invited); "Resend invite" sends a new link once the problem is fixed.
     */
    invite: InviteSendOutcome;
}

export interface SendInviteResult {
    user: AdminUserDto;
    /** invite (the user is still Invited) or reset (an active account: a password reset link). */
    purpose: InvitePurpose;
    sentTo: string;
    expiresAt: string;
}

export type StatusChangeResult = AdminUserDto & { signedOutSessions: number | null };

/** POST /:id/unlock: the user, and whether there was a lock (or a count of wrong passwords) to clear. */
export type UnlockResult = AdminUserDto & { unlocked: boolean };

/** PATCH answer; `signedOutSessions` only when the role changed (the user's sessions were signed out). */
export type UpdateUserResult = AdminUserDto & { signedOutSessions?: number | null };

export function listWhere(query: Partial<Pick<ListUsersQuery, 'search' | 'role' | 'department'>> & Pick<ListUsersQuery, 'status'>): Prisma.UserWhereInput {
    const and: Prisma.UserWhereInput[] = [];
    if (query.status === 'active') and.push({ isActive: true });
    if (query.status === 'inactive') and.push({ isActive: false });
    // SQL Server's default collation compares case-insensitively.
    if (query.role) and.push({ role: query.role });
    if (query.department) and.push({ department: query.department });
    if (query.search) {
        const contains = query.search;
        and.push({
            OR: [
                { fullName: { contains } },
                { username: { contains } },
                { email: { contains } },
                { jobTitle: { contains } },
                { department: { contains } },
                { role: { contains } },
            ],
        });
    }
    return and.length > 0 ? { AND: and } : {};
}

export const userAdminService = {
    async list(query: ListUsersQuery): Promise<AdminUserListResult> {
        const where = listWhere(query);
        const [total, rows, emailRule] = await Promise.all([
            prisma.user.count({ where }),
            prisma.user.findMany({
                where,
                select: ADMIN_USER_SELECT,
                orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
                skip: (query.page - 1) * query.pageSize,
                take: query.pageSize,
            }),
            emailRuleContext(),
        ]);
        const today = businessToday();
        return { data: rows.map((row) => toAdminUserDto(row, emailRule, today)), meta: { total, page: query.page, pageSize: query.pageSize } };
    },

    async meta(): Promise<AdminUsersMeta> {
        const [roleRows, roleCounts, departmentCounts, managers, settings] = await Promise.all([
            prisma.role.findMany({ select: { id: true, name: true, adminPanel: true, adminAreasJson: true, permissionsJson: true } }),
            prisma.user.groupBy({ by: ['role', 'isActive'], _count: { _all: true } }),
            prisma.user.groupBy({ by: ['department', 'isActive'], _count: { _all: true } }),
            prisma.user.findMany({
                where: { isActive: true, isGroupUser: false },
                select: { id: true, fullName: true, username: true, photo: { select: { id: true } } },
                orderBy: [{ fullName: 'asc' }, { username: 'asc' }],
            }),
            loadCalendarSettings(),
        ]);
        return {
            roles: roleOptionsFrom(
                roleRows.map((r) => ({
                    id: r.id,
                    name: r.name,
                    adminPanel: r.adminPanel,
                    adminAreasJson: r.adminAreasJson,
                    permissions: normalizePermissions(safeJson(r.permissionsJson)),
                })),
                roleCounts.map((r) => ({ role: r.role, count: r.isActive ? r._count._all : 0, inactiveCount: r.isActive ? 0 : r._count._all })),
            ),
            departments: departmentOptionsFrom(departmentCounts.map((d) => ({ department: d.department, count: d.isActive ? d._count._all : 0 }))),
            managers: managers.map((m) => ({ id: m.id, name: m.fullName.trim() || m.username, username: m.username, photoUrl: photoUrlOf(m.photo?.id) })),
            companyDomains: [...settings.companyDomains],
        };
    },

    get: loadDto,

    /**
     * Adds a user: active and Invited, then emails them a one-time link (72 h) to set their password. No password is
     * set or shown here. 409 DUPLICATE_RECORD (username, or email held by another active non-group user); 400
     * VALIDATION_ERROR (email outside the company domains without allowOtherDomain, names too long together); 400
     * INVALID_MANAGER. A failed email doesn't undo the add: `invite` carries the reason.
     */
    async create(actor: AuthUser, input: CreateUserInput): Promise<CreateUserResult> {
        const row = await createUserRecord(actor, input, { companyDomains: (await loadCalendarSettings()).companyDomains });
        // A new user whose role holds admin areas raises a security alert (SEC-12).
        void noteAdminGrants(actor.username, [adminGrantChange(row, NO_ADMIN_AREAS, row.adminGrant)], { via: 'user_created' });
        await invalidateUserCaches();
        // A new person with a company email on a served domain starts syncing their calendar (P2-2b).
        await reconcileUserQuietly(row.username, 'user_created', { actor: actor.username });
        const invite = await inviteService.send(actor, { id: row.id, username: row.username, email: row.email, firstName: row.firstName, fullName: row.fullName }, 'invite');
        return { user: await loadDto(row.id), invite };
    },

    /**
     * Edits a user (keys left out stay as they are; the username never changes). An unchanged result is a no-op with
     * no audit entry. A role change signs the user out everywhere: their token carries the role, so the new access
     * applies from their next sign-in (except the acting admin's own sessions, which keep the old role until then).
     */
    async update(actor: AuthUser, id: number, input: UpdateUserInput): Promise<UpdateUserResult> {
        const companyDomains = input.email !== undefined ? (await loadCalendarSettings()).companyDomains : [];

        const outcome = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [
                userLock(id),
                input.role !== undefined ? ADMIN_ROSTER_LOCK : null,
                input.reportsToId ? REPORTS_TO_LOCK : null,
                input.groupIds !== undefined ? SECURITY_GROUPS_LOCK : null,
            ]);
            const before = await tx.user.findUnique({ where: { id }, select: ADMIN_USER_SELECT });
            if (!before) throw userNotFound();
            await assertMayManage(tx, actor, before.role, null);
            // The security groups picked in the drawer, saved with the fields in this transaction (CRM-499).
            const saveGroups = () => (input.groupIds !== undefined ? applyUserGroups(tx, actor, id, input.groupIds) : Promise.resolve(false));

            // Names as shown (split from fullName when the stored parts are stale), so an edit of other fields keeps them.
            const shown = resolveNameParts(before);
            const sameText = (a: string | null | undefined, b: string | null | undefined) => (a?.trim() || null) === (b?.trim() || null);
            const namesChanged =
                (input.firstName !== undefined && !sameText(input.firstName, shown.firstName)) ||
                (input.lastName !== undefined && !sameText(input.lastName, shown.lastName));
            let names = { firstName: before.firstName, lastName: before.lastName, fullName: before.fullName };
            if (namesChanged) {
                const firstName = input.firstName !== undefined ? input.firstName : shown.firstName;
                const lastName = input.lastName !== undefined ? input.lastName : shown.lastName;
                if (!firstName?.trim()) throw fieldError('First Name is required.', StatusCodes.BAD_REQUEST, 'VALIDATION_ERROR', 'firstName');
                const fullName = joinFullName(firstName, lastName);
                assertFullNameFits(fullName, input.lastName !== undefined ? 'lastName' : 'firstName');
                names = { firstName, lastName, fullName };
            }

            const isGroupUser = input.isGroupUser ?? before.isGroupUser;
            const email = input.email !== undefined ? input.email : before.email;
            if (input.email !== undefined && email !== before.email) assertCompanyEmailAllowed(email, input.allowOtherDomain ?? false, companyDomains);
            // The address must be free when it changes, or when the user starts holding one (no longer a group login).
            const startsHolding = holdsAddress({ isActive: before.isActive, isGroupUser }) && (email !== before.email || before.isGroupUser);
            const emailChanges = email !== before.email;
            // A changed address also takes the user's calendar lock (with the address lock, as the People screen does), so
            // the change and the calendar enrolment reconcile after it serialize (P2-2b: the sync follows the address).
            await acquireLocks(tx, [emailChanges ? calendarConnectionUserLockKey(before.username) : null, email && startsHolding ? userEmailLockKey(email) : null]);
            if (email && startsHolding) await assertUserEmailFree(tx, email, id);

            const role = input.role !== undefined && input.role !== before.role ? await pickedRole(tx, input.role) : before.role;
            // The admin areas before and after a role change of an active user (security alerts, SEC-12).
            let grantChange: { before: AdminAreaGrant; after: AdminAreaGrant } | null = null;
            if (role !== before.role) {
                const grants = await assertMayManage(tx, actor, before.role, role, 'role');
                await assertAdminsKept(tx, actor, grants, before, { role, isActive: before.isActive }, 'role');
                if (before.isActive) grantChange = { before: grantIn(grants, before.role), after: grantIn(grants, role) };
            }

            let department = before.department;
            if (input.department !== undefined) department = input.department ? canonicalDepartment(input.department, await knownDepartments(tx)) : null;

            const reportsToId = input.reportsToId !== undefined ? input.reportsToId : before.reportsToId;
            // An unchanged manager is kept even if they were deactivated since (like an unchanged assignee).
            if (reportsToId !== null && reportsToId !== before.reportsToId) await assertManager(tx, id, reportsToId);

            const next = {
                ...names,
                email,
                role,
                department,
                jobTitle: input.jobTitle !== undefined ? input.jobTitle : before.jobTitle,
                reportsToId,
                phone: input.mobile !== undefined ? input.mobile : before.phone,
                officePhone: input.officePhone !== undefined ? input.officePhone : before.officePhone,
                isGroupUser,
                onLeave: input.onLeave ?? before.onLeave,
            };
            const changes = diffRecords(adminUserAuditSnapshot(before), adminUserAuditSnapshot({ ...before, ...next }));
            if (Object.keys(changes).length === 0) {
                const groupsChanged = await saveGroups();
                const row = groupsChanged ? await tx.user.findUniqueOrThrow({ where: { id }, select: ADMIN_USER_SELECT }) : before;
                return { row, changed: groupsChanged, roleChanged: false, grantChange: null };
            }

            // Only the columns that change: one this edit leaves alone is never written back from `before`, so a concurrent
            // write to it (the People screen's email, which doesn't take this user's lock) isn't reverted.
            const data = Object.fromEntries(Object.entries(next).filter(([key, value]) => value !== before[key as keyof typeof next])) as Partial<typeof next>;
            // A link already emailed went to the old address: it stops working (send a new one to the new address).
            if ('email' in data) await revokeOutstandingInvites(tx, id);
            let after = await tx.user.update({ where: { id }, data, select: ADMIN_USER_SELECT });
            await audit(tx, actor, id, 'UPDATE', changes);
            // Groups after the fields: the manage rule then checks the user's new role too.
            if (await saveGroups()) after = await tx.user.findUniqueOrThrow({ where: { id }, select: ADMIN_USER_SELECT });
            return { row: after, changed: true, roleChanged: 'role' in changes, grantChange };
        });

        if (outcome.grantChange) {
            const { before, after } = outcome.grantChange;
            void noteAdminGrants(actor.username, [adminGrantChange(outcome.row, before, after)], { via: 'user_role' });
        }
        if (outcome.changed) {
            await invalidateUserCaches();
            // Email or group-login changes move / start / stop the person's calendar sync (P2-2b).
            await reconcileUserQuietly(outcome.row.username, 'user_updated', { actor: actor.username });
        }
        const dto = toAdminUserDto(outcome.row, await emailRuleContext(), businessToday());
        if (!outcome.roleChanged || id === actor.id) return dto;
        return { ...dto, signedOutSessions: await sessionService.revokeAll(id) };
    },

    /**
     * Deactivates a user and signs out all their sessions. Their records, direct reports and username stay. 400
     * SELF_LOCKOUT for the acting admin, 400 LAST_ADMIN for the only active full admin. Already inactive: no change, no
     * audit entry (their sessions are still signed out).
     */
    async deactivate(actor: AuthUser, id: number): Promise<StatusChangeResult> {
        if (id === actor.id) {
            throw fieldError('You cannot deactivate your own account.', StatusCodes.BAD_REQUEST, 'SELF_LOCKOUT');
        }
        const changed = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [userLock(id), ADMIN_ROSTER_LOCK]);
            const before = await tx.user.findUnique({ where: { id }, select: { id: true, role: true, isActive: true } });
            if (!before) throw userNotFound();
            const grants = await assertMayManage(tx, actor, before.role, null);
            if (!before.isActive) return false;
            await assertAdminsKept(tx, actor, grants, before, { role: before.role, isActive: false });
            const deactivatedAt = new Date();
            await tx.user.update({ where: { id }, data: { isActive: false, deactivatedAt } });
            // Set-password links stop working too (they also check the account is active when used).
            await revokeOutstandingInvites(tx, id);
            await audit(tx, actor, id, 'STATUS_CHANGE', { isActive: { from: true, to: false } });
            return true;
        });
        // After the commit: tracked sessions end at once (authenticate checks Redis); while Redis can't answer, and for
        // untracked sessions, authenticate reads the account's status instead (accountStatus.ts).
        forgetAccountStatus(id);
        const signedOutSessions = await sessionService.revokeAll(id);
        if (changed) await invalidateUserCaches();
        const dto = await loadDto(id);
        // Calendar sync stops for a deactivated person (events already in their calendar stay).
        if (changed) await reconcileUserQuietly(dto.username, 'user_deactivated', { actor: actor.username });
        return { ...dto, signedOutSessions };
    },

    /**
     * Deletes a deactivated user for good (CRM-465). Only the account goes: their sign-in data (sessions, invites,
     * password history, photo, preferences, push subscriptions, group memberships) by cascade, and their bell
     * notifications, saved table filters and email-logging mailbox row. Records, audit entries and history keep the
     * username as text. The caller (leaverService.remove) has already checked they own no records. 400 SELF_LOCKOUT ·
     * 400 USER_ACTIVE (deactivate first) · 409 USER_HAS_REPORTS · 409 USER_HAS_CALENDAR · 403 as every Users write ·
     * 404.
     */
    async remove(actor: AuthUser, id: number): Promise<{ id: number; username: string }> {
        if (id === actor.id) {
            throw fieldError('You cannot delete your own account.', StatusCodes.BAD_REQUEST, 'SELF_LOCKOUT');
        }
        const removed = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [userLock(id), ADMIN_ROSTER_LOCK]);
            const before = await tx.user.findUnique({
                where: { id },
                select: { id: true, username: true, fullName: true, email: true, role: true, department: true, isActive: true, isGroupUser: true, createdAt: true },
            });
            if (!before) throw userNotFound();
            await assertMayManage(tx, actor, before.role, null);
            if (before.isActive) throw fieldError('Deactivate this user first.', StatusCodes.BAD_REQUEST, 'USER_ACTIVE');
            const reports = await tx.user.count({ where: { reportsToId: id } });
            if (reports > 0) {
                const who = reports === 1 ? '1 user reports' : `${reports} users report`;
                throw fieldError(`${who} to this user. Change their Reports To first.`, StatusCodes.CONFLICT, 'USER_HAS_REPORTS');
            }
            if (await tx.calendarConnection.findFirst({ where: { username: before.username }, select: { id: true } })) {
                throw fieldError('This user still has a calendar connected. Disconnect it first.', StatusCodes.CONFLICT, 'USER_HAS_CALENDAR');
            }
            await tx.notification.deleteMany({ where: { username: before.username } });
            await tx.tableFilter.deleteMany({ where: { username: before.username } });
            await tx.loggedEmailMailbox.deleteMany({ where: { username: before.username } });
            await tx.calendarSyncUser.deleteMany({ where: { username: before.username } });
            await tx.user.delete({ where: { id } });
            const { id: _id, ...snapshot } = before;
            await audit(tx, actor, id, 'DELETE', snapshot);
            return { id, username: before.username };
        });
        forgetAccountStatus(id);
        await sessionService.revokeAll(id);
        await invalidateUserCaches();
        return removed;
    },

    /**
     * Activates a user again. 409 DUPLICATE_RECORD (field `email`) when another active, non-group user took their
     * address meanwhile (clear or change it first). Already active: no change.
     */
    async activate(actor: AuthUser, id: number): Promise<StatusChangeResult> {
        const changed = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [userLock(id)]);
            const before = await tx.user.findUnique({ where: { id }, select: { isActive: true, isGroupUser: true, email: true, role: true } });
            if (!before) throw userNotFound();
            const grants = await assertMayManage(tx, actor, before.role, null);
            if (before.isActive) return null;
            const email = normalizeUserEmail(before.email);
            if (email && !before.isGroupUser) {
                await acquireLocks(tx, [userEmailLockKey(email)]);
                await assertUserEmailFree(tx, email, id);
            }
            await tx.user.update({ where: { id }, data: { isActive: true, deactivatedAt: null } });
            await audit(tx, actor, id, 'STATUS_CHANGE', { isActive: { from: false, to: true } });
            // An inactive user holds no admin access: activating one whose role holds areas grants them (SEC-12).
            return { adminGrant: grantIn(grants, before.role) };
        });
        if (changed) await invalidateUserCaches();
        const dto = await loadDto(id);
        if (changed) {
            void noteAdminGrants(actor.username, [{ username: dto.username, name: dto.fullName, role: dto.role, before: NO_ADMIN_AREAS, after: changed.adminGrant }], { via: 'user_activated' });
            await reconcileUserQuietly(dto.username, 'user_activated', { actor: actor.username });
        }
        return { ...dto, signedOutSessions: null };
    },

    /**
     * POST /:id/unlock ("Unlock account"): ends a lock after too many wrong passwords (auth/accountLockout.ts) and
     * starts the count of wrong passwords again, so the user can sign in at once. Audited as ACCOUNT_UNLOCKED (with the
     * lock it ended). Nothing to clear: no change, `unlocked: false`. 403 SUPER_ADMIN_ONLY · 404.
     */
    async unlock(actor: AuthUser, id: number): Promise<UnlockResult> {
        const unlocked = await runInTransaction(async (tx) => {
            await acquireLocks(tx, [userLock(id)]);
            const now = new Date();
            const before = await tx.user.findUnique({ where: { id }, select: { role: true, failedLoginCount: true, lockedUntil: true } });
            if (!before) throw userNotFound();
            await assertMayManage(tx, actor, before.role, null);
            if (!hasLockoutState(before, now)) return false;
            const wasLocked = isLocked(before.lockedUntil, now);
            await tx.user.update({ where: { id }, data: LOCKOUT_CLEARED });
            await auditService.record(tx, {
                entityType: 'User',
                entityId: String(id),
                action: 'ACCOUNT_UNLOCKED',
                changedBy: actor.username,
                changes: {
                    wasLocked,
                    lockedUntil: wasLocked ? before.lockedUntil?.toISOString() ?? null : null,
                    failedAttempts: before.failedLoginCount,
                },
            });
            return true;
        });
        return { ...(await loadDto(id)), unlocked };
    },

    /**
     * POST /:id/send-invite: emails the user a new one-time set-password link (72 h) and stops their older links. An
     * Invited user gets the invite again ("Resend invite"); an active account gets a password reset link (their current
     * password keeps working until they use it). Audited as INVITE_SENT.
     * 400 for the acting admin's own account (use My Profile) · 400 USER_INACTIVE · 400 NO_EMAIL (field `email`) · 403
     * SUPER_ADMIN_ONLY · 404 · 502 INVITE_EMAIL_FAILED / 503 MAIL_DISABLED with the reason (nothing changes then).
     */
    async sendInvite(actor: AuthUser, id: number): Promise<SendInviteResult> {
        if (id === actor.id) throw HttpError.badRequest('Change your own password from My Profile › Security.');
        const target = await prisma.user.findUnique({
            where: { id },
            select: { id: true, username: true, email: true, firstName: true, fullName: true, role: true, isActive: true, invitePending: true },
        });
        if (!target) throw userNotFound();
        await assertMayManage(prisma, actor, target.role, null);
        if (!target.isActive) throw fieldError('Activate this user first: a deactivated account can’t set a password.', StatusCodes.BAD_REQUEST, 'USER_INACTIVE');
        const email = normalizeUserEmail(target.email);
        if (!email) throw fieldError('Add a work email first: the link is sent there.', StatusCodes.BAD_REQUEST, 'NO_EMAIL', 'email');

        const purpose: InvitePurpose = target.invitePending ? 'invite' : 'reset';
        const outcome = await inviteService.send(actor, { ...target, email }, purpose);
        if (outcome.status !== 'sent') throw inviteEmailError(outcome);
        return { user: await loadDto(id), purpose, sentTo: outcome.sentTo, expiresAt: outcome.expiresAt };
    },
};
