import type { ConditionField, ConditionGroup, ConditionOperator } from '@/lib/conditions/conditions';
import type { MassFieldDto, MassFieldValue } from './massActions.types';
import type { ScheduleFrequency } from './reportSchedule.types';

/**
 * Admin › Automation › Workflows (AUT-01, Jira CRM-341). Mirrors backend modules/workflows (workflow.constants.ts,
 * workflow.core.ts, workflow.service.ts).
 */

/**
 * The modules a workflow can watch: the Mass Update modules, development projects (CRM-638) and sub-opportunities
 * (CRM-640); not documents.
 */
export const WORKFLOW_MODULES = [
    'leads',
    'contacts',
    'organizations',
    'opportunities',
    'quotations',
    'contracts',
    'tickets',
    'referrals',
    'activities',
    'products',
    'development-projects',
    'sub-opportunities',
] as const;
export type WorkflowModule = (typeof WORKFLOW_MODULES)[number];
export const isWorkflowModule = (module: string): module is WorkflowModule => (WORKFLOW_MODULES as readonly string[]).includes(module);

export const WORKFLOW_TRIGGERS = ['created', 'updated', 'saved', 'fieldChanged', 'ownerChanged', 'converted', 'deleted', 'restored', 'date', 'schedule'] as const;
export type WorkflowTriggerType = (typeof WORKFLOW_TRIGGERS)[number];

/** Modules whose records are converted (Convert Lead). */
export const CONVERT_MODULES = ['leads'] as const;

/** What a rule on a deleted record may do (it is in the recycle bin: nothing writes to it or emails from it). */
export const DELETED_RECORD_ACTIONS = ['notify', 'webhook'] as const;

export const WORKFLOW_ACTIONS = ['setField', 'updateRelated', 'assign', 'createActivity', 'addNote', 'createRecord', 'sendEmail', 'notify', 'webhook', 'wait'] as const;
export type WorkflowActionType = (typeof WORKFLOW_ACTIONS)[number];

export const SET_FIELD_SOURCES = ['value', 'field', 'today'] as const;
export type SetFieldSource = (typeof SET_FIELD_SOURCES)[number];
export const ASSIGN_MODES = ['user', 'roundRobin', 'relatedOwner'] as const;
export type AssignMode = (typeof ASSIGN_MODES)[number];
export const WEBHOOK_METHODS = ['POST', 'PUT', 'PATCH'] as const;
export type WebhookMethod = (typeof WEBHOOK_METHODS)[number];
export const MAX_EMAIL_ADDRESSES = 20;
export const MAX_ROUND_ROBIN_USERS = 50;
export const MAX_WEBHOOK_HEADERS = 10;
export const MAX_TODAY_OFFSET_DAYS = 3650;
/** Modules "Create a record" can make a record in (CRM-635; opportunities and contracts since CRM-645). */
export const CREATE_RECORD_MODULES = ['leads', 'contacts', 'organizations', 'opportunities', 'contracts', 'tickets', 'referrals'] as const;
export type CreateRecordModule = (typeof CREATE_RECORD_MODULES)[number];
export const MAX_CREATE_FIELDS = 30;
/** Products one "Create a record" adds to a new opportunity (CRM-645). */
export const MAX_CREATE_PRODUCTS = 20;
/** A Wait pauses the rest of its branch (CRM-636). */
export const WAIT_UNITS = ['hours', 'days'] as const;
export type WaitUnit = (typeof WAIT_UNITS)[number];
export const MAX_WAIT_HOURS = 8760;
export const MAX_WAIT_DAYS = 365;
/** The rule's actions (`then`) and its "Otherwise" actions (`else`). */
export const RUN_BRANCHES = ['then', 'else'] as const;
export type RunBranch = (typeof RUN_BRANCHES)[number];
/** Records one Run workflow queues at most (CRM-637). */
export const MAX_MANUAL_RECORDS = 10000;

export type DateDirection = 'before' | 'after';

export const MAX_ACTIONS = 10;
export const MAX_WATCHED_FIELDS = 20;
export const MAX_DATE_OFFSET_DAYS = 365;
export const MAX_DUE_DAYS = 365;
export const DEFAULT_DAILY_CAP = 500;
export const MAX_DAILY_CAP = 10000;
export const MAX_NOTIFY_USERS = 50;
export const MAX_NOTIFY_ROLES = 20;

