import type { ConditionGroup, RuleResult } from '../conditions/core/conditions.js';
import { addDays } from '../../utils/zonedTime.js';
import { sendsOn } from '../report-schedules/schedule.core.js';
import {
    MAX_CHAIN_DEPTH,
    type AssignMode,
    type CreateRecordModule,
    type RunBranch,
    type WaitUnit,
    type SetFieldSource,
    type WebhookMethod,
    type DateDirection,
    type ScheduleTiming,
    type RunOutcome,
    type WorkflowActionType,
    type WorkflowModule,
    type WorkflowTriggerType,
} from './workflow.constants.js';

/**
 * Workflow rules (AUT-01), the pure part: what a rule is, which record events set it off, the chain guard, the date
 * rules' day, and how a run is summed up. Unit tested in workflow.test.ts.
 */

export type WorkflowTrigger =
    | { type: 'created' }
    | { type: 'updated' }
    | { type: 'saved' }
    /** An update that changed any of `fields`. */
    | { type: 'fieldChanged'; fields: string[] }
    /** An update that changed the owner (Assigned To). */
    | { type: 'ownerChanged' }
    /** A lead converted (Convert Lead). */
    | { type: 'converted' }
    /** A record moved to the recycle bin. */
    | { type: 'deleted' }
    /** A record brought back from the recycle bin (or a merge undone). */
    | { type: 'restored' }
    /** `days` before / after the record's date `field`, from `hour` (0–23, business time) that day. */
    | { type: 'date'; field: string; days: number; direction: DateDirection; hour: number }
    /** On the schedule's days, from its hour: every record that meets the conditions, once that day. */
    | ({ type: 'schedule' } & ScheduleTiming);

export interface NotifyAction {
    type: 'notify';
    /** The record's owner (Assigned To). */
    owner: boolean;
    /** The owner's manager (Admin › Users "Reports to"). */
    manager: boolean;
    users: string[];
    roleIds: number[];
    /** Merge text (F-04). */
    title: string;
    message: string;
}

/** Who a workflow email goes to besides the typed addresses (CRM-632). */
export interface EmailRecipients {
    /** The record's (or its contact's) first address that may be emailed. */
    customer: boolean;
    owner: boolean;
    manager: boolean;
    users: string[];
    roleIds: number[];
    /** Typed addresses. */
    addresses: string[];
    cc: string[];
    /** Send from the record owner's own Gmail (My Profile › Gmail sending, CRM-615) when they saved one; else the CRM mailbox. */
    fromOwner: boolean;
}

export type WorkflowAction =
    | {
          type: 'setField';
          fieldKey: string;
          /** `from` value: the value to write (normalized like a Mass Update's). */
          value: unknown;
          /** Where the value comes from (CRM-632); default `value`. */
          from: SetFieldSource;
          /** `from` field: the record's field to copy. */
          sourceField: string | null;
          /** `from` today: days after (negative: before) today. */
          days: number | null;
      }
    /** A field of the record's organization, contact or opportunity (CRM-632). */
    | { type: 'updateRelated'; relation: string; fieldKey: string; value: unknown }
    | {
          type: 'assign';
          /** Default `user`. */
          mode: AssignMode;
          /** `user`: the new owner. */
          username: string;
          /** `roundRobin`: the people who take turns. */
          users: string[];
          /** `relatedOwner`: whose owner (organization, contact). */
          relation: string | null;
      }
    | {
          type: 'createActivity';
          /** Followup Type (dropdown option; not Note). */
          activityType: string;
          /** Merge text. */
          subject: string;
          /** All-day, this many days after the run (0 = the same day). */
          dueInDays: number;
          /** The record's owner, or `username`. */
          assignTo: 'owner' | 'user';
          username: string | null;
          /** Merge text. */
          remarks: string | null;
      }
    /** A Note activity on the record (CRM-632). Merge text. */
    | { type: 'addNote'; text: string }
    /** The rest of the branch runs this long after (CRM-636); `recheck`: only while the conditions still say this branch. */
    | { type: 'wait'; amount: number; unit: WaitUnit; recheck: boolean }
    /**
     * A new record of another module (CRM-635), from field values read like import cells. `copy` (CRM-645): fill it from
     * this record first (CREATE_COPY_SOURCES); `products`: an opportunity's line items.
     */
    | { type: 'createRecord'; targetModule: CreateRecordModule; fields: CreateRecordField[]; copy: boolean; products: CreateRecordProduct[] }
    /** A shared customer email template (COM-01) to the customer and / or people and typed addresses (CRM-632). */
    | ({ type: 'sendEmail'; templateId: string } & EmailRecipients)
    | NotifyAction
    /** The record as JSON, or `body` (merge text that must come out as JSON), with the method and headers given. */
    | {
          type: 'webhook';
          url: string;
          method: WebhookMethod;
          headers: { name: string; value: string }[];
          body: string | null;
          /** Each call carries an HMAC signature (CRM-635) with the secret derived from `signingId` and key `signingKid`. */
          signed: boolean;
          /** Random id the secret is derived from (no secret is stored); a new one = a new secret. Set on save. */
          signingId: string | null;
          signingKid: string | null;
      };

