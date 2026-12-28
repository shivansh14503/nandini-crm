import { describeRule, isConditionGroup, type ConditionField, type ConditionGroup, type ConditionNode, type RuleResult } from '../conditions/core/conditions.js';
import { DISCOUNT_BREACH_FIELDS, DISCOUNT_BREACH_LABELS, isDiscountBreachField, type DiscountBreaches, type DiscountOver } from '../discount-policy/discountPolicy.core.js';
import { MODULE_HOLDS, type ApprovalModule, type ApprovalStatusValue, type HoldAction, type RequestStatus, type StepMode, type TaskSource, type TaskStatus, type WhenNobody } from './approval.constants.js';

/**
 * The pure part of approvals (AUT-03): the shapes, the record as the entry conditions read it, the fingerprint that
 * tells whether an approval still covers a record, and how a step comes out. No database, no clock.
 */

/**
 * One step: everyone it names is asked at once (CRM-650). Any mix of the requester's manager, named people, roles and
 * security groups; at least one of them.
 */
export interface ApprovalStep {
    /** The requester's manager (Reports to). */
    manager: boolean;
    /** Named people. */
    users: string[];
    /** Everyone holding one of these roles. */
    roleIds: number[];
    /** The members of these security groups. */
    groupIds: number[];
    /** `any` (OR): one approval passes the step; `all` (AND): everyone asked must approve. */
    mode: StepMode;
}

/** A step names nobody: no manager, no people, roles or groups. */
export const stepIsEmpty = (step: ApprovalStep): boolean => !step.manager && step.users.length === 0 && step.roleIds.length === 0 && step.groupIds.length === 0;

export interface ApprovalProcessDef {
    id: string;
    module: ApprovalModule;
    name: string;
    description: string | null;
    isActive: boolean;
    conditions: ConditionGroup;
    steps: ApprovalStep[];
    reminderHours: number | null;
    escalateHours: number | null;
    escalateTo: string | null;
    fallbackApprover: string | null;
    /** A step that finds nobody (and no fallback approver): ask the Automation admins, or skip the step. */
    whenNobody: WhenNobody;
    /** A full admin who reports to nobody needs no approval: the process doesn't apply to what they save (CRM-699). */
    exemptAdmins: boolean;
    /** What a record this process applies to can't do until it is approved (CRM-653): some of its module's holds. */
    holds: HoldAction[];
}

// ── The record ───────────────────────────────────────────────────────────────

/** Extra fields the entry conditions of a module with line items can test (worked out by `approvalRecord`). */
export const LINE_ITEM_FIELDS: readonly ConditionField[] = [
    { key: 'maxLineDiscountPercent', label: 'Highest Line Discount %', kind: 'number', unit: 'percent' },
    { key: 'totalDiscountPercent', label: 'Total Discount % (lines and lump sum)', kind: 'number', unit: 'percent' },
    { key: 'lumpSumDiscount', label: 'Lump Sum Discount', kind: 'number', unit: 'amount' },
    { key: 'grandTotalInr', label: 'Grand Total (₹)', kind: 'number', unit: 'rupees' },
];

/**
 * Whether an opportunity is over the discount policy, over either check and over each (CRM-696): Yes / No. Filled in by
 * the engine, which gives the approver the policy's own words for what is over it.
 */
const DISCOUNT_POLICY_FIELDS: readonly ConditionField[] = DISCOUNT_BREACH_FIELDS.map((key) => ({ key, label: DISCOUNT_BREACH_LABELS[key], kind: 'boolean' }));

const LINE_ITEM_MODULES: ReadonlySet<ApprovalModule> = new Set(['quotations', 'opportunities']);

/** The module's condition fields plus the line item figures, where the module has line items, and an opportunity's discount policy. */
export function approvalFields(module: ApprovalModule, fields: readonly ConditionField[]): ConditionField[] {
    if (!LINE_ITEM_MODULES.has(module)) return [...fields];
    const extra = [...LINE_ITEM_FIELDS, ...(module === 'opportunities' ? DISCOUNT_POLICY_FIELDS : [])];
    return [...fields, ...extra.filter((f) => !fields.some((x) => x.key === f.key))];
}

