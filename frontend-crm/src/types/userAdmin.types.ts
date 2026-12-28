import type { SetPasswordLinkPurpose } from './auth.types';

/**
 * Admin › Users (`/api/admin/users`, admin roles only). Mirrors backend-crm/src/modules/user-admin (route header
 * comment = source of truth).
 */
import type { RoleAccess } from '../utils/roleAccess';
import type { UserEmailIssue } from './integration.types';
import type { AdminAreaKey } from '../config/adminPages';
import type { PulseRights } from './role.types';
import type { MassActionDto } from './massActions.types';
import type { AuditListItem } from '../services/auditAdmin.service';

export type { RoleAccess };

export const USER_STATUS_FILTERS = ['active', 'inactive', 'all'] as const;
export type UserStatusFilter = (typeof USER_STATUS_FILTERS)[number];

/** Longest job title (`Users.jobTitle` is NVARCHAR(100)). */
export const JOB_TITLE_MAX_LENGTH = 100;
/** Longest department name (`Users.department` is NVARCHAR(50)). */
export const DEPARTMENT_MAX_LENGTH = 50;

export interface AdminUserRef {
    id: number;
    name: string;
    /** False when the manager was deactivated since (shown as inactive). */
    isActive: boolean;
}

/** One user as Admin › Users shows it. */
export interface AdminUserDto {
    id: number;
    /** Set once at creation; never changes (records store it as owner). */
    username: string;
    fullName: string;
    firstName: string | null;
    lastName: string | null;
    email: string | null;
    role: string;
    /** The role's access summary (admin panel, every record, own records, or a custom mix; Admin › Roles). */
    roleAccess: RoleAccess;
    department: string | null;
    jobTitle: string | null;
    reportsTo: AdminUserRef | null;
    /** Active people who report to this user. */
    directReportsCount: number;
    /** E.164. */
    mobile: string | null;
    officePhone: string | null;
    /** Relative URL (`/api/user-photos/<id>`), or null. */
    photoUrl: string | null;
    isActive: boolean;
    isGroupUser: boolean;
    onLeave: boolean;
    /** The user's own out-of-office range (My Profile, inclusive `YYYY-MM-DD` days); null when unset or ended. Admins only see it. */
    outOfOffice: { from: string; to: string; message: string | null } | null;
    /** "Invited": added, but hasn't set a password from the emailed link yet (can't sign in until then). */
    invitePending: boolean;
    /** The newest emailed set-password link still outstanding (it may have expired); null when none. */
    invite: AdminUserInvite | null;
    lastLoginAt: string | null;
    passwordChangedAt: string | null;
    /** "Locked" after too many wrong passwords: sign-in refused until then. null when not locked. */
    lockedUntil: string | null;
    /** Wrong passwords in the current run (0 after a sign-in, a lock or an unlock). */
    failedLoginCount: number;
    createdAt: string;
    createdBy: string | null;
    deactivatedAt: string | null;
    emailIssue: UserEmailIssue | null;
    /** Security groups the user is a member of (Admin › Security Groups), by name; archived ones have `isActive: false`. */
    securityGroups: AdminUserGroupRef[];
}

/** A security group on the user (SEC-11a). `isActive: false` = archived: kept, grants nothing. */
export interface AdminUserGroupRef {
    id: number;
    name: string;
    isActive: boolean;
}

export interface AdminUserListParams {
    search?: string;
    status?: UserStatusFilter;
    role?: string;
    department?: string;
    /** 1-based. */
    page?: number;
    /** ≤ 100. */
    pageSize?: number;
}

export interface AdminUserListResponse {
    success: boolean;
    data: AdminUserDto[];
    meta: { total: number; page: number; pageSize: number };
}

export interface AdminRoleOption {
    /** Admin › Roles id. */
    id: number;
    name: string;
    access: RoleAccess;
    /** Opens the admin panel. */
    adminPanel?: boolean;
    /** The admin areas the role holds (SEC-10; every area for a full admin). */
    adminAreas?: AdminAreaKey[];
    /** Full admin: every admin area, including areas added later. */
    fullAdmin?: boolean;
    /** Whose activity it sees in Pulse. */
    pulse?: PulseRights;
    /** Sees every record. */
    allRecords?: boolean;
    /** Active users with this role. */
    userCount: number;
    /** Inactive users with this role. */
    inactiveUserCount: number;
}

export interface AdminDepartmentOption {
    name: string;
    userCount: number;
}

/** Active, non-group users who can be picked as a manager. */
export interface AdminManagerOption {
    id: number;
    name: string;
    username: string;
    photoUrl?: string | null;
}

