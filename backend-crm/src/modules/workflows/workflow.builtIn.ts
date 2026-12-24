import type { AuditEntityType } from '../../services/auditCatalog.js';
import type { WorkflowModule } from './workflow.constants.js';
import type { WorkflowTrigger } from './workflow.core.js';

/**
 * Built-in workflow rules (epic CRM-641, CRM-642): what the CRM used to do on its own in a module's code, listed in
 * Admin › Automation › Workflows as rules that ship with it. An admin can turn each off, narrow it with conditions and
 * change its settings, or reset it; a built-in rule can't be deleted, copied or run by hand.
 *
 * The stage and owner rules run **inside the record's save** (workflow.inSave.ts), in its transaction, so the form and
 * the lists show the result at once and the checks of the save see it. The notification rules (CRM-643) are asked by
 * the code that sends them. Either way the step is the module's own code (the Quote Stage rules, the owner follow,
 * the reminder sweep…); the rule decides whether it runs and with which settings. The workflow engine, which runs a
 * few seconds after a save, leaves them alone.
 *
 * Free of database imports: the catalog is read by the services of the modules whose saves run the rules.
 */

export const BUILT_IN_RULE_KEYS = [
    'lead.inProcessOnEdit',
    'quotation.advanceOpportunity',
    'quotation.reviseEarlier',
    'opportunity.quoteStages',
    'opportunity.quotationsFollowOwner',
    'opportunity.askApproval',
    'opportunity.approvalPending',
    'opportunity.approvedClosedWon',
    'opportunity.approvalReturn',
    'subOpportunity.askDealApproval',
    'subOpportunity.closeParentWhenBilled',
    'lead.channelFirstCall',
    'ticket.reopenOnReply',
    'ticket.notifyOnEmail',
    'contract.renewalNotification',
    'activity.notifyParticipants',
    'devProject.notifyUpdates',
    'devProject.testingReminder',
    'devProject.overdueReminder',
] as const;
export type BuiltInRuleKey = (typeof BUILT_IN_RULE_KEYS)[number];

/** A setting of a built-in rule: one dropdown option, a list of "this option → that option" pairs, or a whole number. */
export type BuiltInSettingKind = 'option' | 'optionMap' | 'number';

export interface BuiltInSettingInfo {
    key: string;
    kind: BuiltInSettingKind;
    label: string;
    /** `option`: the dropdown (category key) its value is an option of. */
    dropdown?: string;
    /** `optionMap`: the column heads ("Sales Stage", "Quote Stage") and the dropdown of each side. */
    fromLabel?: string;
    toLabel?: string;
    fromDropdown?: string;
    toDropdown?: string;
    /** `number`: its range and built-in value. */
    min?: number;
    max?: number;
    builtIn?: number;
}

export interface BuiltInRuleInfo {
    key: BuiltInRuleKey;
    /** `WorkflowRule.id` of its stored row. */
    id: string;
    module: WorkflowModule;
    entityType: AuditEntityType;
    /** Set when its caller has no earlier version of the record, so its conditions can't test what changed. */
    noChangeTests?: true;
    /** DTO key of the record number, for the run log (null: the module has none). */
    codeKey: string | null;
    name: string;
    description: string;
    /** The trigger the list and the editor show (the step itself is called by the save). */
    trigger: WorkflowTrigger;
    /** When it runs, in words. */
    when: string;
    /** What it does, in words. */
    does: string;
    settings: readonly BuiltInSettingInfo[];
}

/** `WorkflowRule.id` prefix of built-in rules. */
export const BUILT_IN_ID_PREFIX = 'builtin-';

const rule = (info: Omit<BuiltInRuleInfo, 'id'>): BuiltInRuleInfo => ({
    ...info,
    id: `${BUILT_IN_ID_PREFIX}${info.key.replace(/[^a-zA-Z]+/g, '-').toLowerCase()}`,
});

