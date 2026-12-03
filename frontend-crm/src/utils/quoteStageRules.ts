/**
 * The automatic rule each Quote Stage option stands for (Jira CRM-102, CRM-246, CRM-239), mirrored from the backend's
 * quotation.stageOptions.ts. The options aren't locked: an admin may rename, delete and add them. Each built-in option
 * keeps its rule in `meta.quoteStageRule`, which stays with it when renamed; the server finds the option by that key.
 */

/** Option meta key naming the automatic rule a Quote Stage option stands for. */
export const QUOTE_STAGE_RULE_META_KEY = 'quoteStageRule';

export const QUOTE_STAGE_RULES = ['draft', 'negotiation', 'confirmed', 'on_hold', 'closed_lost', 'revised'] as const;
export type QuoteStageRule = (typeof QUOTE_STAGE_RULES)[number];

/** The built-in option of each rule (its value until an admin renames it). */
export const BUILT_IN_QUOTE_STAGES: Readonly<Record<QuoteStageRule, string>> = {
    draft: 'Draft',
    negotiation: 'Negotiation',
    confirmed: 'Confirmed',
    on_hold: 'On Hold',
    closed_lost: 'Closed Lost',
    revised: 'Revised',
};

/** Short badge text (Admin › Dropdown Manager) and the sentence that explains it. */
export const QUOTE_STAGE_RULE_TEXT: Readonly<Record<QuoteStageRule, { badge: string; title: string }>> = {
    draft: { badge: 'Auto: new quote', title: 'Every new quotation starts at this stage.' },
    negotiation: { badge: 'Auto: Negotiation', title: "Quotations move here when their opportunity's Sales Stage changes to Negotiation." },
    confirmed: { badge: 'Auto: Closed Won', title: "Quotations move here when their opportunity's Sales Stage changes to Closed Won." },
    on_hold: { badge: 'Auto: On Hold', title: "Quotations move here when their opportunity's Sales Stage changes to On Hold." },
    closed_lost: { badge: 'Auto: Closed Lost', title: "Quotations move here when their opportunity's Sales Stage changes to Closed Lost." },
    revised: { badge: 'Auto: revised', title: 'Earlier quotations of an opportunity move here when a newer quotation is created for it.' },
};

/** The rule in an option's meta, or null. */
export function quoteStageRuleOf(meta: Record<string, unknown> | null | undefined): QuoteStageRule | null {
    const rule = meta?.[QUOTE_STAGE_RULE_META_KEY];
    return typeof rule === 'string' && (QUOTE_STAGE_RULES as readonly string[]).includes(rule) ? (rule as QuoteStageRule) : null;
}

interface StageOption {
    value: string;
    isActive?: boolean;
    isDefault?: boolean;
    meta?: Record<string, unknown> | null;
}

/** The option value of each rule among the dropdown's active options (the first option of a rule wins). */
export function quoteStagesByRule(options: readonly StageOption[] | undefined): Map<QuoteStageRule, string> {
    const byRule = new Map<QuoteStageRule, string>();
    for (const option of options ?? []) {
        if (option.isActive === false) continue;
        const rule = quoteStageRuleOf(option.meta);
        if (rule && !byRule.has(rule)) byRule.set(rule, option.value);
    }
    return byRule;
}

/** The stage a new quotation starts at, as the server picks it: the "new quote" option, else the default, else Draft. */
export function startingQuoteStage(options: readonly StageOption[] | undefined): string {
    if (!options) return BUILT_IN_QUOTE_STAGES.draft;
    return quoteStagesByRule(options).get('draft') ?? options.find((o) => o.isActive !== false && o.isDefault)?.value ?? BUILT_IN_QUOTE_STAGES.draft;
}