export type WorkflowTrigger =
    | { type: 'created' }
    | { type: 'updated' }
    | { type: 'saved' }
    | { type: 'fieldChanged'; fields: string[] }
    | { type: 'ownerChanged' }
    | { type: 'converted' }
    | { type: 'deleted' }
    | { type: 'restored' }
    | { type: 'date'; field: string; days: number; direction: DateDirection; hour: number }
    /** weekly: dayOfPeriod 1 (Monday) … 7; monthly: 1–28 or 31 (the last day); null otherwise. */
    | { type: 'schedule'; frequency: ScheduleFrequency; dayOfPeriod: number | null; hour: number };

export interface NotifyAction {
    type: 'notify';
    owner: boolean;
    manager: boolean;
    users: string[];
    roleIds: number[];
    title: string;
    message: string;
}

/** Who a workflow email goes to (CRM-632). */
export interface EmailRecipients {
    customer: boolean;
    owner: boolean;
    manager: boolean;
    users: string[];
    roleIds: number[];
    addresses: string[];
    cc: string[];
    /** From the record owner's own Gmail when they saved one; else the CRM mailbox. */
    fromOwner: boolean;
}

export type WorkflowAction =
    | { type: 'setField'; fieldKey: string; value: MassFieldValue; from: SetFieldSource; sourceField: string | null; days: number | null }
    | { type: 'updateRelated'; relation: string; fieldKey: string; value: MassFieldValue }
    | { type: 'assign'; mode: AssignMode; username: string; users: string[]; relation: string | null }
    | { type: 'createActivity'; activityType: string; subject: string; dueInDays: number; assignTo: 'owner' | 'user'; username: string | null; remarks: string | null }
    | { type: 'addNote'; text: string }
    | { type: 'wait'; amount: number; unit: WaitUnit; recheck: boolean }
    /** `copy` (CRM-645): fill the new record from this one first; `products`: a new opportunity's line items. */
    | { type: 'createRecord'; targetModule: CreateRecordModule; fields: CreateRecordField[]; copy: boolean; products: CreateRecordProduct[] }
    | ({ type: 'sendEmail'; templateId: string } & EmailRecipients)
    | NotifyAction
    | {
          type: 'webhook';
          url: string;
          method: WebhookMethod;
          headers: { name: string; value: string }[];
          body: string | null;
          /** Each call carries X-CRM-Signature; the secret comes from `signingId` (set by the server on save). */
          signed: boolean;
          signingId: string | null;
          signingKid: string | null;
      };

/** One value of the new record: merge text read like an import cell, or (date fields) today plus `days`. */
export interface CreateRecordField {
    fieldKey: string;
    value: string;
    days: number | null;
}

/** A product of a new opportunity's line items: priced at its catalog MRP and Tax Rate. */
export interface CreateRecordProduct {
    productId: string;
    quantity: number;
}

/** "Copy from this record": what it brings from the rule's record into the new one (CRM-645). */
export interface CreateCopy {
    label: string;
    description: string;
    /** Fields of the new record it fills. */
    covers: string[];
}

/** What "Create a record" can make from the rule's records. */
export interface CreateTarget {
    module: CreateRecordModule;
    label: string;
    fields: CreatableField[];
    /** null: the rule's records can't be copied into one. */
    copy: CreateCopy | null;
    /** Whether the action names products (the new record's line items). */
    products: boolean;
}

export interface CreatableField {
    key: string;
    label: string;
    fieldType: string;
    isRequired: boolean;
    /** A dropdown's active option values (empty: free text). */
    options: string[];
}

/** What the editor sends (create, update and "Test on a record"). */
export interface WorkflowRuleInput {
    name: string;
    description: string | null;
    isActive: boolean;
    trigger: WorkflowTrigger;
    conditions: ConditionGroup;
    actions: WorkflowAction[];
    /** "Otherwise": run when the conditions don't hold. */
    elseActions: WorkflowAction[];
    /** When the conditions hold, the module's later rules skip the change. */
    stopLater: boolean;
    runOnce: boolean;
    dailyCap: number;
    /** Log runs whose conditions don't hold (CRM-637). */
    logSkipped: boolean;
}

/** One "this option → that option" row of a built-in rule's setting. */
export interface BuiltInOptionPair {
    from: string;
    to: string;
}

export type BuiltInSettingValue = string | number | BuiltInOptionPair[];

/** A setting of a built-in rule (CRM-642): one dropdown option, a list of option pairs, or a whole number. */
export interface BuiltInSetting {
    key: string;
    kind: 'option' | 'optionMap' | 'number';
    label: string;
    fromLabel?: string;
    toLabel?: string;
    /** `number`: its range. */
    min?: number;
    max?: number;
    value: BuiltInSettingValue;
    builtInValue: BuiltInSettingValue;
    options: { value: string; label: string }[];
    /** `optionMap`: the options of its right side. */
    toOptions: { value: string; label: string }[];
}