const num = (value: unknown): number => {
    const n = typeof value === 'number' ? value : Number(value);
    return Number.isFinite(n) ? n : 0;
};

const round2 = (n: number) => Math.round(n * 100) / 100;

/** A record with the line item figures the entry conditions can test. Other records come back as they are. */
export function approvalRecord(module: ApprovalModule, record: Record<string, unknown>): Record<string, unknown> {
    if (!LINE_ITEM_MODULES.has(module)) return record;
    const lines = Array.isArray(record.lineItems) ? (record.lineItems as Record<string, unknown>[]) : [];
    let highest = 0;
    let gross = 0;
    let discounts = 0;
    for (const line of lines) {
        const lineGross = num(line.grossAmount);
        const lineDiscount = num(line.discountAmount);
        gross += lineGross;
        discounts += lineDiscount;
        const percent = line.discountType === 'amount' ? (lineGross > 0 ? (lineDiscount / lineGross) * 100 : 0) : num(line.discount);
        if (percent > highest) highest = percent;
    }
    const lumpSum = num(record.lumpSumDiscount);
    const rate = record.exchangeRate === undefined || record.exchangeRate === null ? 1 : num(record.exchangeRate) || 1;
    return {
        ...record,
        maxLineDiscountPercent: round2(highest),
        totalDiscountPercent: gross > 0 ? round2(((discounts + lumpSum) / gross) * 100) : 0,
        lumpSumDiscount: lumpSum,
        grandTotalInr: round2(num(record.grandTotal) * rate),
    };
}

// ── Conditions ───────────────────────────────────────────────────────────────

/** Every field the tree tests, each once, sorted. */
export function conditionFieldKeys(root: ConditionGroup): string[] {
    const keys = new Set<string>();
    const walk = (node: ConditionNode) => {
        if (isConditionGroup(node)) node.conditions.forEach(walk);
        else keys.add(node.field);
    };
    walk(root);
    return [...keys].sort();
}

/** "Changed" tests need the record's earlier version, which an approval never has. */
export const CHANGE_OPERATORS: ReadonlySet<string> = new Set(['changed', 'changed_to', 'changed_from']);

export function usesChangeOperator(root: ConditionGroup): boolean {
    const walk = (node: ConditionNode): boolean => (isConditionGroup(node) ? node.conditions.some(walk) : CHANGE_OPERATORS.has(node.op));
    return walk(root);
}

const normalize = (value: unknown): unknown => {
    if (value === undefined || value === null) return null;
    if (typeof value === 'string') return value.trim().toLowerCase();
    if (value instanceof Date) return value.toISOString();
    if (Array.isArray(value)) return value.map(normalize);
    if (typeof value === 'object') {
        const obj = value as Record<string, unknown>;
        return normalize(obj.value ?? obj.id ?? obj.name ?? obj.label ?? null);
    }
    return value;
};

/**
 * What an approval covers: the values of the fields its entry conditions read. A record whose values are the same as
 * when it was approved (or rejected) needs no new request; a changed value does.
 */
export function fingerprintOf(root: ConditionGroup, record: unknown, getValue: (record: unknown, key: string) => unknown): string {
    return JSON.stringify(conditionFieldKeys(root).map((key) => [key, normalize(getValue(record, key))]));
}

/** The entry conditions that held, as sentences for the approver ("Highest Line Discount % is greater than 10"). */
export function matchedReasons(root: ConditionGroup, results: readonly RuleResult[], fields: readonly ConditionField[]): string[] {
    const at = (path: number[]): ConditionNode | undefined => {
        let node: ConditionNode = root;
        for (const i of path) {
            if (!isConditionGroup(node)) return undefined;
            node = node.conditions[i];
            if (!node) return undefined;
        }
        return node;
    };
    const out: string[] = [];
    for (const result of results) {
        if (!result.matched) continue;
        const node = at(result.path);
        if (node && !isConditionGroup(node)) out.push(describeRule(node, fields));
    }
    return [...new Set(out)];
}

/** Why a record needs approval: in words, and the reasons that are discounts over the policy as figures too (CRM-736). */
export interface ApprovalNeed {
    reasons: string[];
    discounts: DiscountOver[];
}

