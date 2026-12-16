/**
 * Field rules (Form Builder › Field Rules, Jira CRM-407): "when these conditions hold on the form, then show, hide,
 * require, fill in, limit the options of or check these fields". One list of rules per module form, stored as the
 * module setting `fieldRules` (docs/system-design.md §8.42).
 *
 * The conditions are the shared condition engine's (./conditions.ts), tested on the form's own fields. This file is
 * pure and dependency-free like the engine: the frontend gets an exact copy (frontend-crm/src/lib/conditions, written
 * by `npm run sync:conditions`), so a form shows and requires the same fields the server enforces on save.
 *
 * What each action does:
 *  - show: the fields are shown only while a rule showing them holds (hidden otherwise);
 *  - hide: the fields are hidden while the rule holds (hide wins over show);
 *  - require: the fields are required while the rule holds (a hidden field is never required);
 *  - set_value: the form fills the field in when the rule starts to hold (forms only: the user can still change it);
 *  - limit_options: a dropdown field offers only these options while the rule holds;
 *  - check: the field's value must compare with another field or a fixed value (e.g. Advance Amount at most Actual
 *    (Before Tax)), with the admin's own message.
 * Hidden fields keep their values unless the show / hide action says "clear" (`clear`): then a value the field held
 * is emptied when the field is hidden, on the form and on save (e.g. Partner Company once Lead Source isn't Partner).
 * A filled-in value can be locked (`lock`): the user can't change it while the rule holds, and the server refuses any
 * other value (e.g. Add Document Yes at Sales Stage PO). When the rule stops holding because the user changed the form
 * (Sales Stage PO picked by mistake, then Proposal), a field still holding the locked value goes back to what it held
 * before the rule filled it in, or to its default (CRM-564).
 */

import {
    conditionFieldsFromForm,
    describeRule,
    evaluateConditions,
    isConditionGroup,
    toDay,
    toNumber,
    validateConditions,
    type ConditionContext,
    type ConditionField,
    type ConditionFieldKind,
    type ConditionGroup,
    type ConditionNode,
    type ConditionOption,
    type DropdownLike,
    type FormFieldLike,
} from './conditions.js';

// ─── Model ──────────────────────────────────────────────────────────────────────

/** The module setting holding a form's rules. */
export const FIELD_RULES_SETTING_KEY = 'fieldRules';

export const FIELD_RULE_ACTION_TYPES = ['show', 'hide', 'require', 'set_value', 'limit_options', 'check'] as const;
export type FieldRuleActionType = (typeof FIELD_RULE_ACTION_TYPES)[number];

/** How a "check" compares its field with the other value. */
export const FIELD_RULE_COMPARE_OPS = ['lte', 'lt', 'gte', 'gt', 'equals', 'not_equals'] as const;
export type FieldRuleCompareOp = (typeof FIELD_RULE_COMPARE_OPS)[number];

export const MAX_FIELD_RULES = 100;
export const MAX_RULE_ACTIONS = 20;
export const MAX_RULE_NAME = 120;
export const MAX_RULE_MESSAGE = 300;

export const FIELD_RULE_ACTION_LABELS: Readonly<Record<FieldRuleActionType, string>> = {
    show: 'Show',
    hide: 'Hide',
    require: 'Make required',
    set_value: 'Fill in a value',
    limit_options: 'Limit the options',
    check: 'Check the value',
};

/** "Advance Amount can't be more than Actual (Before Tax)": the words between the two names. */
export const COMPARE_OP_WORDS: Readonly<Record<FieldRuleCompareOp, string>> = {
    lte: "can't be more than",
    lt: 'must be less than',
    gte: "can't be less than",
    gt: 'must be more than',
    equals: 'must be the same as',
    not_equals: "can't be the same as",
};

/** The compare tests each kind of field takes. */
const COMPARE_OPS_BY_KIND: Readonly<Partial<Record<ConditionFieldKind, readonly FieldRuleCompareOp[]>>> = {
    number: FIELD_RULE_COMPARE_OPS,
    date: FIELD_RULE_COMPARE_OPS,
    text: ['equals', 'not_equals'],
};

