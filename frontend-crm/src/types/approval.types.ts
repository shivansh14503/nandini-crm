import type { ConditionField, ConditionGroup } from '@/lib/conditions/conditions';

/**
 * Approvals (AUT-03, Jira CRM-419). Mirrors backend modules/approvals (approval.constants.ts, approval.core.ts,
 * approval.service.ts).
 */

export const APPROVALS_SETTING_KEY = 'automation.approvals';

export interface ApprovalSettings {
    enabled: boolean;
}

/** Modules whose records can need approval. */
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
] as const;
export type ApprovalModule = (typeof APPROVAL_MODULES)[number];

export const isApprovalModule = (module: string): module is ApprovalModule => (APPROVAL_MODULES as readonly string[]).includes(module);

/** How a step that asks several people passes: `any` (OR) on the first approval, `all` (AND) once everyone approved. */
export const STEP_MODES = ['any', 'all'] as const;
export type StepMode = (typeof STEP_MODES)[number];

/** A step that finds nobody to ask (and no fallback approver): ask the Automation admins, or skip it (CRM-651). */
export const WHEN_NOBODY = ['admins', 'skip'] as const;
export type WhenNobody = (typeof WHEN_NOBODY)[number];

export const REQUEST_STATUSES = ['pending', 'approved', 'rejected', 'recalled', 'cancelled'] as const;
export type RequestStatus = (typeof REQUEST_STATUSES)[number];

export type TaskStatus = 'waiting' | 'approved' | 'rejected' | 'closed';
export const TASK_SOURCES = ['step', 'fallback', 'admins', 'escalation'] as const;
export type TaskSource = (typeof TASK_SOURCES)[number];

/**
 * A record's Approval Status (CRM-652): filters, report groups and workflow conditions use the field `approvalStatus`.
 * Empty: no approval applies to the record.
 */
export const APPROVAL_STATUS_FIELD = 'approvalStatus';
export const APPROVAL_STATUS_LABEL = 'Approval Status';
export const APPROVAL_STATUS_VALUES = ['Needs Approval', 'Waiting for Approval', 'Approved', 'Rejected', 'Recalled'] as const;

/** What a record that isn't approved can't do until it is (CRM-653, CRM-654); each process picks from its module's list. */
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

export const MAX_STEPS = 5;
export const MAX_STEP_USERS = 20;
export const MAX_STEP_ROLES = 10;
export const MAX_STEP_GROUPS = 10;
export const MAX_WAIT_HOURS = 500;

/** One step: everyone it names is asked at once; any mix of the manager, people, roles and groups (CRM-650). */
export interface ApprovalStep {
    /** The requester's manager (Reports To). */
    manager: boolean;
    users: string[];
    roleIds: number[];
    groupIds: number[];
    mode: StepMode;
}

export interface ApprovalProcessInput {
    name: string;
    description: string | null;
    isActive: boolean;
    conditions: ConditionGroup;
    steps: ApprovalStep[];
    /** Business hours; null: never. */
    reminderHours: number | null;
    escalateHours: number | null;
    /** Username; null: each waiting approver's manager. */
    escalateTo: string | null;
    /** Username asked when a step finds nobody; null: `whenNobody` decides. */
    fallbackApprover: string | null;
    whenNobody: WhenNobody;
    /** A full admin who reports to nobody needs no approval (CRM-699). */
    exemptAdmins: boolean;
    /** What a record this process applies to can't do until it is approved: some of MODULE_HOLDS of its module. */
    holds: HoldAction[];
}

export interface ApprovalProcess extends ApprovalProcessInput {
    id: string;
    module: ApprovalModule;
    sortOrder: number;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
}

export interface ApprovalOptions {
    fields: ConditionField[];
    roles: { id: number; name: string }[];
    groups: { id: number; name: string }[];
}

export interface ApprovalTask {
    approver: string;
    approverName: string;
    status: TaskStatus;
    source: TaskSource;
    comment: string | null;
    decidedAt: string | null;
}

export interface ApprovalStepState {
    step: number;
    label: string;
    mode: StepMode;
    state: 'done' | 'current' | 'upcoming' | 'skipped';
    tasks: ApprovalTask[];
}

/** A discount over the policy, as figures (CRM-736); amounts in rupees. */
export interface DiscountOver {
    kind: 'product' | 'combined';
    /** Empty for the combined benefit. */
    productName: string;
    asked: number;
    permissible: number;
    overBy: number;
    /** Null for the combined benefit. */
    askedPercent: number | null;
    permissiblePercent: number | null;
    /** What the combined benefit is made of; null for a product. */
    parts: { productDiscount: number; commission: number; lumpSumDiscount: number } | null;
    /** Its sentence in the request's `reasons`. */
    reason: string;
}

/** Why a record needs approval before it is sent. */
export interface ApprovalNeed {
    reasons: string[];
    /** The reasons that are discounts over the policy. */
    discounts: DiscountOver[];
}

export interface ApprovalRequest {
    id: string;
    module: ApprovalModule;
    entityId: string;
    recordHref: string;
    recordLabel: string;
    recordType: string;
    processName: string;
    status: RequestStatus;
    step: number;
    steps: ApprovalStepState[];
    reasons: string[];
    /** The reasons that are discounts over the policy; empty for a request made before they were kept. */
    discounts: DiscountOver[];
    submittedBy: string;
    submittedByName: string;
    submittedAt: string;
    closedAt: string | null;
    closedByName: string | null;
    closeComment: string | null;
    canDecide: boolean;
    canRecall: boolean;
}

export interface ApprovalRequestPage {
    items: ApprovalRequest[];
    nextCursor: string | null;
}

/** open: nothing stands in the way; needed: approval is needed and nothing was asked yet. */
export type ApprovalGateState = 'open' | 'pending' | 'needed' | 'rejected' | 'recalled';

export interface RecordApproval {
    enabled: boolean;
    state: ApprovalGateState;
    request: ApprovalRequest | null;
    history: ApprovalRequest[];
    canSubmit: boolean;
    /** What the record can't do until it is approved; empty while approved or needing no approval. */
    holds: HoldAction[];
    /** Why it needs approval, in words, until it is sent; a pending request has its own. */
    reasons: string[];
}

/** Approvals are on; requests waiting for the reader's decision. */
export interface ApprovalSummary {
    enabled: boolean;
    waiting: number;
}

export type MyApprovalsTab = 'waiting' | 'sent' | 'decided';