export const BUILT_IN_RULES: readonly BuiltInRuleInfo[] = [
    rule({
        key: 'lead.inProcessOnEdit',
        module: 'leads',
        entityType: 'Lead',
        codeKey: 'leadCode',
        name: 'Move a New lead to In Process when it is edited',
        description: 'A lead still in New moves on once someone edits it, unless the edit picks a Status itself.',
        trigger: { type: 'updated' },
        when: 'A lead whose Status is New is edited, and the edit does not pick a Status',
        does: 'Sets the Status',
        settings: [{ key: 'status', kind: 'option', label: 'Set Status to', dropdown: 'lead_status' }],
    }),
    rule({
        key: 'quotation.advanceOpportunity',
        module: 'quotations',
        entityType: 'Quotation',
        codeKey: 'quotationCode',
        name: 'Move the opportunity to Proposal/Price Quote when a quotation is created',
        description: 'Raising a quotation moves its opportunity on, unless the opportunity is closed or already at that stage.',
        trigger: { type: 'created' },
        when: 'A quotation is created on an open opportunity',
        does: "Sets the opportunity's Sales Stage",
        settings: [{ key: 'stage', kind: 'option', label: 'Set Sales Stage to', dropdown: 'opportunity_sales_stage' }],
    }),
    rule({
        key: 'quotation.reviseEarlier',
        module: 'quotations',
        entityType: 'Quotation',
        codeKey: 'quotationCode',
        name: 'Move earlier quotations to Revised when a newer one is created',
        description:
            "A new quotation on an opportunity that already has quotations (or Revise Quotation) moves the earlier ones to the Quote Stage marked Revised. Older versions stay locked either way.",
        trigger: { type: 'created' },
        when: 'A quotation is created on an opportunity that already has quotations, or a quotation is revised',
        does: 'Moves the earlier quotations to the Revised Quote Stage',
        settings: [],
    }),
    rule({
        key: 'opportunity.quoteStages',
        module: 'opportunities',
        entityType: 'Opportunity',
        codeKey: 'opportunityCode',
        name: "Move the opportunity's quotations when its Sales Stage changes",
        description: "An opportunity's quotations (except revised ones) follow its Sales Stage: each Sales Stage listed sets a Quote Stage.",
        trigger: { type: 'fieldChanged', fields: ['salesStage'] },
        when: "An opportunity's Sales Stage changes to one of the stages listed",
        does: "Sets the Quote Stage of the opportunity's quotations",
        settings: [
            {
                key: 'stages',
                kind: 'optionMap',
                label: 'Quote Stage for each Sales Stage',
                fromLabel: 'Sales Stage',
                toLabel: 'Quote Stage',
                fromDropdown: 'opportunity_sales_stage',
                toDropdown: 'quote_stage',
            },
        ],
    }),
    rule({
        key: 'opportunity.quotationsFollowOwner',
        module: 'opportunities',
        entityType: 'Opportunity',
        codeKey: 'opportunityCode',
        name: "Give the opportunity's quotations to its new owner",
        description: 'When Assigned To changes, the quotations the previous owner held move to the new owner. A quotation given to someone else stays with them.',
        trigger: { type: 'ownerChanged' },
        when: "An opportunity's Assigned To changes",
        does: "Changes Assigned To on the quotations the previous owner held",
        settings: [],
    }),
    rule({
        key: 'opportunity.askApproval',
        module: 'opportunities',
        entityType: 'Opportunity',
        codeKey: 'opportunityCode',
        name: 'Ask to send an opportunity for approval when it is changed to Closed Won',
        description:
            'Only for an opportunity that needs approval (Admin › Approvals, for example a discount over the limit). An opportunity billed in parts is also asked about when a sub-opportunity is marked Closed Won (a rule of Sub-opportunities); otherwise, at any other Sales Stage, it asks nothing and nothing is held. Off, or when the conditions set here are not met: the opportunity closes as won without approval.',
        trigger: { type: 'fieldChanged', fields: ['salesStage'] },
        when: 'An opportunity that needs approval is saved as Closed Won',
        does: 'Holds the save and asks to send it for approval, or to go back and change it',
        settings: [],
    }),
    rule({
        key: 'opportunity.approvalPending',
        module: 'opportunities',
        entityType: 'Opportunity',
        codeKey: 'opportunityCode',
        name: 'Move a Closed Won opportunity to Approval Pending when it is sent for approval',
        description:
            'A deal closed as won that needs approval (Admin › Approvals) waits at this Sales Stage while its request is pending. Off: the deal keeps the Sales Stage it had, and someone closes it once it is approved.',
        trigger: { type: 'fieldChanged', fields: ['approvalStatus'] },
        when: 'An opportunity is sent for approval as it is saved as Closed Won',
        does: 'Sets the Sales Stage until the request is decided',
        settings: [{ key: 'stage', kind: 'option', label: 'Set Sales Stage to', dropdown: 'opportunity_sales_stage' }],
    }),
    rule({
        key: 'opportunity.approvedClosedWon',
        noChangeTests: true,
        module: 'opportunities',
        entityType: 'Opportunity',
        codeKey: 'opportunityCode',
        name: 'Move the opportunity to Closed Won when it is approved',
        description:
            'For a deal the rule "Move a Closed Won opportunity to Approval Pending" is holding. Everything a move to Closed Won checks still applies; when it is refused, the deal stays where it is, the run log says why and the person who asked is told. Off: someone closes the deal once it is approved.',
        trigger: { type: 'fieldChanged', fields: ['approvalStatus'] },
        when: 'The approval request of an opportunity waiting to be Closed Won is approved',
        does: 'Sets the Sales Stage to Closed Won',
        settings: [],
    }),
    rule({
        key: 'opportunity.approvalReturn',
        noChangeTests: true,
        module: 'opportunities',
        entityType: 'Opportunity',
        codeKey: 'opportunityCode',
        name: 'Move the opportunity back to its previous Sales Stage when its approval is rejected or recalled',
        description:
            'For a deal the rule "Move a Closed Won opportunity to Approval Pending" is holding: it goes back to the Sales Stage it had before Closed Won, also when the request is cancelled because approvals or the process were turned off. A deal that was created as Closed Won has no earlier stage and goes to the one set here.',
        trigger: { type: 'fieldChanged', fields: ['approvalStatus'] },
        when: 'The approval request of an opportunity waiting to be Closed Won is rejected, recalled or cancelled',
        does: 'Sets the Sales Stage it had before',
        settings: [{ key: 'stage', kind: 'option', label: 'Sales Stage when there is no earlier one', dropdown: 'opportunity_sales_stage' }],
    }),
    rule({
        key: 'subOpportunity.askDealApproval',
        module: 'sub-opportunities',
        entityType: 'SubOpportunity',
        codeKey: 'subOpportunityCode',
        name: 'Ask to send the opportunity for approval when a sub-opportunity is marked Closed Won',
        description:
            "Only for an opportunity that needs approval to be Closed Won (Admin › Approvals, for example over the discount policy). The whole opportunity is checked, not the part being billed, so its first sub-opportunity asks and the next ones don't once it is approved, unless what was approved changes. Off, or when the conditions set here are not met: the sub-opportunity is marked Closed Won, and the opportunity is only asked about when it is changed to Closed Won itself.",
        trigger: { type: 'fieldChanged', fields: ['status'] },
        when: 'A sub-opportunity of an opportunity that needs approval is marked Closed Won',
        does: 'Holds it and asks to send the opportunity for approval',
        settings: [],
    }),
    rule({
        key: 'subOpportunity.closeParentWhenBilled',
        module: 'sub-opportunities',
        entityType: 'SubOpportunity',
        codeKey: 'subOpportunityCode',
        name: 'Move the opportunity to Closed Won once its sub-opportunities bill every line',
        description:
            "When a sub-opportunity is marked Closed Won and the opportunity's Billing Status becomes Fully billed (every line billed in full on Closed Won sub-opportunities), the opportunity moves to Closed Won. An opportunity already Closed Won is left as it is. Off: the opportunity stays at its Sales Stage until someone moves it.",
        trigger: { type: 'fieldChanged', fields: ['status'] },
        when: "A sub-opportunity is marked Closed Won and its opportunity's lines are all billed",
        does: "Sets the opportunity's Sales Stage to Closed Won",
        settings: [],
    }),
    rule({
        key: 'lead.channelFirstCall',
        module: 'leads',
        entityType: 'Lead',
        codeKey: 'leadCode',
        name: 'Schedule the first call of a lead from IndiaMART or a web form',
        description: 'A lead that arrives from an outside channel gets its next follow-up a set number of working minutes later (Admin › Business Hours), so its owner calls back quickly. Off: the lead arrives without a follow-up.',
        trigger: { type: 'created' },
        when: 'A lead arrives from IndiaMART or a web form',
        does: 'Sets its Next Followup Date and time',
        settings: [{ key: 'minutes', kind: 'number', label: 'Working minutes after it arrives', min: 5, max: 10080, builtIn: 30 }],
    }),
    rule({
        key: 'ticket.reopenOnReply',
        noChangeTests: true,
        module: 'tickets',
        entityType: 'Ticket',
        codeKey: 'ticketNumber',
        name: 'Reopen a Resolved ticket when the customer replies by email',
        description: "A customer's email reply on a Resolved ticket reopens it. Off: the reply is filed on the ticket and it stays Resolved. A reply on a Closed ticket always opens a new one.",
        trigger: { type: 'updated' },
        when: 'A customer replies by email on a Resolved ticket',
        does: 'Sets the Ticket Status',
        settings: [{ key: 'status', kind: 'option', label: 'Set Ticket Status to', dropdown: 'ticket_status' }],
    }),
    rule({
        key: 'ticket.notifyOnEmail',
        noChangeTests: true,
        module: 'tickets',
        entityType: 'Ticket',
        codeKey: 'ticketNumber',
        name: 'Notify the team when an email opens a ticket or a customer replies',
        description: "An email to a helpdesk team's support address that opens a ticket notifies the team's lead and members; a customer's reply notifies the ticket's assignee, else the team. Channels and muting are in Admin › Notifications.",
        trigger: { type: 'saved' },
        when: 'An email opens a ticket, or a customer replies on one',
        does: "Notifies the helpdesk team (new ticket) or the ticket's assignee (reply)",
        settings: [],
    }),
    rule({
        key: 'contract.renewalNotification',
        noChangeTests: true,
        module: 'contracts',
        entityType: 'Contract',
        codeKey: 'contractNumber',
        name: "Notify the owner on the contract's Renewal Reminder Date",
        description: 'The contract\'s owner is notified when its Renewal Reminder Date arrives (the days before the End Date are set in Form Builder › Contracts › Renewal Rules). Channels and muting are in Admin › Notifications.',
        trigger: { type: 'date', field: 'renewalReminderDate', days: 0, direction: 'before', hour: 11 },
        when: "A contract's Renewal Reminder Date arrives",
        does: 'Notifies its owner (Assigned To)',
        settings: [],
    }),
    rule({
        key: 'activity.notifyParticipants',
        noChangeTests: true,
        module: 'activities',
        entityType: 'Activity',
        codeKey: null,
        name: 'Notify the new owner and invited colleagues of an activity',
        description: 'Someone who is given an activity by another person, or invited to one, is notified. Channels and muting are in Admin › Notifications.',
        trigger: { type: 'saved' },
        when: 'An activity is assigned to someone by another person, or a colleague is invited to it',
        does: 'Notifies the new owner and the newly invited colleagues',
        settings: [],
    }),
    rule({
        key: 'devProject.notifyUpdates',
        noChangeTests: true,
        module: 'development-projects',
        entityType: 'DevelopmentProject',
        codeKey: 'projectNumber',
        name: 'Notify the creator and the developer of what happens on a project',
        description:
            'A new project, a question or its answer, changed requirements, a new developer, a version sent, a test result, and a project put on hold, resumed, cancelled, closed or reopened: the creator or the developer it concerns gets a notification and an email. Nobody hears of their own action.',
        trigger: { type: 'saved' },
        when: 'Something happens on a development project',
        does: 'Notifies and emails its creator or its developer, whoever it concerns',
        settings: [],
    }),
    rule({
        key: 'devProject.testingReminder',
        noChangeTests: true,
        module: 'development-projects',
        entityType: 'DevelopmentProject',
        codeKey: 'projectNumber',
        name: 'Remind the creator when a version waits for its test',
        description: 'A version still Waiting for its test after a set number of working days: the creator of the project is reminded, once per version (notification and email).',
        trigger: { type: 'updated' },
        when: 'A version has waited for its test',
        does: "Reminds the project's creator",
        settings: [{ key: 'days', kind: 'number', label: 'Working days a version waits', min: 1, max: 30, builtIn: 2 }],
    }),
    rule({
        key: 'devProject.overdueReminder',
        noChangeTests: true,
        module: 'development-projects',
        entityType: 'DevelopmentProject',
        codeKey: 'projectNumber',
        name: 'Remind the creator and the developer when a project is past its Expected Close Date',
        description: 'A running project (not Deployed, Project Closed, Cancelled or On Hold) past its Expected Close Date: its creator and its developer are reminded every working day (notification and email).',
        trigger: { type: 'date', field: 'expectedCloseDate', days: 1, direction: 'after', hour: 9 },
        when: 'A running project is past its Expected Close Date',
        does: 'Reminds its creator and its developer every working day',
        settings: [],
    }),
];