export interface FieldRuleAction {
    type: FieldRuleActionType;
    /** The fields the action is on (show / hide / require: one or more; the others: exactly one). */
    fields: string[];
    /** set_value: the value to fill in (an option value, text, a number, `YYYY-MM-DD`, or yes / no). */
    value?: string;
    /** set_value: the value can't be changed while the rule holds (the server refuses another one). */
    lock?: boolean;
    /** show / hide: a value the field holds is emptied while the field is hidden. */
    clear?: boolean;
    /** limit_options: the option values offered while the rule holds. */
    options?: string[];
    /** check: how the field compares with `compareField` or `compareValue`. */
    op?: FieldRuleCompareOp;
    /** check: the other field (one of the two). */
    compareField?: string;
    /** check: a fixed value (one of the two). */
    compareValue?: string;
    /** check, and a locked set_value: the error shown when the value fails (a sentence is written from the names when empty). */
    message?: string;
}

export interface FieldRule {
    /** Stable id (unique in the form's list). */
    id: string;
    name: string;
    /** Off: kept, but does nothing. */
    enabled: boolean;
    /** When the rule holds. An empty group always holds. Change operators are not allowed (forms have no "before"). */
    when: ConditionGroup;
    actions: FieldRuleAction[];
}

/** A field the actions can be on: the form's active fields. */
export interface RuleTargetField {
    key: string;
    label: string;
    fieldType: string;
    /** How its value is read (undefined: uploads and other values that can't be compared or filled in). */
    kind?: ConditionFieldKind;
    options?: readonly ConditionOption[];
    /** Always required by the system (locked and required in the Form Builder): it can't be shown or hidden by a rule. */
    locked: boolean;
}

/** A Form Builder field as rules need it. */
export interface RuleFormField extends FormFieldLike {
    isCoreLocked?: boolean;
    isRequired?: boolean;
    isVisibleInForm?: boolean;
    isDeleted?: boolean;
}

// ─── Fields ─────────────────────────────────────────────────────────────────────

const isLive = (f: RuleFormField) => f.isActive && !f.isDeleted;

/**
 * The fields a form's rule conditions can test: its active fields, read the way the condition engine reads them
 * (Assigned To and the other user fields as text: a form holds the username). Record fields such as Date Created are
 * left out, since a form being filled in has none.
 */
export function fieldRuleConditionFields(fields: readonly RuleFormField[], dropdowns: readonly DropdownLike[]): ConditionField[] {
    const live = fields.filter(isLive);
    const keys = new Set(live.map((f) => f.fieldKey));
    return conditionFieldsFromForm(live, dropdowns).filter((f) => keys.has(f.key));
}

/** The fields a form's rule actions can be on: its active fields shown on the form, with their kind and options. */
export function fieldRuleTargets(fields: readonly RuleFormField[], dropdowns: readonly DropdownLike[]): RuleTargetField[] {
    const byKey = new Map(fieldRuleConditionFields(fields, dropdowns).map((f) => [f.key, f]));
    return fields
        .filter((f) => isLive(f) && f.isVisibleInForm !== false)
        .map((f) => {
            const read = byKey.get(f.fieldKey);
            return { key: f.fieldKey, label: read?.label ?? f.label, fieldType: f.fieldType, kind: read?.kind, options: read?.options, locked: Boolean(f.isCoreLocked && f.isRequired) };
        });
}

// ─── Reading values ─────────────────────────────────────────────────────────────

/**
 * A field's value on a record or a form: its own key, else its custom field (`customFields.<key>`). Decimal columns
 * read from the database (objects with `toFixed`) become their text, so they compare as numbers.
 */
export function fieldRuleValue(record: unknown, key: string): unknown {
    const r = (record ?? {}) as Record<string, unknown>;
    const own = r[key];
    const value = own !== undefined ? own : (r.customFields as Record<string, unknown> | undefined)?.[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && typeof (value as { toFixed?: unknown }).toFixed === 'function') return String(value);
    return value;
}

const lower = (s: string) => s.trim().toLowerCase();

