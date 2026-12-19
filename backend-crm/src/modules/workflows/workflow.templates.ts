import type { ConditionField } from '../conditions/core/conditions.js';
import { MERGE_MODULES } from '../merge-fields/core/mergeFields.js';
import { CONTRACT_DEFAULT_STATUS } from '../contracts/contract.validator.js';
import { CLOSED_WON_STAGE } from '../opportunities/opportunity.tallySerials.js';
import { CLOSED_WON } from '../sub-opportunities/subOpportunity.billing.js';
import { DEFAULT_DAILY_CAP, type CreateRecordModule, type WorkflowModule } from './workflow.constants.js';
import type { CreateRecordField, WorkflowAction, WorkflowRuleDef } from './workflow.core.js';
import type { CreateTarget } from './workflow.create.js';

/**
 * Rule templates (CRM-637): ready-made rules an admin starts from ("Add rule › From a template"). Each opens in the rule
 * editor unsaved, to be changed and saved like a new rule; only the templates the module can use are offered (an
 * owner, activity types, the date field). Pure, unit tested in workflow.test.ts.
 */

export type WorkflowRuleDraft = Omit<WorkflowRuleDef, 'id' | 'module' | 'savedOn'>;

export interface WorkflowTemplate {
    key: string;
    name: string;
    /** What the rule does, in a sentence. */
    description: string;
    rule: WorkflowRuleDraft;
}

/** What the module offers, from the editor's options. */
export interface TemplateContext {
    module: WorkflowModule;
    /** "lead", "leads". */
    noun: string;
    plural: string;
    fields: readonly ConditionField[];
    hasOwner: boolean;
    /** Whether a rule may change the owner (not a sub-opportunity's, which is its opportunity's). */
    ownerSettable: boolean;
    /** Whether its records can be deleted (sub-opportunities never are). */
    deletable: boolean;
    /** Activity types "Create an activity" offers (empty: the module's records have no activities). */
    activityTypes: readonly { value: string }[];
    /** What "Create a record" can make from the module's records (CRM-645); none: no templates that create one. */
    createTargets?: readonly CreateTarget[];
}

/** Date fields a reminder template counts from, per module: the field, days before it, what it is. */
const DATE_REMINDERS: Partial<Record<WorkflowModule, { field: string; days: number; name: string; title: string }>> = {
    contracts: { field: 'endDate', days: 30, name: 'Contract renewal reminder', title: 'A contract ends in 30 days' },
    quotations: { field: 'validUntil', days: 2, name: 'Quotation about to expire', title: 'A quotation expires in 2 days' },
    opportunities: { field: 'expectedCloseDate', days: 7, name: 'Deal closing soon', title: 'An opportunity is due to close in 7 days' },
    'development-projects': { field: 'expectedCloseDate', days: 3, name: 'Project due soon', title: 'A development project is due in 3 days' },
};

/** Days without a change after which the weekly nudge names a record. */
const UNTOUCHED_DAYS = 30;

const draft = (name: string, rule: Pick<WorkflowRuleDraft, 'trigger' | 'actions'> & Partial<WorkflowRuleDraft>): WorkflowRuleDraft => ({
    name,
    description: null,
    isActive: true,
    conditions: { match: 'all', conditions: [] },
    elseActions: [],
    stopLater: false,
    runOnce: false,
    dailyCap: DEFAULT_DAILY_CAP,
    logSkipped: false,
    ...rule,
});

/**
 * "Create a record" copied from the rule's record (CRM-645), with `set` and a row for each other required field of the
 * new record's form the copy and the owner don't fill: a dropdown's first option, a date of today, else blank (the
 * editor asks for it). Null when the module's records can't be copied into one.
 */
function copyAction(targets: readonly CreateTarget[] | undefined, module: CreateRecordModule, set: CreateRecordField[]): WorkflowAction | null {
    const target = targets?.find((t) => t.module === module);
    if (!target?.copy) return null;
    const known = new Set(target.fields.map((f) => f.key));
    const fields = set.filter((f) => known.has(f.fieldKey));
    const filled = new Set([...target.copy.covers, ...fields.map((f) => f.fieldKey), 'assignedTo']);
    for (const field of target.fields) {
        if (!field.isRequired || filled.has(field.key)) continue;
        const date = field.fieldType === 'date' || field.fieldType === 'datetime';
        fields.push({ fieldKey: field.key, value: date ? '' : (field.options[0] ?? ''), days: date ? 0 : null });
    }
    return { type: 'createRecord', targetModule: module, fields, copy: true, products: [] };
}

const notifyOwner = (title: string, message: string, manager = false): WorkflowAction => ({ type: 'notify', owner: true, manager, users: [], roleIds: [], title, message });

