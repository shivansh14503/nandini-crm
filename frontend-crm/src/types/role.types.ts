/**
 * Admin › Roles (`/api/admin/roles`, roles with the admin panel only). Mirrors backend-crm/src/modules/roles (route
 * header comment = source of truth).
 */
import type { AdminAreaKey } from '../config/adminPages';
import type { RoleAccess } from '../utils/roleAccess';
import type { RolePermissions } from '../utils/permissions';

/** Whose activity a role sees in Pulse: everyone's, that of the people who report to them, or nobody's. */
export const PULSE_VIEWS = ['all', 'team', 'none'] as const;
export type PulseView = (typeof PULSE_VIEWS)[number];

export interface PulseRights {
    view: PulseView;
    /** May export what it sees. */
    export: boolean;
    /** Sees where those people are, and may ping them (CRM-728). */
    location: boolean;
}

export interface RoleDto {
    id: number;
    name: string;
    description: string | null;
    /** Opens the admin panel: holds at least one admin area. */
    adminPanel: boolean;
    /** The admin areas the role holds (SEC-10); every area when `fullAdmin`, none without the admin panel. */
    adminAreas: AdminAreaKey[];
    /** Full admin: every admin area, including areas added later. */
    fullAdmin: boolean;
    /** Super Admin: full access, can't be edited, renamed or deleted. */
    isSystem: boolean;
    permissions: RolePermissions;
    /** Most rows one list export may hold for the role (DAT-05); null = only the system limit (10,000). */
    exportRowLimit?: number | null;
    pulse: PulseRights;
    access: RoleAccess;
    /** Active users with the role. */
    userCount: number;
    inactiveUserCount: number;
    createdAt: string;
    createdBy: string | null;
    updatedAt: string;
    updatedBy: string | null;
}

export interface RolePayload {
    name: string;
    description: string | null;
    /** The admin areas the role gets: null = full admin (every area, including new ones), [] = no admin access. */
    adminAreas: AdminAreaKey[] | null;
    permissions: RolePermissions;
    /** Most rows one list export may hold (DAT-05); null = only the system limit. */
    exportRowLimit?: number | null;
    pulse: PulseRights;
}

export interface DeleteRoleResult {
    id: number;
    movedUsers: number;
}