function valuesOf(raw: unknown): string[] {
    if (raw === undefined || raw === null) return [];
    if (Array.isArray(raw)) return raw.flatMap(valuesOf);
    if (typeof raw === 'object') return valuesOf((raw as Record<string, unknown>).value ?? (raw as Record<string, unknown>).label);
    const text = String(raw).trim();
    return text ? [text] : [];
}

/** Nothing filled in (blank text, empty list, no number). */
export function isRuleValueEmpty(raw: unknown): boolean {
    if (typeof raw === 'boolean') return false;
    return valuesOf(raw).length === 0;
}

// ─── Evaluation ─────────────────────────────────────────────────────────────────

export interface FieldRuleEffects {
    /** Ids of the enabled rules that hold. */
    matched: ReadonlySet<string>;
    /** Fields the rules hide (a "show" rule that doesn't hold, or a "hide" rule that does). */
    hidden: ReadonlySet<string>;
    /** Fields the rules require (never a hidden one). */
    required: ReadonlySet<string>;
    /** Fields whose options the rules limit, with the values offered (several limits: only values in all of them). */
    allowedOptions: ReadonlyMap<string, readonly string[]>;
    /** Hidden fields whose value is emptied (a "clear" show / hide action hides them). */
    cleared: ReadonlySet<string>;
    /** Fields a locked fill-in holds at its value (a later rule wins for the same field). */
    locked: ReadonlyMap<string, string>;
}

export const NO_FIELD_RULE_EFFECTS: FieldRuleEffects = {
    matched: new Set(),
    hidden: new Set(),
    required: new Set(),
    allowedOptions: new Map(),
    cleared: new Set(),
    locked: new Map(),
};

/** The business calendar the rules read dates on. */
export type FieldRuleContext = Pick<ConditionContext, 'today' | 'timeZone'>;

const contextFor = (context: FieldRuleContext): ConditionContext => ({ ...context, getValue: fieldRuleValue });

/** What the form's rules do to its fields for these values. Disabled rules do nothing. */
export function fieldRuleEffects(rules: readonly FieldRule[], record: unknown, fields: readonly ConditionField[], context: FieldRuleContext): FieldRuleEffects {
    if (rules.length === 0) return NO_FIELD_RULE_EFFECTS;
    const ctx = contextFor(context);
    const matched = new Set<string>();
    const governed = new Set<string>();
    const shown = new Set<string>();
    const hidden = new Set<string>();
    const required = new Set<string>();
    const allowed = new Map<string, string[]>();
    const clearing = new Set<string>();
    const locked = new Map<string, string>();
    for (const rule of rules) {
        if (!rule.enabled) continue;
        const holds = evaluateConditions(rule.when, record, fields, ctx).matched;
        if (holds) matched.add(rule.id);
        for (const action of rule.actions) {
            if (action.type === 'show') {
                for (const f of action.fields) {
                    governed.add(f);
                    if (holds) shown.add(f);
                    else if (action.clear) clearing.add(f);
                }
            }
            if (!holds) continue;
            if (action.type === 'hide') {
                for (const f of action.fields) {
                    hidden.add(f);
                    if (action.clear) clearing.add(f);
                }
            }
            if (action.type === 'set_value' && action.lock && action.fields[0] && action.value !== undefined) locked.set(action.fields[0], action.value);
            if (action.type === 'require') for (const f of action.fields) required.add(f);
            if (action.type === 'limit_options' && action.fields[0]) {
                const key = action.fields[0];
                const offered = action.options ?? [];
                const before = allowed.get(key);
                allowed.set(key, before ? before.filter((v) => offered.some((o) => lower(o) === lower(v))) : [...offered]);
            }
        }
    }
    for (const f of governed) if (!shown.has(f)) hidden.add(f);
    for (const f of hidden) {
        required.delete(f);
        locked.delete(f);
    }
    // A field a rule shows isn't cleared by another rule's unmet "show".
    const cleared = new Set([...clearing].filter((f) => hidden.has(f)));
    return { matched, hidden, required, allowedOptions: allowed, cleared, locked };
}

/** A value a rule fills in; `lock` when the user can't change it while the rule holds. */
export interface FieldRuleFill {
    field: string;
    value: string;
    lock?: true;
}

