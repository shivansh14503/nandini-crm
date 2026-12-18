import type { ConditionGroup, RuleResult } from '../conditions/core/conditions.js';
import { addDays } from '../../utils/zonedTime.js';
import { sendsOn } from '../report-schedules/schedule.core.js';
import {
    MAX_CHAIN_DEPTH,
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

export type WorkflowAction =
    | { type: 'setField'; fieldKey: string; value: unknown }
    | { type: 'assign'; username: string }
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
    /** A shared customer email template (COM-01) to the record's (or its contact's) email. */
    | { type: 'sendEmail'; templateId: string }
    | NotifyAction
    /** POST of the record as JSON. */
    | { type: 'webhook'; url: string };

export interface WorkflowRuleDef {
    id: string;
    module: WorkflowModule;
    name: string;
    description: string | null;
    isActive: boolean;
    trigger: WorkflowTrigger;
    conditions: ConditionGroup;
    actions: WorkflowAction[];
    runOnce: boolean;
    dailyCap: number;
}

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
 * Whether a scheduled rule runs today and its hour has come. `isWorkday` answers for `workdays` (Admin › Business
 * Hours and holidays). A day the workers were down from the hour to midnight is not caught up.
 */
export const scheduleRuleDue = (trigger: Extract<WorkflowTrigger, { type: 'schedule' }>, today: string, businessHour: number, isWorkday: (day: string) => boolean): boolean =>
    businessHour >= trigger.hour && sendsOn(trigger, today, isWorkday);

// ── Runs ─────────────────────────────────────────────────────────────────────

export type ActionStatus = 'done' | 'skipped' | 'failed';

export interface ActionResult {
    type: WorkflowActionType;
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
}
