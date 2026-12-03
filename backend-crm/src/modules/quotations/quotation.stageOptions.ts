/**
 * The Quote Stage options and the automatic rule each one stands for (CRM-102, CRM-246, CRM-239). No imports, so the
 * dropdown defaults can read them; the rules themselves are in quotation.stageRules.ts.
 */

/** Dropdown category of the Quote Stage field. */
export const QUOTE_STAGE_CATEGORY_KEY = 'quote_stage';
/** Option meta key naming the automatic rule a Quote Stage option stands for. */
export const QUOTE_STAGE_RULE_META_KEY = 'quoteStageRule';

/** The automatic rules, in the built-in list order. */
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

export const DRAFT_QUOTE_STAGE = BUILT_IN_QUOTE_STAGES.draft;
export const REVISED_QUOTE_STAGE = BUILT_IN_QUOTE_STAGES.revised;

/** Every built-in Quote Stage, in list order. */
export const QUOTE_STAGE_VALUES = QUOTE_STAGE_RULES.map((rule) => BUILT_IN_QUOTE_STAGES[rule]);

/** Opportunity Sales Stage (system options, stored values) → the rule of the Quote Stage its quotations move to. */
export const QUOTE_STAGE_RULE_FOR_SALES_STAGE: Readonly<Record<string, QuoteStageRule>> = {
    Negotiation: 'negotiation',
    'On Hold': 'on_hold',
    'Closed Won': 'confirmed',
    'Closed Lost': 'closed_lost',
};

/** Rules whose stage ends a quotation (won, lost or replaced by a revision): every other stage is open. */
export const CLOSED_QUOTE_STAGE_RULES: readonly QuoteStageRule[] = ['confirmed', 'closed_lost', 'revised'];

export const isQuoteStageRule = (value: unknown): value is QuoteStageRule =>
    typeof value === 'string' && (QUOTE_STAGE_RULES as readonly string[]).includes(value);

/** Dropdown description shown in Admin › Dropdown Manager (fits DropdownCategory.description NVARCHAR(300)). */
export const QUOTE_STAGE_DESCRIPTION =
    "Set automatically: new quotations start at Draft, a newer quotation moves earlier ones to Revised, and Sales Stage Negotiation / On Hold / Closed Won / Closed Lost sets Negotiation / On Hold / Confirmed / Closed Lost. Renamed options keep their rule.";