/** The values the given rules fill in, in rule order (a later rule wins for the same field). */
export function fieldRuleFills(rules: readonly FieldRule[], ruleIds: ReadonlySet<string>): FieldRuleFill[] {
    const out: FieldRuleFill[] = [];
    for (const rule of rules) {
        if (!rule.enabled || !ruleIds.has(rule.id)) continue;
        for (const action of rule.actions) {
            if (action.type !== 'set_value' || !action.fields[0] || action.value === undefined) continue;
            out.push({ field: action.fields[0], value: action.value, ...(action.lock ? { lock: true as const } : {}) });
        }
    }
    return out;
}

export interface FieldRuleIssue {
    field: string;
    message: string;
}

const optionLabel = (target: RuleTargetField | undefined, value: string) => target?.options?.find((o) => lower(o.value) === lower(value))?.label ?? value;

/** A filled-in value as people read it (an option's label, Yes / No for a checkbox). */
const fillLabel = (target: RuleTargetField | undefined, value: string) => (target?.kind === 'boolean' ? (value === 'yes' ? 'Yes' : 'No') : optionLabel(target, value));

/** Whether a field holds a locked fill-in's value (a checkbox true / false for yes / no; a list holding just it). */
function sameFill(target: RuleTargetField | undefined, raw: unknown, value: string): boolean {
    if (target?.kind === 'boolean') return (raw === true || lower(String(raw ?? '')) === 'yes' || raw === 'true') === (value === 'yes');
    const held = valuesOf(raw);
    return held.length === 1 && lower(held[0]) === lower(value);
}

/** A check's two values, read for the field's kind; undefined when either is missing (nothing to compare). */
function compared(kind: ConditionFieldKind | undefined, a: unknown, b: unknown, timeZone: string): [number | string, number | string] | undefined {
    if (kind === 'number') {
        const x = toNumber(typeof a === 'number' ? a : valuesOf(a)[0]);
        const y = toNumber(typeof b === 'number' ? b : valuesOf(b)[0]);
        return x === undefined || y === undefined ? undefined : [x, y];
    }
    if (kind === 'date') {
        const x = toDay(valuesOf(a)[0], timeZone);
        const y = toDay(valuesOf(b)[0], timeZone);
        return x === undefined || y === undefined ? undefined : [x, y];
    }
    const x = valuesOf(a)[0];
    const y = valuesOf(b)[0];
    return x === undefined || y === undefined ? undefined : [lower(x), lower(y)];
}

function comparePasses(op: FieldRuleCompareOp, [x, y]: [number | string, number | string]): boolean {
    switch (op) {
        case 'lte':
            return x <= y;
        case 'lt':
            return x < y;
        case 'gte':
            return x >= y;
        case 'gt':
            return x > y;
        case 'equals':
            return x === y;
        case 'not_equals':
            return x !== y;
    }
}

/** The sentence a failed check shows when the admin wrote none. */
export function defaultCheckMessage(action: FieldRuleAction, targets: ReadonlyMap<string, RuleTargetField>): string {
    const label = targets.get(action.fields[0] ?? '')?.label ?? action.fields[0] ?? 'This field';
    const other = action.compareField ? (targets.get(action.compareField)?.label ?? action.compareField) : (action.compareValue ?? '');
    return `${label} ${COMPARE_OP_WORDS[action.op ?? 'lte']} ${other}.`;
}

/**
 * What the rules that hold refuse on these values: options outside a limit, and failed checks. A check only runs when
 * its field is filled in, shown, and has something to compare with. `skip(field)` leaves a field out (e.g. a stored
 * value the write doesn't change).
 */
