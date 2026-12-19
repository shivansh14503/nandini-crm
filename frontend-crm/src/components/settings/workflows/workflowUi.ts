import { personName } from '@/components/common/AssignmentExplanation';
import { describeRule, isConditionGroup, type ConditionField, type ConditionGroup, type ConditionNode } from '@/lib/conditions/conditions';
import { moduleNavLabel, type CrmModuleKey } from '@/types/formConfig.types';
import type { MassFieldValue } from '@/types/massActions.types';
import { LAST_DAY_OF_MONTH, MAX_MONTH_DAY, WEEKDAY_LABELS } from '@/types/reportSchedule.types';
import type { ActionStatus, BuiltInSetting, RunOutcome, WorkflowAction, WorkflowActionType, WorkflowModule, WorkflowOptions, WorkflowTrigger, WorkflowTriggerType } from '@/types/workflow.types';

/** The module's form (sub-opportunities have none: their fields are a fixed list). */
export const formModuleOf = (module: WorkflowModule): CrmModuleKey | undefined => (module === 'sub-opportunities' ? undefined : module);

export const moduleTitle = (module: WorkflowModule): string => (module === 'sub-opportunities' ? 'Sub-opportunities' : moduleNavLabel(module));

/** "lead" from "Leads", "activity" from "Activities". */
export function recordNounOf(module: WorkflowModule): string {
    const plural = moduleTitle(module).toLowerCase();
    return plural.endsWith('ies') ? `${plural.slice(0, -3)}y` : plural.replace(/s$/, '');
}

/** "a lead", "an organization". */
export const withArticle = (noun: string): string => `${/^[aeiou]/i.test(noun) ? 'an' : 'a'} ${noun}`;

/** The trigger's name in the "Run the rule when" list, for the module's records ("A lead is created"). */
export function triggerLabel(type: WorkflowTriggerType, noun: string): string {
    const record = withArticle(noun);
    const a = `${record[0].toUpperCase()}${record.slice(1)}`;
    switch (type) {
        case 'created':
            return `${a} is created`;
        case 'updated':
            return `${a} is updated`;
        case 'saved':
            return `${a} is created or updated`;
        case 'fieldChanged':
            return 'Chosen fields change';
        case 'ownerChanged':
            return 'The owner changes (assigned to someone else)';
        case 'converted':
            return `${a} is converted`;
        case 'deleted':
            return `${a} is deleted (moved to the recycle bin)`;
        case 'restored':
            return `${a} is restored from the recycle bin`;
        case 'date':
            return 'A date is coming up or has passed';
        case 'schedule':
            return 'On a schedule (every day, week or month)';
    }
}

/** The "Run the rule when" list, in groups. */
export const TRIGGER_GROUPS: readonly { label: string; types: readonly WorkflowTriggerType[] }[] = [
    { label: 'When a record is saved', types: ['created', 'updated', 'saved', 'fieldChanged', 'ownerChanged'] },
    { label: 'When something else happens to it', types: ['converted', 'deleted', 'restored'] },
    { label: 'At a time', types: ['date', 'schedule'] },
];

export const HOURS = Array.from({ length: 24 }, (_, h) => h);
export const MONTH_DAYS = Array.from({ length: MAX_MONTH_DAY }, (_, i) => i + 1);

const ordinal = (n: number) => `${n}${n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th'}`;

/** "Every Monday at 09:00", "On the last day of every month at 18:00". */
export function scheduleSummary(trigger: Extract<WorkflowTrigger, { type: 'schedule' }>): string {
    const at = `at ${hourLabel(trigger.hour)}`;
    switch (trigger.frequency) {
        case 'daily':
            return `Every day ${at}`;
        case 'workdays':
            return `Every working day ${at}`;
        case 'weekly':
            return `Every ${WEEKDAY_LABELS[(trigger.dayOfPeriod ?? 1) - 1] ?? 'week'} ${at}`;
        case 'monthly':
            return trigger.dayOfPeriod === LAST_DAY_OF_MONTH ? `On the last day of every month ${at}` : `On the ${ordinal(trigger.dayOfPeriod ?? 1)} of every month ${at}`;
    }
}

export const ACTION_LABELS: Record<WorkflowActionType | 'builtIn', string> = {
    builtIn: 'Built-in step',
    setField: 'Set a field',
    updateRelated: 'Update a related record',
    assign: 'Change the owner',
    createActivity: 'Create an activity',
    addNote: 'Add a note',
    createRecord: 'Create a record',
    sendEmail: 'Send an email',
    notify: 'Send an alert',
    webhook: 'Call a web address',
    wait: 'Wait',
};