/** What is over the discount policy, as figures, by the checks the entry conditions test (CRM-736). */
export function policyFigures(root: ConditionGroup, breaches: DiscountBreaches): DiscountOver[] {
    const over = conditionFieldKeys(root)
        .filter(isDiscountBreachField)
        .flatMap((key) => breaches[key]?.over ?? []);
    // The general field holds both checks: a process that tests it beside one of them names each thing once.
    return [...new Map(over.map((o) => [o.reason, o])).values()];
}

/** The figures behind the reasons of a request sent before they were kept: those over the policy that read exactly as one of them. */
export function figuresOfReasons(reasons: readonly string[], breaches: DiscountBreaches): DiscountOver[] {
    const over = DISCOUNT_BREACH_FIELDS.flatMap((key) => breaches[key]?.over ?? []);
    return [...new Map(over.map((o) => [o.reason, o])).values()].filter((o) => reasons.includes(o.reason));
}

/**
 * Whether a person may take a pending request back: its requester, or an Automation admin who isn't one of its
 * approvers. An approver approves or rejects (CRM-736).
 */
export function mayRecall(user: { username: string; automationAdmin: boolean }, submittedBy: string, approvers: readonly string[]): boolean {
    const isUser = (username: string) => username.trim().toLowerCase() === user.username.trim().toLowerCase();
    return isUser(submittedBy) || (user.automationAdmin && !approvers.some(isUser));
}

/** `matchedReasons` with what is over the discount policy in the policy's own words, which say more than "Over the Discount Policy is Yes". */
export function withPolicyReasons(root: ConditionGroup, reasons: readonly string[], breaches: DiscountBreaches): string[] {
    const over = conditionFieldKeys(root)
        .filter(isDiscountBreachField)
        .flatMap((key) => breaches[key]?.reasons ?? []);
    if (over.length === 0) return [...reasons];
    return [...new Set([...reasons.filter((reason) => !DISCOUNT_BREACH_FIELDS.some((key) => reason.startsWith(DISCOUNT_BREACH_LABELS[key]))), ...over])];
}

// ── Steps ────────────────────────────────────────────────────────────────────

/**
 * How a step stands from the people asked. One rejection rejects. An escalated person steps in for the people still
 * waiting, so their approval passes the step in either mode. Otherwise `any` (OR) passes on the first approval, `all`
 * (AND) once everyone the step asked has approved.
 */
export function stepOutcome(mode: StepMode, tasks: readonly { status: TaskStatus; source?: TaskSource }[]): 'waiting' | 'approved' | 'rejected' {
    if (tasks.some((t) => t.status === 'rejected')) return 'rejected';
    if (tasks.some((t) => t.source === 'escalation' && t.status === 'approved')) return 'approved';
    const asked = tasks.filter((t) => t.source !== 'escalation');
    const approved = asked.filter((t) => t.status === 'approved').length;
    const waiting = asked.filter((t) => t.status === 'waiting').length;
    if (mode === 'any') return approved > 0 ? 'approved' : waiting > 0 ? 'waiting' : 'approved';
    return waiting > 0 ? 'waiting' : 'approved';
}

interface StepNames {
    roles: ReadonlyMap<number, string>;
    groups: ReadonlyMap<number, string>;
    users: ReadonlyMap<string, string>;
}