export function fieldRuleIssues(
    rules: readonly FieldRule[],
    effects: FieldRuleEffects,
    record: unknown,
    targets: readonly RuleTargetField[],
    context: FieldRuleContext,
    skip: (field: string) => boolean = () => false,
): FieldRuleIssue[] {
    const byKey = new Map(targets.map((t) => [t.key, t]));
    const issues: FieldRuleIssue[] = [];
    const flagged = new Set<string>();
    const add = (field: string, message: string) => {
        if (flagged.has(field)) return;
        flagged.add(field);
        issues.push({ field, message });
    };
    for (const [field, allowed] of effects.allowedOptions) {
        if (effects.hidden.has(field) || skip(field)) continue;
        const outside = valuesOf(fieldRuleValue(record, field)).filter((v) => !allowed.some((a) => lower(a) === lower(v)));
        if (outside.length) add(field, `${byKey.get(field)?.label ?? field} can't be "${optionLabel(byKey.get(field), outside[0])}" here.`);
    }
    for (const rule of rules) {
        if (!rule.enabled || !effects.matched.has(rule.id)) continue;
        for (const action of rule.actions) {
            const field = action.fields[0];
            if (action.type === 'set_value' && action.lock && field && effects.locked.get(field) === action.value && !skip(field)) {
                const target = byKey.get(field);
                if (!sameFill(target, fieldRuleValue(record, field), action.value ?? '')) {
                    add(field, action.message?.trim() || `${target?.label ?? field} must be ${fillLabel(target, action.value ?? '')} here.`);
                }
                continue;
            }
            if (action.type !== 'check' || !field || !action.op || effects.hidden.has(field) || skip(field)) continue;
            const target = byKey.get(field);
            const other = action.compareField ? fieldRuleValue(record, action.compareField) : action.compareValue;
            const pair = compared(target?.kind, fieldRuleValue(record, field), other, context.timeZone);
            if (pair && !comparePasses(action.op, pair)) add(field, action.message?.trim() || defaultCheckMessage(action, byKey));
        }
    }
    return issues;
}

/** Every field a rule's conditions test. */
export function conditionKeysOf(group: ConditionGroup): Set<string> {
    const keys = new Set<string>();
    const walk = (g: ConditionGroup) => {
        for (const node of g.conditions) {
            if (isConditionGroup(node)) walk(node);
            else keys.add(node.field);
        }
    };
    walk(group);
    return keys;
}

// ─── Validation ─────────────────────────────────────────────────────────────────

export interface FieldRuleProblem {
    /** Where: `[ruleIndex, 'when', …condition indexes]`, `[ruleIndex, 'actions', actionIndex]` or `[ruleIndex]`. */
    path: (string | number)[];
    message: string;
}

const CHANGE_OPS = new Set(['changed', 'changed_to', 'changed_from']);
const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** What's wrong with a value filled in or compared with, for the field's kind (undefined: fine). */
function valueProblem(target: RuleTargetField, value: string | undefined): string | undefined {
    const v = (value ?? '').trim();
    if (!v) return `Enter the value for ${target.label}.`;
    switch (target.kind) {
        case 'options':
            return target.options?.some((o) => lower(o.value) === lower(v)) ? undefined : `"${v}" is not an option of ${target.label}.`;
        case 'number':
            return toNumber(v) === undefined ? `Enter a number for ${target.label}.` : undefined;
        case 'date':
            return isDay(v) ? undefined : `Pick a date for ${target.label}.`;
        case 'boolean':
            return v === 'yes' || v === 'no' ? undefined : `Pick Yes or No for ${target.label}.`;
        default:
            return undefined;
    }
}