/** GET /api/admin/users/meta: what the filters and the user form offer. */
export interface AdminUsersMeta {
    roles: AdminRoleOption[];
    departments: AdminDepartmentOption[];
    managers: AdminManagerOption[];
    companyDomains: string[];
}

/** POST /api/admin/users. Without `password` the API generates a temporary one. */
export interface CreateAdminUserPayload {
    username: string;
    firstName: string;
    lastName?: string;
    /** Required: the invite to set a password is emailed here. */
    email: string;
    allowOtherDomain?: boolean;
    role: string;
    department?: string;
    jobTitle?: string;
    reportsToId?: number | null;
    mobile?: string;
    officePhone?: string;
    isGroupUser?: boolean;
    /** Security groups to put the new user in, saved with the user (CRM-499). */
    groupIds?: number[];
}

/** PATCH /api/admin/users/:id: only the keys that changed; '' (or null) clears an optional field. */
export interface UpdateAdminUserPayload {
    firstName?: string;
    lastName?: string;
    email?: string;
    allowOtherDomain?: boolean;
    role?: string;
    department?: string;
    jobTitle?: string;
    reportsToId?: number | null;
    mobile?: string;
    officePhone?: string;
    isGroupUser?: boolean;
    onLeave?: boolean;
    /** The user's whole list of security groups, saved with the other fields (CRM-499). Left out: unchanged. */
    groupIds?: number[];
}

/** PATCH /:id answer: a role change signs the user out (so the new role applies) and says how many sessions ended. */
export type AdminUserUpdateResult = AdminUserDto & {
    signedOutSessions?: number | null;
};

export interface AdminUserInvite {
    purpose: SetPasswordLinkPurpose;
    sentAt: string;
    expiresAt: string;
    /** Past `expiresAt`: the link no longer works. */
    expired: boolean;
}

/** The invite email sent when a user is added. The user is added even when it failed (`error` says why). */
export type InviteEmailOutcome =
    | { status: 'sent'; purpose: SetPasswordLinkPurpose; sentTo: string; expiresAt: string }
    | { status: 'failed' | 'mail_disabled'; purpose: SetPasswordLinkPurpose; sentTo: string; error: string };

export interface CreateAdminUserResult {
    user: AdminUserDto;
    invite: InviteEmailOutcome;
}

/** POST /:id/deactivate and /:id/activate. */
export type AdminUserStatusResult = AdminUserDto & {
    /** Sessions signed out by a deactivation; null when they could not be counted (Redis down). */
    signedOutSessions?: number | null;
};

/** POST /:id/unlock ("Unlock account"): `unlocked` is false when there was nothing to clear. */
export type AdminUserUnlockResult = AdminUserDto & { unlocked: boolean };

/** POST /:id/send-invite: the invite again (Invited user) or a password reset link (active account). */
export interface SendInviteResult {
    user: AdminUserDto;
    purpose: SetPasswordLinkPurpose;
    sentTo: string;
    expiresAt: string;
}

// ─── Leaver record transfer (SEC-11a) ─────────────────────────────────────────

/** Modules whose records a leaver transfer moves, in the order the run moves them (products have no owner; documents follow their opportunity). */
export const LEAVER_MODULES = [
    'leads',
    'opportunities',
    'quotations',
    'contracts',
    'tickets',
    'organizations',
    'contacts',
    'referrals',
    'activities',
] as const;
export type LeaverModule = (typeof LEAVER_MODULES)[number];

/** open = not closed, won, lost, expired, resolved or completed; all = every record they own. */
export type LeaverScope = 'open' | 'all';

/** One module of GET /:id/records. */
export interface UserRecordsModule {
    module: LeaverModule;
    /** "Leads", "Opportunities" (heading). */
    label: string;
    /** "leads", "opportunities" (in a sentence). */
    plural: string;
    all: number;
    open: number;
    /** activities only: recurring series they own that still create occurrences (moved with the activities). */
    series?: number;
    /** False when the admin lacks edit rights on the module (`reason` says so) or it has no records (`reason` null). */
    canTransfer: boolean;
    reason: string | null;
}

/** GET /api/admin/users/:id/records: what the user owns, per module, and the latest transfer of their records. */
export interface UserRecordsDto {
    userId: number;
    username: string;
    fullName: string;
    isActive: boolean;
    modules: UserRecordsModule[];
    latestTransfer: MassActionDto | null;
}

/** A user named in the details (who added or deactivated them); `id` null when no user has that username any more. */
export interface UserDetailsRef {
    username: string;
    name: string;
    id: number | null;
}

