import { APPROVAL_USER } from '../audit/auditUsers.js';
import type { MassModuleKey } from '../mass-actions/massAction.modules.js';

/**
 * Approvals (admin plan AUT-03, Jira CRM-419): the modules, step kinds, statuses and limits. Free of database imports,
 * so the pure core and its tests can read it.
 */

/** Modules whose records can need approval (each one's service refuses changes while a request is pending). */
export const APPROVAL_MODULES = ['leads', 'contacts', 'organizations', 'opportunities', 'quotations', 'contracts', 'tickets', 'referrals'] as const satisfies readonly MassModuleKey[];
export type ApprovalModule = (typeof APPROVAL_MODULES)[number];

export const isApprovalModule = (module: string): module is ApprovalModule => (APPROVAL_MODULES as readonly string[]).includes(module);

/** Who a step asks: the requester's manager (Reports to), named people, everyone of a role, or a security group's members. */
export const STEP_TYPES = ['manager', 'users', 'roles', 'groups'] as const;
export type StepType = (typeof STEP_TYPES)[number];

/** `any`: the first approval passes the step. `all`: everyone asked must approve. One rejection always rejects. */
export const STEP_MODES = ['any', 'all'] as const;
export type StepMode = (typeof STEP_MODES)[number];

export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'recalled', 'cancelled'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const TASK_STATUSES = ['waiting', 'approved', 'rejected', 'closed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_SOURCES = ['step', 'fallback', 'escalation'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

export const MAX_PROCESSES_PER_MODULE = 50;
export const MAX_STEPS = 5;
export const MAX_STEP_USERS = 20;
export const MAX_STEP_ROLES = 10;
export const MAX_STEP_GROUPS = 10;
/** People one step asks at most (a role or group with more members asks the first ones by name). */
export const MAX_STEP_APPROVERS = 50;
/** Reminder and escalation spans, in business hours. */
export const MAX_WAIT_HOURS = 500;
/** Pending requests one sweep looks at. */
export const SWEEP_BATCH = 500;

/** Notification entity module of an approval request: opens the Approvals page on it. */
export const APPROVALS_ENTITY_MODULE = 'approvals';
export const APPROVALS_PAGE = '/approvals';

export { APPROVAL_USER };