const BY_KEY = new Map(BUILT_IN_RULES.map((r) => [r.key, r]));
const BY_ID = new Map(BUILT_IN_RULES.map((r) => [r.id, r]));

export const builtInRule = (key: BuiltInRuleKey): BuiltInRuleInfo => BY_KEY.get(key) as BuiltInRuleInfo;
/** The built-in rule stored under this rule id; undefined for an admin's own rule. */
export const builtInRuleById = (id: string): BuiltInRuleInfo | undefined => BY_ID.get(id);
/** Rule ids the workflow engine never runs: their step runs inside the save. */
export const IN_SAVE_RULE_IDS: readonly string[] = BUILT_IN_RULES.map((r) => r.id);

/** A built-in rule's stored settings: an option value, pairs of option values, or a number. Absent keys = the built-in ones. */
export type BuiltInSettingValue = string | number | { from: string; to: string }[];
export type BuiltInSettings = Record<string, BuiltInSettingValue>;

const isPair = (value: unknown): value is { from: string; to: string } =>
    Boolean(value) && typeof value === 'object' && typeof (value as { from?: unknown }).from === 'string' && typeof (value as { to?: unknown }).to === 'string';

/** Settings as stored (`WorkflowRule.settingsJson`), keeping only the rule's own keys in their shape. Pure. */
export function parseBuiltInSettings(info: BuiltInRuleInfo, json: string | null | undefined): BuiltInSettings {
    if (!json) return {};
    let raw: unknown;
    try {
        raw = JSON.parse(json);
    } catch {
        return {};
    }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: BuiltInSettings = {};
    for (const setting of info.settings) {
        const value = (raw as Record<string, unknown>)[setting.key];
        if (setting.kind === 'option' && typeof value === 'string' && value.trim()) out[setting.key] = value;
        if (setting.kind === 'optionMap' && Array.isArray(value)) out[setting.key] = value.filter(isPair).map((p) => ({ from: p.from, to: p.to }));
        if (setting.kind === 'number' && typeof value === 'number' && Number.isInteger(value)) out[setting.key] = value;
    }
    return out;
}

/** The rule's settings with option `from` of dropdown `dropdown` renamed to `to`. Pure. */
export function renameInBuiltInSettings(info: BuiltInRuleInfo, settings: BuiltInSettings, dropdown: string, from: string, to: string): BuiltInSettings {
    const out: BuiltInSettings = { ...settings };
    for (const setting of info.settings) {
        const value = settings[setting.key];
        if (typeof value === 'string') {
            if (setting.dropdown === dropdown && value === from) out[setting.key] = to;
        } else if (Array.isArray(value)) {
            out[setting.key] = value.map((p) => ({
                from: setting.fromDropdown === dropdown && p.from === from ? to : p.from,
                to: setting.toDropdown === dropdown && p.to === from ? to : p.to,
            }));
        }
    }
    return out;
}