/** One value "Create a record" sets (CRM-635). */
export interface CreateRecordField {
    /** A field of the target module's form (custom fields by their key). */
    fieldKey: string;
    /** Merge text, read like an import cell (a dropdown option's value or label, a date, Yes / No…). */
    value: string;
    /** Date fields: today plus this many days instead of `value`. */
    days: number | null;
}

/** A product "Create a record" adds to a new opportunity (CRM-645): priced at its catalog MRP and Tax Rate. */
export interface CreateRecordProduct {
    productId: string;
    quantity: number;
}

const strings = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : []);
const numbers = (value: unknown): number[] => (Array.isArray(value) ? value.filter((v): v is number => Number.isInteger(v)) : []);

/**
 * An action as stored, with the settings added since it was saved filled with what it did then (CRM-632: an older
 * "Send an email" went to the customer only, "Set a field" wrote its value, a webhook was a POST of the record). Pure.
 */
export function withActionDefaults(raw: unknown): WorkflowAction {
    const a = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown> & { type: WorkflowActionType };
    switch (a.type) {
        case 'setField':
            return {
                type: 'setField',
                fieldKey: String(a.fieldKey ?? ''),
                value: a.value ?? null,
                from: a.from === 'field' || a.from === 'today' ? a.from : 'value',
                sourceField: typeof a.sourceField === 'string' ? a.sourceField : null,
                days: Number.isInteger(a.days) ? Number(a.days) : null,
            };
        case 'assign':
            return {
                type: 'assign',
                mode: a.mode === 'roundRobin' || a.mode === 'relatedOwner' ? a.mode : 'user',
                username: String(a.username ?? ''),
                users: strings(a.users),
                relation: typeof a.relation === 'string' ? a.relation : null,
            };
        case 'sendEmail':
            return {
                type: 'sendEmail',
                templateId: String(a.templateId ?? ''),
                customer: a.customer === undefined ? true : Boolean(a.customer),
                owner: Boolean(a.owner),
                manager: Boolean(a.manager),
                users: strings(a.users),
                roleIds: numbers(a.roleIds),
                addresses: strings(a.addresses),
                cc: strings(a.cc),
                fromOwner: Boolean(a.fromOwner),
            };
        case 'createRecord':
            return {
                type: 'createRecord',
                targetModule: a.targetModule as CreateRecordModule,
                fields: Array.isArray(a.fields) ? (a.fields as CreateRecordField[]) : [],
                copy: Boolean(a.copy),
                products: Array.isArray(a.products)
                    ? a.products.flatMap((p) => (p && typeof p === 'object' && typeof p.productId === 'string' ? [{ productId: p.productId, quantity: Number(p.quantity) || 1 }] : []))
                    : [],
            };
        case 'wait':
            return { type: 'wait', amount: Number.isInteger(a.amount) ? Number(a.amount) : 1, unit: a.unit === 'hours' ? 'hours' : 'days', recheck: a.recheck !== false };
        case 'webhook':
            return {
                type: 'webhook',
                url: String(a.url ?? ''),
                method: a.method === 'PUT' || a.method === 'PATCH' ? a.method : 'POST',
                headers: Array.isArray(a.headers)
                    ? a.headers.flatMap((h) => (h && typeof h === 'object' && typeof h.name === 'string' ? [{ name: h.name, value: String(h.value ?? '') }] : []))
                    : [],
                body: typeof a.body === 'string' && a.body.trim() ? a.body : null,
                signed: Boolean(a.signed),
                signingId: typeof a.signingId === 'string' ? a.signingId : null,
                signingKid: typeof a.signingKid === 'string' ? a.signingKid : null,
            };
        default:
            return a as unknown as WorkflowAction;
    }
}