export const OUTCOME_LABELS: Record<RunOutcome, string> = { done: 'Done', partial: 'Partly done', failed: 'Failed', capped: 'Daily limit reached', stopped: 'Stopped after a wait', skipped: "Didn't match" };

export const OUTCOME_SX: Record<RunOutcome, object> = {
    done: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    partial: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    failed: { backgroundColor: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', borderColor: 'var(--mui-palette-error-softBorder)' },
    capped: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
    stopped: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
    skipped: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
};

export const STATUS_LABELS: Record<ActionStatus, string> = { done: 'Done', skipped: 'Skipped', failed: 'Failed' };

export const STATUS_COLOR: Record<ActionStatus, string> = {
    done: 'var(--mui-palette-success-main)',
    skipped: 'var(--mui-palette-text-secondary)',
    failed: 'var(--mui-palette-error-main)',
};

export const hourLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

/** Triggers that run on an update, where "changed" conditions make sense. */
export const runsOnUpdate = (trigger: WorkflowTrigger): boolean =>
    trigger.type === 'updated' || trigger.type === 'saved' || trigger.type === 'fieldChanged' || trigger.type === 'ownerChanged';

const fieldLabel = (key: string, fields: readonly ConditionField[]) => fields.find((f) => f.key === key)?.label ?? key;

/** "Status or Sales Stage changes", "3 days before Expected Close Date, from 10:00", "Every Monday at 09:00". */
export function triggerSummary(trigger: WorkflowTrigger, fields: readonly ConditionField[], noun: string): string {
    switch (trigger.type) {
        case 'schedule':
            return `${scheduleSummary(trigger)}, for each ${noun} that meets the conditions`;
        case 'fieldChanged':
            return `${trigger.fields.map((k) => fieldLabel(k, fields)).join(' or ') || 'A field'} changes`;
        case 'date': {
            const field = fieldLabel(trigger.field, fields);
            const when = trigger.days === 0 ? `On ${field}` : `${trigger.days} day${trigger.days === 1 ? '' : 's'} ${trigger.direction} ${field}`;
            return `${when}, from ${hourLabel(trigger.hour)}`;
        }
        default:
            return triggerLabel(trigger.type, noun);
    }
}

const nodeText = (node: ConditionNode, fields: readonly ConditionField[]) => (isConditionGroup(node) ? '(a group of conditions)' : describeRule(node, fields));

export function conditionsSummary(group: ConditionGroup, fields: readonly ConditionField[]): string {
    if (!group.conditions.length) return 'Every record';
    return group.conditions.map((c) => nodeText(c, fields)).join(group.match === 'any' ? ' or ' : ' and ');
}

export function valueText(value: MassFieldValue | undefined): string {
    if (value === null || value === undefined) return 'empty';
    if (typeof value === 'boolean') return value ? 'Yes' : 'No';
    if (Array.isArray(value)) return value.join(', ');
    const text = String(value);
    return text.length > 60 ? `${text.slice(0, 60)}…` : text;
}

/** One line per action: "Set Status to Qualified", "Alert the owner and 2 people". */
export function actionSummary(action: WorkflowAction, options: WorkflowOptions | undefined): string {
    switch (action.type) {
        case 'setField': {
            const label = options?.settableFields.find((f) => f.key === action.fieldKey)?.label ?? action.fieldKey;
            if (action.from === 'field') return `Copy ${options?.fields.find((f) => f.key === action.sourceField)?.label ?? action.sourceField} into ${label}`;
            if (action.from === 'today') {
                const days = action.days ?? 0;
                return `Set ${label} to ${days === 0 ? 'today' : `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ${days > 0 ? 'after' : 'before'} today`}`;
            }
            return action.value === null ? `Clear ${label}` : `Set ${label} to ${valueText(action.value)}`;
        }
        case 'updateRelated': {
            const relation = options?.relations.find((r) => r.key === action.relation);
            const label = relation?.settableFields.find((f) => f.key === action.fieldKey)?.label ?? action.fieldKey;
            const whose = `the ${(relation?.label ?? action.relation).toLowerCase()}'s ${label}`;
            return action.value === null ? `Clear ${whose}` : `Set ${whose} to ${valueText(action.value)}`;
        }
        case 'assign': {
            const owner = options?.ownerLabel ?? 'the owner';
            if (action.mode === 'roundRobin') return `Change ${owner} in turn between ${action.users.map(personName).join(', ')}`;
            if (action.mode === 'relatedOwner') return `Change ${owner} to the ${(options?.relations.find((r) => r.key === action.relation)?.label ?? action.relation ?? '').toLowerCase()}'s owner`;
            return `Change ${owner} to ${personName(action.username)}`;
        }
        case 'addNote':
            return `Add a note: "${valueText(action.text)}"`;
        case 'wait':
            return `Wait ${action.amount} ${action.amount === 1 ? action.unit.slice(0, -1) : action.unit}${action.recheck ? ', then go on if the conditions still say so' : ''}`;
        case 'createRecord': {
            const target = options?.createTargets.find((t) => t.module === action.targetModule);
            const subject = target?.fields.find((f) => f.isRequired && action.fields.some((v) => v.fieldKey === f.key && v.days === null));
            const value = subject ? action.fields.find((v) => v.fieldKey === subject.key)?.value : null;
            const products = action.products.length ? ` with ${action.products.length} product${action.products.length === 1 ? '' : 's'}` : '';
            const copied = action.copy && target?.copy ? ` ${target.copy.label.replace(/^Copy /, 'copied ')}` : '';
            return `Create ${withArticle((target?.label ?? action.targetModule).toLowerCase())}${copied}${products}${value ? `: "${valueText(value)}"` : ''}`;
        }
        case 'createActivity': {
            const type = options?.activityTypes.find((t) => t.value === action.activityType)?.label ?? action.activityType;
            const due = action.dueInDays === 0 ? 'due the same day' : `due in ${action.dueInDays} day${action.dueInDays === 1 ? '' : 's'}`;
            const who = action.assignTo === 'owner' ? 'the owner' : personName(action.username);
            return `Create a ${type} "${action.subject}" for ${who}, ${due}`;
        }
        case 'sendEmail': {
            const who = [
                action.customer ? 'the customer' : '',
                action.owner ? 'the owner' : '',
                action.manager ? "the owner's manager" : '',
                action.users.length ? `${action.users.length} ${action.users.length === 1 ? 'person' : 'people'}` : '',
                action.roleIds.length ? `${action.roleIds.length} role${action.roleIds.length === 1 ? '' : 's'}` : '',
                action.addresses.length ? `${action.addresses.length} address${action.addresses.length === 1 ? '' : 'es'}` : '',
            ].filter(Boolean);
            return `Email ${who.join(', ') || 'nobody'} "${options?.emailTemplates.find((t) => t.id === action.templateId)?.name ?? 'a template'}"${action.cc.length ? `, CC ${action.cc.length}` : ''}${action.fromOwner ? ", from the owner's Gmail" : ''}`;
        }
        case 'notify': {
            const who = [
                action.owner ? 'the owner' : '',
                action.manager ? "the owner's manager" : '',
                action.users.length ? `${action.users.length} ${action.users.length === 1 ? 'person' : 'people'}` : '',
                action.roleIds.length ? `${action.roleIds.length} role${action.roleIds.length === 1 ? '' : 's'}` : '',
            ].filter(Boolean);
            return `Alert ${who.join(', ') || 'nobody'}: "${action.title}"`;
        }
        case 'webhook':
            return `${action.method} ${action.body ? 'a custom body' : 'the record'} to ${action.url}${action.signed ? ', signed' : ''}`;
    }
}

export const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;
export const labelSx = { fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.75 } as const;
export const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' } as const;

/** A built-in rule's settings in words: "Set Status to: In Process", "Negotiation → Negotiation, On Hold → On Hold", "Working minutes: 30". */
export function builtInSettingSummary(setting: BuiltInSetting): string {
    const label = (options: BuiltInSetting['options'], value: string) => options.find((o) => o.value === value)?.label ?? value;
    if (typeof setting.value === 'number') return `${setting.label}: ${setting.value}`;
    if (typeof setting.value === 'string') return `${setting.label}: ${label(setting.options, setting.value) || 'not set'}`;
    if (setting.value.length === 0) return `${setting.label}: none`;
    return `${setting.label}: ${setting.value.map((p) => `${label(setting.options, p.from)} → ${label(setting.toOptions, p.to)}`).join(', ')}`;
}