/** The templates a module can use, in the order the picker lists them. */
export function workflowTemplates(ctx: TemplateContext): WorkflowTemplate[] {
    const merge = MERGE_MODULES[ctx.module];
    // The record in merge text: its number ("{{lead.leadCode}}") when the module numbers its records.
    const it = merge?.codeField ? `{{${merge.key}.${merge.codeField}}}` : `This ${ctx.noun}`;
    const out: WorkflowTemplate[] = [];
    const add = (key: string, description: string, rule: WorkflowRuleDraft) => out.push({ key, name: rule.name, description, rule });

    if (ctx.hasOwner && ctx.activityTypes.length > 0) {
        add(
            'new-record-follow-up',
            `When a ${ctx.noun} is created, give its owner a ${ctx.activityTypes[0].value.toLowerCase()} to do the next day.`,
            draft(`Follow up on every new ${ctx.noun}`, {
                trigger: { type: 'created' },
                actions: [
                    {
                        type: 'createActivity',
                        activityType: ctx.activityTypes[0].value,
                        subject: merge?.codeField ? `Follow up on ${it}` : `Follow up on the new ${ctx.noun}`,
                        dueInDays: 1,
                        assignTo: 'owner',
                        username: null,
                        remarks: null,
                    },
                ],
            }),
        );
    }
    if (ctx.ownerSettable) {
        add(
            'assigned-alert',
            `When a ${ctx.noun} gets a new owner, alert the new owner.`,
            draft(`Tell the new owner`, {
                trigger: { type: 'ownerChanged' },
                actions: [notifyOwner(`A ${ctx.noun} was assigned to you`, `${it} is now yours.`)],
            }),
        );
    }
    const reminder = DATE_REMINDERS[ctx.module];
    const dateField = reminder && ctx.fields.find((f) => f.key === reminder.field && f.kind === 'date');
    if (reminder && dateField && ctx.hasOwner) {
        add(
            'date-reminder',
            `${reminder.days} days before ${dateField.label}, alert the owner at 9 AM.`,
            draft(reminder.name, {
                trigger: { type: 'date', field: reminder.field, days: reminder.days, direction: 'before', hour: 9 },
                actions: [notifyOwner(reminder.title, `${it}: ${dateField.label} is in ${reminder.days} days.`)],
            }),
        );
    }
    if (ctx.hasOwner && ctx.fields.some((f) => f.key === 'unmodifiedDays')) {
        add(
            'untouched-weekly',
            `Every Monday at 9 AM, alert the owner of each ${ctx.noun} nobody changed for ${UNTOUCHED_DAYS} days.`,
            draft(`Weekly nudge on untouched ${ctx.plural}`, {
                trigger: { type: 'schedule', frequency: 'weekly', dayOfPeriod: 1, hour: 9 },
                conditions: { match: 'all', conditions: [{ field: 'unmodifiedDays', op: 'gt', value: String(UNTOUCHED_DAYS) }] },
                actions: [notifyOwner(`No change for ${UNTOUCHED_DAYS} days`, `${it} hasn't changed for ${UNTOUCHED_DAYS} days.`)],
            }),
        );
    }
    const contract = ctx.module === 'opportunities' ? copyAction(ctx.createTargets, 'contracts', [
        { fieldKey: 'status', value: CONTRACT_DEFAULT_STATUS, days: null },
        { fieldKey: 'startDate', value: '', days: 0 },
    ]) : null;
    if (contract) {
        add(
            'closed-won-contract',
            'When an opportunity is marked Closed Won, create its contracts: one for each Contract Title of its products, with its organization, contact, invoice and Tally serial.',
            draft('Create a contract when an opportunity is Closed Won', {
                trigger: { type: 'fieldChanged', fields: ['salesStage'] },
                conditions: { match: 'all', conditions: [{ field: 'salesStage', op: 'equals', value: CLOSED_WON_STAGE }] },
                actions: [contract],
            }),
        );
    }
    const renewal = ctx.module === 'contracts' && ctx.fields.some((f) => f.key === 'endDate' && f.kind === 'date') ? copyAction(ctx.createTargets, 'opportunities', []) : null;
    if (renewal) {
        add(
            'renewal-opportunity',
            '30 days before the Contract End Date, open a renewal opportunity for the same customer and product, with its Tally serial.',
            draft('Open a renewal opportunity', {
                trigger: { type: 'date', field: 'endDate', days: 30, direction: 'before', hour: 9 },
                actions: [renewal],
            }),
        );
    }
    if (ctx.module === 'sub-opportunities') {
        add(
            'invoice-raised-alert',
            'When a sub-opportunity is marked Closed Won, alert the opportunity\'s owner and their manager.',
            draft('Alert when an invoice is raised', {
                trigger: { type: 'fieldChanged', fields: ['status'] },
                conditions: { match: 'all', conditions: [{ field: 'status', op: 'equals', value: CLOSED_WON }] },
                actions: [notifyOwner('A sub-opportunity was marked Closed Won', `${it}: invoice {{subOpportunity.invoiceNo}} is raised.`, true)],
            }),
        );
    }
    if (ctx.hasOwner && ctx.deletable) {
        add(
            'deleted-alert',
            `When a ${ctx.noun} is deleted, alert its owner and their manager.`,
            draft(`Alert when a ${ctx.noun} is deleted`, {
                trigger: { type: 'deleted' },
                actions: [notifyOwner(`A ${ctx.noun} was deleted`, `${it} was moved to the Recycle bin.`, true)],
            }),
        );
    }
    add(
        'send-to-system',
        `When a ${ctx.noun} is created or updated, send it to another system's web address.`,
        draft(`Send ${ctx.plural} to another system`, {
            trigger: { type: 'saved' },
            actions: [{ type: 'webhook', url: '', method: 'POST', headers: [], body: null, signed: false, signingId: null, signingKid: null }],
        }),
    );
    return out;
}
