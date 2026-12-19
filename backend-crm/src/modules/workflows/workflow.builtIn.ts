import type { AuditEntityType } from '../../services/auditCatalog.js';
import type { WorkflowModule } from './workflow.constants.js';
import type { WorkflowTrigger } from './workflow.core.js';

/**
 * Built-in workflow rules (epic CRM-641, CRM-642): what the CRM used to do on its own in a module's code, listed in
 * Admin › Automation › Workflows as rules that ship with it. An admin can turn each off, narrow it with conditions and
 * change its settings, or reset it; a built-in rule can't be deleted, copied or run by hand.
 *
 * These rules run **inside the record's save** (workflow.inSave.ts), in its transaction, so the form and the lists
 * show the result at once and the checks of the save see it. Their step is the module's own code (the Quote Stage
 * rules, the owner follow…); the rule decides whether it runs and with which settings. The workflow engine, which
 * runs a few seconds after a save, leaves them alone.
 *
 * Free of database imports: the catalog is read by the services of the modules whose saves run the rules.
 */

export const BUILT_IN_RULE_KEYS = [
    'lead.inProcessOnEdit',
    'quotation.advanceOpportunity',
    'quotation.reviseEarlier',
    'opportunity.quoteStages',
    'opportunity.quotationsFollowOwner',
] as const;
export type BuiltInRuleKey = (typeof BUILT_IN_RULE_KEYS)[number];

/** A setting of a built-in rule: one dropdown option, or a list of "this option → that option" pairs. */
export type BuiltInSettingKind = 'option' | 'optionMap';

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
}

export interface BuiltInRuleInfo {
    key: BuiltInRuleKey;
    /** `WorkflowRule.id` of its stored row. */
    id: string;
    module: WorkflowModule;
    entityType: AuditEntityType;
    /** DTO key of the record number, for the run log. */
    codeKey: string;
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
];

const BY_KEY = new Map(BUILT_IN_RULES.map((r) => [r.key, r]));
const BY_ID = new Map(BUILT_IN_RULES.map((r) => [r.id, r]));

export const builtInRule = (key: BuiltInRuleKey): BuiltInRuleInfo => BY_KEY.get(key) as BuiltInRuleInfo;
/** The built-in rule stored under this rule id; undefined for an admin's own rule. */
export const builtInRuleById = (id: string): BuiltInRuleInfo | undefined => BY_ID.get(id);
/** Rule ids the workflow engine never runs: their step runs inside the save. */
export const IN_SAVE_RULE_IDS: readonly string[] = BUILT_IN_RULES.map((r) => r.id);

/** A built-in rule's stored settings: an option value, or pairs of option values. Absent keys = the built-in ones. */
export type BuiltInSettings = Record<string, string | { from: string; to: string }[]>;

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
        } else if (value) {
            out[setting.key] = value.map((p) => ({
                from: setting.fromDropdown === dropdown && p.from === from ? to : p.from,
                to: setting.toDropdown === dropdown && p.to === from ? to : p.to,
            }));
        }
    }
    return out;
}