export interface WorkflowRuleDef {
    id: string;
    module: WorkflowModule;
    name: string;
    description: string | null;
    isActive: boolean;
    trigger: WorkflowTrigger;
    conditions: ConditionGroup;
    actions: WorkflowAction[];
    /** "Otherwise": run when the conditions don't hold (CRM-636). */
    elseActions: WorkflowAction[];
    /** When this rule runs on a change, the module's later rules skip it (CRM-636). */
    stopLater: boolean;
    runOnce: boolean;
    dailyCap: number;
    /** Log runs whose conditions don't hold (and that have no "Otherwise") as skipped, with why (CRM-637). */
    logSkipped: boolean;
    /** Day (business time zone) the rule was last saved: catch-up never reaches before it. Stored rules only. */
    savedOn?: string;
}

/** Longest rule name (WorkflowRule.name). */
const RULE_NAME_MAX = 120;

/** A copied rule's name: "Copy of <name>", cut to the longest name. Pure. */
export const copyNameOf = (name: string): string => `Copy of ${name}`.slice(0, RULE_NAME_MAX).trim();

/** When a Wait action's pause ends. Pure. */
export function waitUntil(from: Date, wait: { amount: number; unit: WaitUnit }): Date {
    return new Date(from.getTime() + wait.amount * (wait.unit === 'hours' ? 3_600_000 : 86_400_000));
}

/** The actions of a branch. Pure. */
export const branchActions = (rule: Pick<WorkflowRuleDef, 'actions' | 'elseActions'>, branch: RunBranch): WorkflowAction[] => (branch === 'then' ? rule.actions : rule.elseActions);

/** The parts of a record event (F-03) a trigger looks at. */
export interface TriggerEvent {
    type: string;
    changedFields: readonly string[];
    changes: Record<string, { from: unknown; to: unknown }> | null;
}

const isObject = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === 'object' && !Array.isArray(value);

/**
 * The field keys an update changed: its changed fields, with the custom fields bag (`customFields`, one audit key)
 * opened up into the custom field keys whose value moved.
 */
export function changedKeysOf(event: TriggerEvent): string[] {
    const keys = new Set(event.changedFields.filter((k) => k !== 'customFields'));
    const custom = event.changes?.customFields;
    if (custom) {
        const from = isObject(custom.from) ? custom.from : {};
        const to = isObject(custom.to) ? custom.to : {};
        for (const key of new Set([...Object.keys(from), ...Object.keys(to)])) {
            if (JSON.stringify(from[key] ?? null) !== JSON.stringify(to[key] ?? null)) keys.add(key);
        }
    } else if (event.changedFields.includes('customFields')) {
        keys.add('customFields');
    }
    return [...keys];
}

/** The owner field every module with an owner has. */
export const OWNER_FIELD = 'assignedTo';

/** Record event types a rule can react to, and the triggers each can set off. Date and schedule rules come from no event. */
const TRIGGERS_BY_EVENT: Readonly<Record<string, readonly WorkflowTriggerType[]>> = {
    created: ['created', 'saved'],
    updated: ['updated', 'saved', 'fieldChanged', 'ownerChanged'],
    converted: ['converted'],
    deleted: ['deleted'],
    restored: ['restored'],
};

/** Whether a record event sets the rule's trigger off. */
export function triggerMatches(trigger: WorkflowTrigger, event: TriggerEvent): boolean {
    if (!(TRIGGERS_BY_EVENT[event.type] ?? []).includes(trigger.type)) return false;
    if (trigger.type === 'fieldChanged') {
        const changed = new Set(changedKeysOf(event));
        return trigger.fields.some((f) => changed.has(f));
    }
    if (trigger.type === 'ownerChanged') return changedKeysOf(event).includes(OWNER_FIELD);
    return true;
}