/** What makes a rule a built-in one: it ships with the CRM and its step runs inside the record's save. */
export interface BuiltInRule {
    key: string;
    /** When it runs and what it does, in words. */
    when: string;
    does: string;
    settings: BuiltInSetting[];
    /** Whether its conditions may test what the save changed. */
    changeTests: boolean;
    /** As shipped: on, without conditions, with the built-in settings. */
    pristine: boolean;
}

export type BuiltInSettingValues = Record<string, BuiltInSettingValue>;

export interface BuiltInRuleInput {
    isActive: boolean;
    conditions: ConditionGroup;
    settings: BuiltInSettingValues;
}

export interface WorkflowRule extends WorkflowRuleInput {
    id: string;
    module: WorkflowModule;
    sortOrder: number;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
    /** Set on a built-in rule; null on a rule an admin made. */
    builtIn: BuiltInRule | null;
}

export interface WorkflowOptions {
    fields: ConditionField[];
    settableFields: MassFieldDto[];
    ownerLabel: string | null;
    /** Whether a rule may change the owner ("Owner changed", "Change the owner"): not a sub-opportunity's, which is its opportunity's. */
    ownerSettable: boolean;
    activityTypes: { value: string; label: string }[];
    emailTemplates: { id: string; name: string; module: string }[];
    /** Whether an email can go to the record's customer. */
    customerEmail: boolean;
    /** Whether notes can be added to the module's records. */
    notes: boolean;
    /** The record's organization / contact / opportunity, with the fields a workflow can set on it. */
    relations: { key: string; label: string; module: string; hasOwner: boolean; settableFields: MassFieldDto[] }[];
    roles: { id: number; name: string }[];
    /** What "Create a record" can make, with each module's form fields. */
    createTargets: CreateTarget[];
    /** Whether webhooks can be signed (the server has its encryption key). */
    signing: boolean;
}

export type ActionStatus = 'done' | 'skipped' | 'failed';

export interface ActionResult {
    /** `builtIn`: the step of a built-in rule. */
    type: WorkflowActionType | 'builtIn';
    status: ActionStatus;
    message: string;
}

export interface ConditionRuleResult {
    path: number[];
    field: string;
    op: ConditionOperator;
    matched: boolean;
}

export interface WorkflowTestResult {
    record: { id: string; label: string };
    matched: boolean;
    conditions: ConditionRuleResult[];
    /** The branch that would run (null: none). */
    branch: RunBranch | null;
    actions: ActionResult[] | null;
}

export const RUN_OUTCOMES = ['done', 'partial', 'failed', 'capped', 'stopped', 'skipped'] as const;
export type RunOutcome = (typeof RUN_OUTCOMES)[number];

export interface WorkflowRunDetail {
    trigger: string;
    record: string;
    depth: number;
    conditions: ConditionRuleResult[];
    actions: ActionResult[];
    cap?: number;
    /** Absent on older rows: the rule's actions. */
    branch?: RunBranch;
    /** The run went on after a Wait. */
    resumed?: boolean;
    /** The run paused at a Wait until then (ISO). */
    waitingUntil?: string;
    /** A run someone started (Run workflow): their username. */
    startedBy?: string;
}

export interface WorkflowRun {
    id: string;
    at: string;
    module: string;
    entityId: string;
    ruleId: string | null;
    ruleName: string | null;
    outcome: RunOutcome;
    result: string | null;
    detail: WorkflowRunDetail;
}

export interface WorkflowRunPage {
    items: WorkflowRun[];
    nextCursor: string | null;
}

/** A ready-made rule to start from (CRM-637): opens in the editor unsaved. */
export interface WorkflowTemplate {
    key: string;
    name: string;
    description: string;
    rule: WorkflowRuleInput;
}

/** Run workflow (CRM-637): one record runs at once; more are queued. */
export interface WorkflowManualRunResult {
    queued: number;
    alreadyQueued: number;
    result: {
        record: { id: string; label: string };
        matched: boolean;
        conditions: ConditionRuleResult[];
        branch: RunBranch | null;
        held: 'once' | 'capped' | null;
        outcome: RunOutcome | null;
        actions: ActionResult[] | null;
    } | null;
}

/** "Run on existing records": the records that meet the rule's conditions now. */
export interface WorkflowMatchingResult {
    count: number;
    more: boolean;
}
