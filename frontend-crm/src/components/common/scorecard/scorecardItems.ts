import type React from 'react';
import type { CrmModuleKey } from '@/types/formConfig.types';
import type { ScorecardConfig, ScorecardOption } from '@/types/scorecard.types';
import type { StatusSummaryItem } from '../StatusSummaryCards';
import { scorecardOptionLooks } from './scorecardIcons';
import { formatScorecardAmount, scorecardCardOptions, type ResolvedScorecard } from './scorecardUtils';

/** Id of the "All" card. */
export const SCORECARD_ALL_ID = '__all__';

/** Cards a screen shows until an admin saves a scorecard: a dropdown field and a color per option. */
export type DefaultScorecard = Pick<ScorecardConfig, 'fieldKey' | 'options'>;

/** A money value the module's list works out from each record (not a form field), e.g. a deal's Grand Total. */
export interface ScorecardAmount<T> {
    /** Saved as the scorecard's `currencyFieldKey`: `builtin.<name>`, listed by the API (BUILT_IN_SCORECARD_AMOUNTS). */
    key: string;
    /** Shown above each total and in the currency dropdown, e.g. "Actual (Before Tax)". */
    label: string;
    of: (row: T) => number;
    /** The form field this total reads (e.g. `contractValue`); the currency dropdown doesn't list that field again. */
    fieldKey?: string;
}

/**
 * A screen's default cards as a scorecard config. The list column / drawer colors stay off: they are admin
 * choices that read the saved scorecard.
 */
export function defaultScorecardConfig(module: CrmModuleKey, defaults: DefaultScorecard): ScorecardConfig {
    return {
        module,
        ...defaults,
        currencyFieldKey: null,
        listViewColor: false,
        drawerViewColor: false,
        enabled: true,
        allLabel: null,
        version: 0,
        updatedBy: null,
        updatedAt: '',
    };
}

export interface ScorecardCards {
    /** "All" first, then one card per shown option, in the admin's order. */
    items: StatusSummaryItem<string>[];
    /** The options that have a card. */
    shown: ScorecardOption[];
    /** The cards show a labelled money line (the screen has built-in totals and a total applies). */
    withAmount: boolean;
}

/**
 * Card counts worked out by the server (lists that filter in SQL): records per value of the scorecard field and
 * the total of its currency field.
 */
export interface ScorecardCounts {
    /** Records (and their currency total) per field value ('' = empty). */
    byValue: ReadonlyMap<string, { count: number; amount: number }>;
    total: number;
    totalAmount: number;
}

/**
 * The cards of a scorecard over `rows` (or the server's `counts`): count, share and (optionally) a money total per
 * option. Used by the list screens and by the List Scorecards preview, so both draw exactly the same cards.
 */
export function buildScorecardCards<T>({
    scorecard,
    rows,
    allLabel,
    allIcon,
    amounts,
    counts: serverCounts,
}: {
    scorecard: ResolvedScorecard;
    rows: readonly T[];
    /** Counts from the server: used instead of counting `rows` (pass `[]` as rows). Amounts are the currency field's. */
    counts?: ScorecardCounts;
    allLabel: string;
    allIcon: React.ReactNode;
    /** The screen's built-in totals (the first is the default); without them a currency total is the hint line. */
    amounts?: readonly ScorecardAmount<T>[];
}): ScorecardCards {
    const shown = scorecardCardOptions(scorecard).filter((o) => !o.hidden);

    // The admin's currency pick: an amount form field, else one of the built-in totals, else the default total.
    const builtInAmount = amounts?.length ? (amounts.find((a) => a.key === scorecard.config.currencyFieldKey) ?? amounts[0]) : undefined;
    const amountOf: ((row: T) => number) | null = scorecard.currencyField ? scorecard.amountOf : (builtInAmount?.of ?? null);
    const amountLabel = scorecard.currencyField?.label ?? builtInAmount?.label;
    // Screens with built-in totals show every total as a labelled line under the count; others keep a currency
    // total as the card's hint line.
    const withAmount = Boolean(amounts?.length) && Boolean(amountOf);

    const counts = new Map<string, number>();
    const totals = new Map<string, number>();
    let grandTotal = 0;
    let allCount = rows.length;
    if (serverCounts) {
        // SQL groups case-insensitively and ignores trailing spaces: match the options the same way.
        const key = (value: string) => value.trim().toLowerCase();
        const byKey = new Map<string, { count: number; amount: number }>();
        for (const [value, c] of serverCounts.byValue) {
            const prev = byKey.get(key(value)) ?? { count: 0, amount: 0 };
            byKey.set(key(value), { count: prev.count + c.count, amount: prev.amount + c.amount });
        }
        for (const option of shown) {
            const c = byKey.get(key(option.value));
            if (c) {
                counts.set(option.value, c.count);
                totals.set(option.value, c.amount);
            }
        }
        grandTotal = serverCounts.totalAmount;
        allCount = serverCounts.total;
    } else {
        for (const row of rows) {
            const value = scorecard.valueOf(row);
            const rowAmount = amountOf ? amountOf(row) : 0;
            counts.set(value, (counts.get(value) ?? 0) + 1);
            totals.set(value, (totals.get(value) ?? 0) + rowAmount);
            grandTotal += rowAmount;
        }
    }
    const looks = scorecardOptionLooks(shown.map((option) => scorecard.labelOf(option.value)));
    /** Amount line, or the hint (a currency total replaces the hint on screens without the amount line). */
    const money = (hint: string | undefined, total: number): Pick<StatusSummaryItem, 'hint' | 'amount' | 'amountLabel'> => {
        if (withAmount) return { amount: formatScorecardAmount(total), amountLabel };
        return { hint: scorecard.currencyField ? formatScorecardAmount(total) : hint };
    };
    const items: StatusSummaryItem<string>[] = [
        {
            id: SCORECARD_ALL_ID,
            label: allLabel,
            count: allCount,
            tone: 'brand',
            icon: allIcon,
            ...money(`By ${scorecard.field.label}`, grandTotal),
        },
        ...shown.map((option, index) => ({
            id: option.value,
            label: scorecard.labelOf(option.value),
            count: counts.get(option.value) ?? 0,
            color: option.color,
            icon: looks[index].icon,
            ...money(looks[index].hint, totals.get(option.value) ?? 0),
        })),
    ];
    return { items, shown, withAmount };
}

/** A server-side list's summary groups (POST /api/<module>/summary) as scorecard counts. */
export function scorecardCountsFromSummary(summary: {
    groups: readonly { value: string; count: number; amount: number }[];
    groupTotal: number;
    groupTotalAmount: number;
}): ScorecardCounts {
    return {
        byValue: new Map(summary.groups.map((g) => [g.value, { count: g.count, amount: g.amount }])),
        total: summary.groupTotal,
        totalAmount: summary.groupTotalAmount,
    };
}