/** Trigger types an event of `type` can set off (the rules to load). */
export const triggerTypesFor = (eventType: string): WorkflowTriggerType[] => [...(TRIGGERS_BY_EVENT[eventType] ?? [])];

/** Event types the workflow engine takes from the outbox. */
export const WORKFLOW_EVENT_TYPES: readonly string[] = Object.keys(TRIGGERS_BY_EVENT);

/**
 * The record as it was before the update: the current record with each changed field's old value. The custom fields
 * bag comes back whole. Values the audit log redacts stay redacted (a "changed" test on them can't tell).
 */
export function previousRecord(current: Record<string, unknown>, changes: TriggerEvent['changes']): Record<string, unknown> {
    if (!changes) return { ...current };
    const before: Record<string, unknown> = { ...current };
    for (const [key, change] of Object.entries(changes)) before[key] = change?.from ?? null;
    return before;
}

// ── Chains ───────────────────────────────────────────────────────────────────

/**
 * The request id every change of a workflow run carries (audit, record events): `wf<depth>.<ruleId>`. The record
 * events it writes come back with it, so the next run knows which rule made them and how deep the chain is.
 */
export const chainRequestId = (depth: number, ruleId: string): string => `wf${depth}.${ruleId}`.slice(0, 50);

/** The run behind a request id (null: not a workflow's change). */
export function parseChain(requestId: string | null | undefined): { depth: number; ruleId: string } | null {
    const match = /^wf(\d+)\.(.+)$/.exec(requestId ?? '');
    if (!match) return null;
    return { depth: Number(match[1]), ruleId: match[2] };
}

/**
 * Which of `rules` an event may set off: not the rule that made the change (a rule never sets itself off), and none
 * once the chain is MAX_CHAIN_DEPTH steps deep. Returns the depth the runs get.
 */
export function chainGuard<T extends { id: string }>(rules: readonly T[], requestId: string | null | undefined): { rules: T[]; depth: number } {
    const chain = parseChain(requestId);
    const depth = (chain?.depth ?? 0) + 1;
    if (depth > MAX_CHAIN_DEPTH) return { rules: [], depth };
    return { rules: rules.filter((r) => r.id !== chain?.ruleId), depth };
}

// ── Date rules ───────────────────────────────────────────────────────────────

/** The record date a date rule handles on `today`: `days` after today for "before", `days` ago for "after". */
export function dateRuleDay(trigger: Extract<WorkflowTrigger, { type: 'date' }>, today: string): string {
    return addDays(today, trigger.direction === 'before' ? trigger.days : -trigger.days);
}

/** Whether a date rule's hour has come today (`hour` of the business clock, 0–23). */
export const dateRuleDue = (trigger: Extract<WorkflowTrigger, { type: 'date' }>, businessHour: number): boolean => businessHour >= trigger.hour;

/**
 * The date a manual run (Run workflow) of a date rule counts as run for: the record's date once its turn has come
 * (today is on or past the date ± days), so the sweep doesn't run that date again. A date whose turn hasn't come
 * yet keeps its timed run (undefined), as does a record without the date.
 */
export function manualRunDay(trigger: Extract<WorkflowTrigger, { type: 'date' }>, recordDay: string | undefined, today: string): string | undefined {
    return recordDay && recordDay <= dateRuleDay(trigger, today) ? recordDay : undefined;
}

/**
 * Whether a rule's edit starts its once-markers afresh. A date rule's markers are its records' dates, so a change of
 * timing only (days, before / after, hour) keeps them: each record date still runs once. Any other trigger change,
 * and a change of "Runs once", does.
 */
export function editResetsRunMarkers(before: { trigger: WorkflowTrigger; runOnce: boolean }, after: { trigger: WorkflowTrigger; runOnce: boolean }): boolean {
    if (before.runOnce !== after.runOnce) return true;
    if (before.trigger.type === 'date' && after.trigger.type === 'date') return before.trigger.field !== after.trigger.field;
    return JSON.stringify(before.trigger) !== JSON.stringify(after.trigger);
}

/**
 * Whether a scheduled rule runs today and its hour has come. `isWorkday` answers for `workdays` (Admin › Business
 * Hours and holidays). A day the workers were down from the hour to midnight is not caught up.
 */
