import { useMemo } from 'react';
import { useFormConfigs } from '@/hooks/queries/useFormConfigs';
import { QUOTE_STAGES, type Quotation } from '@/types/quotation.types';
import { findCategory } from '@/utils/formConfig';
import { rupeeFactor } from '@/lib/currencies';
import { BUILT_IN_QUOTE_STAGES, QUOTE_STAGE_RULES, quoteStagesByRule, startingQuoteStage, type QuoteStageRule } from '@/utils/quoteStageRules';
import type { DefaultScorecard, ScorecardAmount } from '../common/scorecard/scorecardItems';
import { LINE_ITEM_CARD_AMOUNTS, useDropdownScorecard } from '../common/scorecard/stageScorecard';

/** Dropdown category of the Quote Stage field. */
export const QUOTE_STAGE_CATEGORY = 'quote_stage';

/**
 * Card color of each automatic quote stage (scorecard palette names), close to the old CRM's cards where it had the
 * stage. Keyed by the option's rule, which stays with it when an admin renames it (CRM-239).
 */
const QUOTE_STAGE_RULE_COLORS: Readonly<Record<QuoteStageRule, string>> = {
    draft: 'Sky',
    negotiation: 'Yellow',
    confirmed: 'Green',
    on_hold: 'Orange',
    closed_lost: 'Red',
    revised: 'Brown',
};

/** The Quote Stage dropdown's options (undefined until the form configuration loads). */
function useQuoteStageOptions() {
    const configs = useFormConfigs();
    return findCategory(configs, QUOTE_STAGE_CATEGORY)?.options;
}

/**
 * The stage a new quotation starts at (the server sets it, CRM-246): the option with the "new quote" rule, whatever
 * an admin renamed it to, else the dropdown's default, else Draft.
 */
export function useStartingQuoteStage(): string {
    const options = useQuoteStageOptions();
    return useMemo(() => startingQuoteStage(options), [options]);
}

/**
 * Totals the quote stage cards can show, in the order of the scorecard's currency dropdown. The first (Grand
 * Total) is the default, saved as no currency field; the API lists the others for `quotations` in
 * BUILT_IN_SCORECARD_AMOUNTS (backend scorecard.validator.ts). Each quotation counts in rupees at the rate it was
 * saved with (CRM-292), as the API's summary does.
 */
export const QUOTATION_CARD_AMOUNTS: readonly ScorecardAmount<Quotation>[] = (
    [
        LINE_ITEM_CARD_AMOUNTS.grandTotal,
        LINE_ITEM_CARD_AMOUNTS.totalAmount,
        LINE_ITEM_CARD_AMOUNTS.subtotal,
        LINE_ITEM_CARD_AMOUNTS.actualBeforeTax,
        LINE_ITEM_CARD_AMOUNTS.totalDiscount,
        LINE_ITEM_CARD_AMOUNTS.totalTax,
        LINE_ITEM_CARD_AMOUNTS.subtotalPlusTax,
        LINE_ITEM_CARD_AMOUNTS.lumpSumDiscount,
        LINE_ITEM_CARD_AMOUNTS.roundOffAmount,
    ] as const
).map((amount) => ({ ...amount, of: (row: Quotation) => amount.of(row) * rupeeFactor(row.currency, row.exchangeRate) }));

/**
 * The Quotations list's cards until an admin saves a scorecard: one per active quote stage, in the admin's order.
 * Stages added by an admin get the next palette color no other stage uses.
 */
export function useQuoteStageScorecard(): DefaultScorecard {
    const options = useQuoteStageOptions();
    const colors = useMemo(() => {
        // Before the configuration loads the cards show the built-in stages, which carry their rules' colors.
        const byRule = options ? quoteStagesByRule(options) : new Map(QUOTE_STAGE_RULES.map((rule) => [rule, BUILT_IN_QUOTE_STAGES[rule]]));
        const out: Record<string, string> = {};
        for (const [rule, value] of byRule) out[value] = QUOTE_STAGE_RULE_COLORS[rule];
        return out;
    }, [options]);
    return useDropdownScorecard('quoteStage', QUOTE_STAGE_CATEGORY, QUOTE_STAGES, colors);
}