/** Who a step names, each in words ("the requester's manager", "Asha Rao", "the role Sales Head"). */
export function stepParts(step: ApprovalStep, names: StepNames): string[] {
    const parts: string[] = [];
    if (step.manager) parts.push("the requester's manager");
    parts.push(...step.users.map((u) => names.users.get(u.toLowerCase()) ?? u));
    if (step.roleIds.length) parts.push(`the role${step.roleIds.length > 1 ? 's' : ''} ${step.roleIds.map((id) => names.roles.get(id) ?? `#${id}`).join(', ')}`);
    if (step.groupIds.length) parts.push(`the group${step.groupIds.length > 1 ? 's' : ''} ${step.groupIds.map((id) => names.groups.get(id) ?? `#${id}`).join(', ')}`);
    return parts;
}

/**
 * A step in words: "The requester's manager", "Asha Rao", "Any one of: the requester's manager, the role Sales Head",
 * "All of: Asha Rao, Ravi Kumar". A role or group can hold several people, so it always says any / all.
 */
export function describeStep(step: ApprovalStep, names: StepNames): string {
    const parts = stepParts(step, names);
    const single = parts.length === 1 && step.roleIds.length === 0 && step.groupIds.length === 0;
    if (single) return `${parts[0][0].toUpperCase()}${parts[0].slice(1)}`;
    return `${step.mode === 'all' ? 'All of' : 'Any one of'}: ${parts.join('; ')}`;
}

/**
 * What stands between a record and its gated actions, from its newest request for the process that applies:
 *   open       no process applies, or the request was approved for these values;
 *   pending    a request is waiting;
 *   rejected / recalled   the last request for these values ended that way: change the record or ask again;
 *   needed     nothing was asked yet for these values.
 */
export type GateState = 'open' | 'pending' | 'rejected' | 'recalled' | 'needed';

export function gateState(applies: boolean, fingerprint: string, last: { status: RequestStatus; fingerprint: string } | null): GateState {
    if (!applies) return 'open';
    if (!last) return 'needed';
    if (last.status === 'pending') return 'pending';
    if (last.status === 'cancelled' || last.fingerprint !== fingerprint) return 'needed';
    return last.status === 'approved' ? 'open' : last.status;
}

/** A request's status as the record's Approval Status (CRM-652): a cancelled request leaves none. */
export function statusOfRequest(status: RequestStatus): ApprovalStatusValue | null {
    switch (status) {
        case 'pending':
            return 'Waiting for Approval';
        case 'approved':
            return 'Approved';
        case 'rejected':
            return 'Rejected';
        case 'recalled':
            return 'Recalled';
        case 'cancelled':
            return null;
    }
}

/** Where a record stands, as its Approval Status: none while no process applies (open without an approval). */
export function statusOfGate(state: GateState, request: { status: string } | null): ApprovalStatusValue | null {
    if (state === 'needed') return 'Needs Approval';
    if (state === 'open') return request?.status === 'approved' ? 'Approved' : null;
    return statusOfRequest(state === 'pending' ? 'pending' : state);
}

/** A process's holds as stored: null (or unreadable) is every hold of the module; unknown ones are dropped (CRM-653). */
export function parseHolds(module: ApprovalModule, json: string | null): HoldAction[] {
    const allowed = MODULE_HOLDS[module] ?? [];
    let raw: unknown = null;
    try {
        raw = json ? JSON.parse(json) : null;
    } catch {
        raw = null;
    }
    if (!Array.isArray(raw)) return [...allowed];
    return allowed.filter((hold) => raw.includes(hold));
}

/** What each hold stops, finishing "can't be …" / "before it can be …". */
const HOLD_VERBS: Readonly<Record<HoldAction, string>> = {
    pdf: 'downloaded or printed',
    email: 'emailed to the customer',
    convert: 'converted',
    closedWon: 'closed as won',
    quoteStage: 'moved on to the next Quote Stage',
};

/** The 409 APPROVAL_REQUIRED message of a held action: `noun` names the record ("quotation", "quotation QT-12"). */
export function heldText(state: Exclude<GateState, 'open'>, noun: string, hold: HoldAction): string {
    const verb = HOLD_VERBS[hold];
    switch (state) {
        case 'pending':
            return `This ${noun} is waiting for approval, so it can't be ${verb} yet.`;
        case 'needed':
            return `This ${noun} needs approval before it can be ${verb}.`;
        case 'rejected':
            return `The approval of this ${noun} was rejected, so it can't be ${verb}. Change it, or send it for approval again.`;
        case 'recalled':
            return `The approval request of this ${noun} was recalled, so it can't be ${verb}. Send it for approval again first.`;
    }
}

/** The gate state an Approval Status stands for (Approved and none: open). */
export const gateOfStatus = (status: string | null | undefined): GateState => {
    switch (status) {
        case 'Needs Approval':
            return 'needed';
        case 'Waiting for Approval':
            return 'pending';
        case 'Rejected':
            return 'rejected';
        case 'Recalled':
            return 'recalled';
        default:
            return 'open';
    }
};