export const scheduleRuleDue = (trigger: Extract<WorkflowTrigger, { type: 'schedule' }>, today: string, businessHour: number, isWorkday: (day: string) => boolean): boolean =>
    businessHour >= trigger.hour && sendsOn(trigger, today, isWorkday);

// ── Runs ─────────────────────────────────────────────────────────────────────

export type ActionStatus = 'done' | 'skipped' | 'failed';

export interface ActionResult {
    /** `builtIn`: the step of a built-in rule, run inside the save (CRM-642). */
    type: WorkflowActionType | 'builtIn';
    status: ActionStatus;
    /** What happened, in words ("Status set to Qualified", "Emailed asha@example.com", the error). */
    message: string;
}

/** A run's outcome: done when nothing failed, failed when nothing was done, partial otherwise. */
export function runOutcome(results: readonly ActionResult[]): Exclude<RunOutcome, 'capped'> {
    const failed = results.filter((r) => r.status === 'failed').length;
    if (failed === 0) return 'done';
    return results.some((r) => r.status === 'done') ? 'partial' : 'failed';
}

/** `3 of 3 actions done`, `1 failed` added when some failed. */
export function runSummary(results: readonly ActionResult[]): string {
    const done = results.filter((r) => r.status === 'done').length;
    const failed = results.filter((r) => r.status === 'failed').length;
    const base = `${done} of ${results.length} action${results.length === 1 ? '' : 's'} done`;
    return failed ? `${base}, ${failed} failed` : base;
}

/** The run log's detail of a workflow run (RuleRun.detailJson). */
export interface WorkflowRunDetail {
    /** What set it off: created | updated | fieldChanged | ownerChanged | converted | deleted | restored | date <day> | schedule <day> | test. */
    trigger: string;
    /** The record's number and name when it ran. */
    record: string;
    depth: number;
    conditions: RuleResult[];
    actions: ActionResult[];
    /** Capped runs: the cap that was reached. */
    cap?: number;
    /** Which actions ran: the rule's (`then`) or its "Otherwise" ones (`else`); absent on older rows = then. */
    branch?: RunBranch;
    /** A paused run going on after its Wait (the actions listed are the ones after it). */
    resumed?: boolean;
    /** The run stopped at a Wait until this time (ISO). */
    waitingUntil?: string;
    /** A run someone started (Run workflow, CRM-637): their username. */
    startedBy?: string;
}

/** A run log row's detail as stored (older rows lack the later keys). Pure. */
export function parseRunDetail(json: string): WorkflowRunDetail {
    try {
        const raw = JSON.parse(json) as Partial<WorkflowRunDetail>;
        return {
            trigger: String(raw.trigger ?? ''),
            record: String(raw.record ?? ''),
            depth: Number(raw.depth) || 1,
            conditions: Array.isArray(raw.conditions) ? raw.conditions : [],
            actions: Array.isArray(raw.actions) ? raw.actions : [],
            ...(raw.cap ? { cap: Number(raw.cap) } : {}),
            ...(raw.branch === 'then' || raw.branch === 'else' ? { branch: raw.branch } : {}),
            ...(raw.resumed ? { resumed: true } : {}),
            ...(typeof raw.waitingUntil === 'string' ? { waitingUntil: raw.waitingUntil } : {}),
            ...(typeof raw.startedBy === 'string' && raw.startedBy ? { startedBy: raw.startedBy } : {}),
        };
    } catch {
        return { trigger: '', record: '', depth: 1, conditions: [], actions: [] };
    }
}

/** Fields a skipped run names before "and N more". */
const NOT_MET_NAMED = 3;

/** Why a rule didn't run on the record: "Conditions not met: Rating, Status". Pure. */
export function notMetText(rules: readonly RuleResult[], labelOf: (field: string) => string): string {
    const labels = [...new Set(rules.filter((r) => !r.matched).map((r) => labelOf(r.field)))];
    if (labels.length === 0) return 'Conditions not met';
    const named = labels.slice(0, NOT_MET_NAMED).join(', ');
    return `Conditions not met: ${named}${labels.length > NOT_MET_NAMED ? ` and ${labels.length - NOT_MET_NAMED} more` : ''}`;
}
