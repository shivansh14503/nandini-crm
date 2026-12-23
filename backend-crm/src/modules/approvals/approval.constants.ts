import { APPROVAL_USER } from '../audit/auditUsers.js';
import type { AuditEntityType } from '../../services/auditCatalog.js';
import type { WorkflowModule } from '../workflows/workflow.constants.js';

/**
 * Approvals (admin plan AUT-03, Jira CRM-419): the modules, step kinds, statuses and limits. Free of database imports,
 * so the pure core and its tests can read it.
 */

/**
 * Modules whose records can need approval (each one's service refuses changes while a request is pending): the
 * workflow modules, so sub-opportunities, development projects, activities and products too (CRM-655).
 */
export const APPROVAL_MODULES = [
    'leads',
    'contacts',
    'organizations',
    'opportunities',
    'sub-opportunities',
    'quotations',
    'contracts',
    'tickets',
    'referrals',
    'development-projects',
    'activities',
    'products',
] as const satisfies readonly WorkflowModule[];
export type ApprovalModule = (typeof APPROVAL_MODULES)[number];

/** The audit entity type of each module's records (their history gets the Approval Status changes). */
export const APPROVAL_ENTITY_TYPES: Readonly<Record<ApprovalModule, AuditEntityType>> = {
    leads: 'Lead',
    contacts: 'Contact',
    organizations: 'Organization',
    opportunities: 'Opportunity',
    'sub-opportunities': 'SubOpportunity',
    quotations: 'Quotation',
    contracts: 'Contract',
    tickets: 'Ticket',
    referrals: 'Referral',
    'development-projects': 'DevelopmentProject',
    activities: 'Activity',
    products: 'Product',
};

export const isApprovalModule = (module: string): module is ApprovalModule => (APPROVAL_MODULES as readonly string[]).includes(module);

/**
 * How a step that asks several people passes (CRM-650). `any` (OR): the first approval from any of them passes the
 * step. `all` (AND): everyone asked must approve. One rejection always rejects. A step may mix the requester's manager,
 * named people, roles and security groups: they are all asked at once.
 */
export const STEP_MODES = ['any', 'all'] as const;
export type StepMode = (typeof STEP_MODES)[number];

/**
 * What a step that finds nobody to ask (and no fallback approver) does (CRM-651). `admins`: the people who hold the
 * Automation admin area are asked instead. `skip`: the step is passed over, shown as skipped. A request that still
 * finds nobody is rejected, never approved quietly.
 */
export const WHEN_NOBODY = ['admins', 'skip'] as const;
export type WhenNobody = (typeof WHEN_NOBODY)[number];

export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'recalled', 'cancelled'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export const TASK_STATUSES = ['waiting', 'approved', 'rejected', 'closed'] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

/** Who put the task there: the step itself, the fallback approver, the Automation admins (nobody else to ask), or escalation. */
export const TASK_SOURCES = ['step', 'fallback', 'admins', 'escalation'] as const;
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

/**
 * A record's Approval Status (CRM-652), kept by the engine in `ApprovalStatus` and shown, filtered, reported and tested
 * by workflows under the record field `approvalStatus`. No row (empty): no approval applies to the record. The values
 * are the words people see, so a workflow's "changed to Approved" reads the same as the record's history.
 */
export const APPROVAL_STATUS_FIELD = 'approvalStatus';
export const APPROVAL_STATUS_LABEL = 'Approval Status';
export const APPROVAL_STATUS_VALUES = ['Needs Approval', 'Waiting for Approval', 'Approved', 'Rejected', 'Recalled'] as const;
export type ApprovalStatusValue = (typeof APPROVAL_STATUS_VALUES)[number];

/**
 * What a record that isn't approved (needs approval, waiting, rejected or recalled) can't do until it is (CRM-653,
 * CRM-654). Each process picks from its module's list; all of them by default. An opportunity is held only from closing
 * as won: before that it works like any other (CRM-684).
 *   pdf         download or print the record's PDF
 *   email       email the record to the customer
 *   convert     convert the lead
 *   closedWon   close the opportunity / sub-opportunity as Closed Won
 *   quoteStage  move the quotation's Quote Stage on to Negotiation or Confirmed (its opportunity's stage change waits)
 */
export const HOLD_ACTIONS = ['pdf', 'email', 'convert', 'closedWon', 'quoteStage'] as const;
export type HoldAction = (typeof HOLD_ACTIONS)[number];

export const MODULE_HOLDS: Readonly<Record<ApprovalModule, readonly HoldAction[]>> = {
    leads: ['pdf', 'email', 'convert'],
    contacts: ['pdf', 'email'],
    organizations: ['pdf'],
    opportunities: ['closedWon'],
    'sub-opportunities': ['closedWon'],
    quotations: ['pdf', 'email', 'quoteStage'],
    contracts: ['pdf'],
    tickets: ['pdf', 'email'],
    referrals: [],
    'development-projects': ['pdf'],
    activities: [],
    products: [],
};