function actionProblem(action: FieldRuleAction, targets: ReadonlyMap<string, RuleTargetField>, tested: ReadonlySet<string>): string | undefined {
    const fields = action.fields ?? [];
    if (action.clear && action.type !== 'show' && action.type !== 'hide') return 'Only Show and Hide can clear a value.';
    if (action.lock && action.type !== 'set_value') return 'Only a filled-in value can be locked.';
    if (fields.length === 0) return 'Pick the field this action is on.';
    const unknown = fields.find((f) => !targets.has(f));
    if (unknown) return `"${unknown}" is not a field of this form.`;
    if (new Set(fields).size !== fields.length) return 'A field is listed twice.';
    const single = action.type !== 'show' && action.type !== 'hide' && action.type !== 'require';
    if (single && fields.length !== 1) return 'Pick one field for this action.';
    const target = targets.get(fields[0])!;
    switch (action.type) {
        case 'show':
        case 'hide': {
            const locked = fields.map((f) => targets.get(f)!).find((t) => t.locked);
            if (locked) return `${locked.label} is needed by the system, so a rule can't ${action.type} it.`;
            const own = fields.find((f) => tested.has(f));
            if (own) return `${targets.get(own)!.label} is tested by this rule's own conditions, so the rule can't ${action.type} it.`;
            return undefined;
        }
        case 'require':
            return undefined;
        case 'set_value':
            if (!target.kind) return `${target.label} can't be filled in by a rule.`;
            if (tested.has(target.key)) return `${target.label} is tested by this rule's own conditions, so the rule can't fill it in.`;
            return valueProblem(target, action.value);
        case 'limit_options': {
            if (target.kind !== 'options') return `${target.label} has no options to limit.`;
            const options = action.options ?? [];
            if (options.length === 0) return `Pick the options ${target.label} offers.`;
            const bad = options.find((o) => !target.options?.some((t) => lower(t.value) === lower(o)));
            return bad ? `"${bad}" is not an option of ${target.label}.` : undefined;
        }
        case 'check': {
            const ops = target.kind ? COMPARE_OPS_BY_KIND[target.kind] : undefined;
            if (!ops) return `${target.label} can't be checked: pick a number, date or text field.`;
            if (!action.op || !ops.includes(action.op)) return `Pick how ${target.label} compares.`;
            if (action.compareField !== undefined && action.compareValue !== undefined) return 'Compare with another field or with a value, not both.';
            if (action.compareField !== undefined) {
                const other = targets.get(action.compareField);
                if (!other) return `"${action.compareField}" is not a field of this form.`;
                if (other.key === target.key) return `Compare ${target.label} with another field.`;
                if (other.kind !== target.kind) return `${target.label} can only be compared with a field of the same kind.`;
                return undefined;
            }
            return valueProblem(target, action.compareValue);
        }
    }
}

/**
 * Everything wrong with a form's rules, against the form's fields (`conditionFields` for the conditions, `targets` for
 * the actions); empty = valid. Change operators ("changed to") are refused: a form has no previous value to compare.
 */
export function validateFieldRules(rules: readonly FieldRule[], conditionFields: readonly ConditionField[], targets: readonly RuleTargetField[]): FieldRuleProblem[] {
    const problems: FieldRuleProblem[] = [];
    const byKey = new Map(targets.map((t) => [t.key, t]));
    if (rules.length > MAX_FIELD_RULES) problems.push({ path: [], message: `A form can have at most ${MAX_FIELD_RULES} field rules.` });
    const ids = new Set<string>();
    rules.forEach((rule, r) => {
        if (!rule.id?.trim()) problems.push({ path: [r], message: 'A rule has no id.' });
        else if (ids.has(rule.id)) problems.push({ path: [r], message: `Rule id "${rule.id}" is used twice.` });
        ids.add(rule.id);
        if (!rule.name?.trim()) problems.push({ path: [r, 'name'], message: 'Give the rule a name.' });
        for (const p of validateConditions(rule.when, conditionFields)) problems.push({ path: [r, 'when', ...p.path], message: p.message });
        const walk = (node: ConditionNode, path: number[]) => {
            if (isConditionGroup(node)) node.conditions.forEach((c, i) => walk(c, [...path, i]));
            else if (CHANGE_OPS.has(node.op)) problems.push({ path: [r, 'when', ...path], message: 'Field rules test the values on the form, so "changed" tests are not available.' });
        };
        rule.when.conditions.forEach((c, i) => walk(c, [i]));
        if (rule.actions.length === 0) problems.push({ path: [r, 'actions'], message: 'Add at least one action.' });
        if (rule.actions.length > MAX_RULE_ACTIONS) problems.push({ path: [r, 'actions'], message: `A rule can have at most ${MAX_RULE_ACTIONS} actions.` });
        const tested = conditionKeysOf(rule.when);
        rule.actions.forEach((action, a) => {
            const message = actionProblem(action, byKey, tested);
            if (message) problems.push({ path: [r, 'actions', a], message });
        });
    });
    return problems;
}

