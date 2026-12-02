import { z } from 'zod';
import { logger } from '../../config/logger.js';
import type { TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { holdsAdminArea } from '../roles/adminAreas.js';
import { adminGrantOf } from '../roles/roleDefaults.js';
import { currentRoleOf, ensureFresh, isLoaded, reportsOf, resolveRole, teammatesOf } from '../roles/roleRegistry.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import {
    ASSIGN_TO_OPTIONS,
    assigneeNotAllowedMessage,
    DEFAULT_ASSIGNMENT_POLICY,
    mayAssign,
    scopeFor,
    type AssignmentPolicy,
    type AssignScope,
} from './assignmentRules.js';

export * from './assignmentRules.js';

/**
 * The company's assignment rules (admin plan SEC-07; Admin › Assignment rules): a company setting of
 * the settings registry. Enforced on every Assigned To a person chooses (shared/accessControl.ts `assertAssigneeValid`)
 * and applied to the user list the pickers read (`GET /api/lookups/users` marks who is `assignable` / `listed`).
 */

export const assignmentPolicySchema = z.object({
    assignTo: z.enum(ASSIGN_TO_OPTIONS, { error: 'Choose who people can assign records to.' }),
    pickersMyGroupsOnly: z.boolean({ error: 'Choose whether pickers list only people in the same security groups.' }),
}) satisfies z.ZodType<AssignmentPolicy>;

export const ASSIGNMENT_POLICY_SETTING = defineSetting<AssignmentPolicy>({
    key: 'security.assignmentRules',
    area: 'users',
    label: 'Assignment rules',
    schema: assignmentPolicySchema,
    defaultValue: () => ({ ...DEFAULT_ASSIGNMENT_POLICY }),
});

/**
 * The rules in force, for display only (the pickers' `assignable` / `listed` flags): when they can't be read nobody
 * is limited there, and the server check (`loadAssignScope`) still refuses a write it can't verify.
 */
export async function loadAssignmentPolicy(): Promise<AssignmentPolicy> {
    try {
        return await settingsService.read(ASSIGNMENT_POLICY_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Assignment rules could not be read; the pickers list everyone');
        return { ...DEFAULT_ASSIGNMENT_POLICY };
    }
}

export interface AssignScopeOptions {
    /**
     * The write's transaction: the rules are read on it (a cache miss takes no second connection while its locks are
     * held) and the roles / groups / Reports to snapshot isn't re-read (`authenticate` refreshed it for this request).
     */
    db?: TransactionClient;
    /** For display (the pickers): when the rules can't be read nobody is limited. Otherwise the read error is thrown. */
    lenient?: boolean;
}

/**
 * What `actor` may assign and which users their pickers list. Fails closed: when the rules can't be read it throws
 * (the write rolls back and can be retried) rather than letting an assignment through unchecked, unless `lenient`.
 * Outside a transaction it refreshes the roles / groups / Reports to snapshot first (`ensureFresh`), so a background
 * job (an import) gets the same answer as a request, with the person's current role.
 */
export async function loadAssignScope(actor: Pick<AuthUser, 'username' | 'role'> & { id?: number }, options: AssignScopeOptions = {}): Promise<AssignScope> {
    const policy = options.lenient ? await loadAssignmentPolicy() : await settingsService.read(ASSIGNMENT_POLICY_SETTING, options.db);
    if (policy.assignTo === 'anyone' && !policy.pickersMyGroupsOnly) return scopeFor({ username: actor.username, isAdmin: true, teammates: [], reports: [] }, policy);
    if (!options.db || !isLoaded()) await ensureFresh();
    // Holders of the Users and security admin area (who set these rules) are never limited (SEC-10); other areas are.
    const role = resolveRole(actor.id === undefined ? actor.role : currentRoleOf(actor.id, actor.role));
    return scopeFor(
        { username: actor.username, isAdmin: holdsAdminArea(adminGrantOf(role), 'users'), teammates: teammatesOf(actor.username), reports: reportsOf(actor.username) },
        policy,
    );
}

/** 400 ASSIGNEE_NOT_ALLOWED on `path` when the scope doesn't allow `username`. */
export function assertMayAssign(scope: AssignScope, username: string, path: string): void {
    if (mayAssign(scope, username)) return;
    throw new HttpError(assigneeNotAllowedMessage(scope.assignTo), 400, {
        code: 'ASSIGNEE_NOT_ALLOWED',
        errors: [{ message: assigneeNotAllowedMessage(scope.assignTo), path: [path] }],
    });
}