/** GET /:id/details (CRM-497): Admin › Users › Details, read-only. */
export interface UserDetailsDto {
    user: AdminUserDto;
    createdBy: UserDetailsRef | null;
    /** Who deactivated them and when; null while active. */
    deactivated: { at: string; by: UserDetailsRef | null } | null;
    /** Their newest audit entry; null when none. */
    lastActivity: { at: string; label: string } | null;
    signIns: { days: number; succeeded: number; failed: number };
    /** Signed-in sessions now; null when they can't be read. */
    activeSessions: number | null;
    directReports: { id: number; name: string; isActive: boolean }[];
    records: { total: number; open: number; modules: { module: string; label: string; all: number; open: number; series?: number }[] };
    latestTransfer: MassActionDto | null;
    /** Changes made to the user (newest first, up to 15). */
    changesToUser: AuditListItem[];
    /** What they did (newest first, up to 15). */
    activity: AuditListItem[];
}

/** POST /:id/transfer (and `transfer` of POST /:id/deactivate): the new owner (username) per module; a module left out keeps its owner. */
export interface LeaverTransferBody {
    scope: LeaverScope;
    owners: Partial<Record<LeaverModule, string>>;
}

/** POST /:id/deactivate with a transfer: the run started, or why it didn't (the user is deactivated either way). */
export type DeactivateResult = AdminUserStatusResult & {
    transfer: MassActionDto | null;
    transferError: { code: string; message: string } | null;
};

// ─── Bulk add from a sheet (SEC-11b) ──────────────────────────────────────────

/** Most rows one file may hold (`MAX_USER_IMPORT_ROWS`): the check and the whole add take at most this many. */
export const MAX_USER_IMPORT_ROWS = 200;
/** Rows sent per add request: each user costs a password hash and an emailed invite, so requests stay short. */
export const USER_IMPORT_CHUNK_SIZE = 5;
/**
 * How long the dialog waits for one add request. Longer than the app's 30 s default: each new user is emailed an invite
 * while the request runs, and a slow mail server can take ~20 s per step (the server stops sending invites after 15 s,
 * but one already started runs to its end). A batch whose answer is lost anyway can be sent again with the same
 * `importId`: rows it already added come back as added, never twice.
 */
export const USER_IMPORT_COMMIT_TIMEOUT_MS = 120_000;
/** Longest cell the API accepts in an imported row. */
export const USER_IMPORT_CELL_MAX_LENGTH = 200;

/** The sheet's cells of one row, by column (blank cells left out). Reports To names a username, email or full name. */
export interface UserImportRowValues {
    firstName?: string;
    lastName?: string;
    email?: string;
    username?: string;
    role?: string;
    department?: string;
    jobTitle?: string;
    reportsTo?: string;
    mobile?: string;
    officePhone?: string;
    /** Yes / No / True / False / 1 / 0; blank = No. */
    isGroupUser?: string;
}

export interface UserImportRow {
    /** The row's line in the file (the header is line 1). */
    rowNumber: number;
    values: UserImportRowValues;
}

/** POST /api/admin/users/import. `dryRun` checks the rows without saving; an add sends at most 10 rows per request. */
export interface UserImportBody {
    rows: UserImportRow[];
    /** The role of rows whose Role cell is blank. */
    defaultRole?: string;
    /** Every row may use an email outside the company domains (the user form's checkbox). */
    allowOtherDomain?: boolean;
    fileName?: string;
    /**
     * Groups the requests of one import in the audit log, and makes an add safe to send again: a row this import
     * already added (same `rowNumber`) comes back as `created` with its user instead of being added twice.
     */
    importId?: string;
    dryRun: boolean;
}

/** ready / error in a check; created / failed in an add. */
export type UserImportOutcome = 'ready' | 'created' | 'error' | 'failed';

export interface UserImportRowResult {
    rowNumber: number;
    outcome: UserImportOutcome;
    /** Given, or made from the name when the cell is blank. */
    username: string | null;
    fullName: string | null;
    email: string | null;
    /** The role as Admin › Roles spells it. */
    role: string | null;
    department: string | null;
    /** `id` null = a person added by an earlier row of the same file. */
    reportsTo: { id: number | null; name: string } | null;
    isGroupUser: boolean;
    errors: { field: string; message: string }[];
    /** Added users only. */
    userId?: number;
    /** Added users only: the invite email (the user is added even when it failed). */
    invite?: { status: 'sent' | 'failed' | 'mail_disabled'; error: string | null };
}

/** A check (`dryRun: true`): nothing saved. */
export interface UserImportCheck {
    dryRun: true;
    total: number;
    ready: number;
    errors: number;
    rows: UserImportRowResult[];
}

/** An add (`dryRun: false`) of one batch of rows. */
export interface UserImportCommit {
    dryRun: false;
    total: number;
    created: number;
    failed: number;
    rows: UserImportRowResult[];
}
