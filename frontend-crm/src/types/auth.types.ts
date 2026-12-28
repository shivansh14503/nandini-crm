import type { AdminAreaKey } from '@/config/adminPages';
import type { RolePermissions } from '@/utils/permissions';
import type { PulseRights } from './role.types';

export interface User {
    id: number;
    username: string;
    role: string;
    /** `trim(firstName + ' ' + lastName)`; '' for accounts that never had a name. Read from the DB by /api/auth/me. */
    fullName?: string;
    firstName?: string | null;
    lastName?: string | null;
    /** Relative URL of the profile photo (`/api/user-photos/<id>`), or null when there is none. */
    photoUrl?: string | null;
    /** What the user's role allows (Admin › Roles). Read with `usePermissions`; the API enforces the same rules. */
    access?: UserAccess;
    /**
     * Set while an admin is signed in as this user ("Sign in as", SEC-11c): the admin behind the session. Everything
     * is done as this user and recorded under the admin's name too. Null (or missing on older servers) otherwise.
     */
    impersonator?: Impersonator | null;
}

/** The admin behind a "Sign in as" session (GET /api/auth/me `impersonator`). */
export interface Impersonator {
    id: number;
    username: string;
    /** Full name, else the username. */
    name: string;
}

export interface UserAccess {
    /** Opens the admin panel: the role holds at least one admin area. */
    adminPanel: boolean;
    /**
     * The admin areas the role holds (SEC-10; every area for a full admin). Missing from older servers: then
     * `adminPanel` means every area. Read it through `hasAdminArea` / `adminAreasOf` (utils/adminRoles).
     */
    adminAreas?: AdminAreaKey[];
    /** Full admin: every admin area, including areas added later. Missing from older servers (see `adminAreas`). */
    fullAdmin?: boolean;
    /** Super Admin (manages Super Admin users). */
    superAdmin: boolean;
    permissions: RolePermissions;
    /** Whose activity they see in Pulse. */
    pulse?: PulseRights;
    /** There are people below them whose Employee 360 they open (CRM-746). Missing from older servers. */
    employees?: boolean;
    /**
     * Usernames a "Group" level covers (Admin › Security Groups): everyone who shares a security group with the user,
     * themselves included. Missing from older servers (then Group works like Own).
     */
    teammates?: string[];
}

export interface LoginPayload {
    username: string;
    password: string;
}

export interface ChangePasswordPayload {
    currentPassword: string;
    newPassword: string;
}

export interface ChangePasswordResult {
    passwordChangedAt: string;
    /** How many of the user's other sessions were signed out; null when they could not be (sign them out again). */
    signedOutSessions: number | null;
}

/** What an emailed set-password link is for: a new user's invite, or an admin-sent password reset. */
/** `expired`: the short link sign-in hands out when the password has expired (SEC-01). */
export type SetPasswordLinkPurpose = 'invite' | 'reset' | 'expired';

/** POST /api/auth/invite/verify: who the link is for. */
export interface SetPasswordLinkInfo {
    username: string;
    /** First name, else the username. */
    name: string;
    purpose: SetPasswordLinkPurpose;
    expiresAt: string;
}

export interface AcceptSetPasswordLinkPayload {
    token: string;
    newPassword: string;
}

export interface AuthState {
    user: User | null;
    loading: boolean;
    isAuthenticated: boolean;
}