/** The compare tests a check on a field of this kind offers. */
export const compareOpsFor = (kind: ConditionFieldKind | undefined): readonly FieldRuleCompareOp[] => (kind ? (COMPARE_OPS_BY_KIND[kind] ?? []) : []);

// ─── Plain-English summary ──────────────────────────────────────────────────────

/** "Sales Stage is any of Advance Received", the conditions joined with and / or ("Always" when there are none). */
export function describeWhen(group: ConditionGroup, fields: readonly ConditionField[]): string {
    if (group.conditions.length === 0) return 'Always';
    const join = group.match === 'any' ? ' or ' : ' and ';
    return group.conditions.map((node) => (isConditionGroup(node) ? `(${describeWhen(node, fields)})` : describeRule(node, fields))).join(join);
}

/** "Show Advance Amount", "Advance Amount can't be more than Actual (Before Tax)" … */
export function describeAction(action: FieldRuleAction, targets: readonly RuleTargetField[]): string {
    const byKey = new Map(targets.map((t) => [t.key, t]));
    const names = action.fields.map((f) => byKey.get(f)?.label ?? f).join(', ');
    switch (action.type) {
        case 'show':
            return `Show ${names}${action.clear ? ' (cleared while hidden)' : ''}`;
        case 'hide':
            return `Hide ${names}${action.clear ? ' and clear them' : ''}`;
        case 'require':
            return `Require ${names}`;
        case 'set_value': {
            const target = byKey.get(action.fields[0]);
            return `Fill in ${names} with ${fillLabel(target, action.value ?? '')}${action.lock ? ' (locked)' : ''}`;
        }
        case 'limit_options': {
            const target = byKey.get(action.fields[0]);
            return `${names} offers only ${(action.options ?? []).map((o) => optionLabel(target, o)).join(', ')}`;
        }
        case 'check':
            return defaultCheckMessage(action, byKey).replace(/\.$/, '');
    }
}

// ─── Renames ────────────────────────────────────────────────────────────────────

function mapConditions(group: ConditionGroup, fn: (node: Exclude<ConditionNode, ConditionGroup>) => Exclude<ConditionNode, ConditionGroup>): ConditionGroup {
    return { ...group, conditions: group.conditions.map((node) => (isConditionGroup(node) ? mapConditions(node, fn) : fn(node))) };
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);

/** The rules with field key `from` renamed to `to` (a custom field's key follows its label), or null when none uses it. */
export function renameFieldInRules(rules: readonly FieldRule[], from: string, to: string): FieldRule[] | null {
    const swap = (key: string) => (key === from ? to : key);
    const next = rules.map((rule) => ({
        ...rule,
        when: mapConditions(rule.when, (node) => ({ ...node, field: swap(node.field) })),
        actions: rule.actions.map((a) => ({ ...a, fields: a.fields.map(swap), ...(a.compareField !== undefined ? { compareField: swap(a.compareField) } : {}) })),
    }));
    return same(next, rules) ? null : next;
}

/**
 * The rules with option value `from` renamed to `to` on the fields in `fieldKeys` (the fields of the renamed option's
 * dropdown), or null when nothing changes. Matched ignoring case, like option values.
 */
export function renameOptionInRules(rules: readonly FieldRule[], fieldKeys: ReadonlySet<string>, from: string, to: string): FieldRule[] | null {
    const swap = (v: string) => (lower(v) === lower(from) ? to : v);
    const next = rules.map((rule) => ({
        ...rule,
        when: mapConditions(rule.when, (node) =>
            fieldKeys.has(node.field) && node.values ? { ...node, values: node.values.map(swap) } : node,
        ),
        actions: rule.actions.map((a) => {
            if (!fieldKeys.has(a.fields[0] ?? '')) return a;
            if (a.type === 'set_value' && a.value !== undefined) return { ...a, value: swap(a.value) };
            if (a.type === 'limit_options' && a.options) return { ...a, options: a.options.map(swap) };
            return a;
        }),
    }));
    return same(next, rules) ? null : next;
}

/** A module setting's stored rules (anything that isn't a list reads as none). */
export function storedFieldRules(value: unknown): FieldRule[] {
    return Array.isArray(value) ? (value as FieldRule[]) : [];
}
