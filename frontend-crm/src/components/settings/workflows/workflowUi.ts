import { personName } from '@/components/common/AssignmentExplanation';
import { describeRule, isConditionGroup, type ConditionField, type ConditionGroup, type ConditionNode } from '@/lib/conditions/conditions';
import { moduleNavLabel } from '@/types/formConfig.types';
import type { MassFieldValue } from '@/types/massActions.types';
import type { ActionStatus, RunOutcome, WorkflowAction, WorkflowActionType, WorkflowModule, WorkflowOptions, WorkflowTrigger, WorkflowTriggerType } from '@/types/workflow.types';

export const moduleTitle = (module: WorkflowModule): string => moduleNavLabel(module);

/** "lead" from "Leads", "activity" from "Activities". */
export function recordNounOf(module: WorkflowModule): string {
    const plural = moduleNavLabel(module).toLowerCase();
    return plural.endsWith('ies') ? `${plural.slice(0, -3)}y` : plural.replace(/s$/, '');
}

export const TRIGGER_LABELS: Record<WorkflowTriggerType, string> = {
    created: 'A record is created',
    updated: 'A record is updated',
    saved: 'A record is created or updated',
    fieldChanged: 'Chosen fields change',
    date: 'A date is coming up or has passed',
};

export const ACTION_LABELS: Record<WorkflowActionType, string> = {
    setField: 'Set a field',
    assign: 'Change the owner',
    createActivity: 'Create an activity',
    sendEmail: 'Send a customer email',
    notify: 'Send an alert',
    webhook: 'Call a web address',
};

export const OUTCOME_LABELS: Record<RunOutcome, string> = { done: 'Done', partial: 'Partly done', failed: 'Failed', capped: 'Daily limit reached' };

export const OUTCOME_SX: Record<RunOutcome, object> = {
    done: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    partial: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    failed: { backgroundColor: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', borderColor: 'var(--mui-palette-error-softBorder)' },
    capped: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
};

export const STATUS_LABELS: Record<ActionStatus, string> = { done: 'Done', skipped: 'Skipped', failed: 'Failed' };

export const STATUS_COLOR: Record<ActionStatus, string> = {
    done: 'var(--mui-palette-success-main)',
    skipped: 'var(--mui-palette-text-secondary)',
    failed: 'var(--mui-palette-error-main)',
};

export const hourLabel = (hour: number): string => `${String(hour).padStart(2, '0')}:00`;

/** Triggers that run on an update, where "changed" conditions make sense. */
export const runsOnUpdate = (trigger: WorkflowTrigger): boolean => trigger.type === 'updated' || trigger.type === 'saved' || trigger.type === 'fieldChanged';

const fieldLabel = (key: string, fields: readonly ConditionField[]) => fields.find((f) => f.key === key)?.label ?? key;

/** "Status or Sales Stage changes", "3 days before Expected Close Date, from 10:00". */
export function triggerSummary(trigger: WorkflowTrigger, fields: readonly ConditionField[]): string {
    switch (trigger.type) {
        case 'fieldChanged':
            return `${trigger.fields.map((k) => fieldLabel(k, fields)).join(' or ') || 'A field'} changes`;
        case 'date': {
            const field = fieldLabel(trigger.field, fields);
            const when = trigger.days === 0 ? `On ${field}` : `${trigger.days} day${trigger.days === 1 ? '' : 's'} ${trigger.direction} ${field}`;
            return `${when}, from ${hourLabel(trigger.hour)}`;
        }
        default:
            return TRIGGER_LABELS[trigger.type];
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
            return action.value === null ? `Clear ${label}` : `Set ${label} to ${valueText(action.value)}`;
        }
        case 'assign':
            return `Change ${options?.ownerLabel ?? 'the owner'} to ${personName(action.username)}`;
        case 'createActivity': {
            const type = options?.activityTypes.find((t) => t.value === action.activityType)?.label ?? action.activityType;
            const due = action.dueInDays === 0 ? 'due the same day' : `due in ${action.dueInDays} day${action.dueInDays === 1 ? '' : 's'}`;
            const who = action.assignTo === 'owner' ? 'the owner' : personName(action.username);
            return `Create a ${type} "${action.subject}" for ${who}, ${due}`;
        }
        case 'sendEmail':
            return `Email the customer "${options?.emailTemplates?.find((t) => t.id === action.templateId)?.name ?? 'a template'}"`;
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
            return `Send the record to ${action.url}`;
    }
}

export const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;
export const labelSx = { fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.75 } as const;
export const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' } as const;
