import type { RecordField, RecordSetKey, SalesMetricKey, SalesScreenDto } from '@/types/dashboardScreens.types';
import type { ReportModule } from '@/types/report.types';

/** What the sales dashlets are made of: the figures, what those are broken down by, and the lists of what needs a push. */

interface MetricFace {
    label: string;
    /** What it counts, exactly. */
    tip: string;
    /** The records it counts, and their module. */
    set: RecordSetKey;
    module: ReportModule;
    /** What its records are, for a card with none of them. */
    noun: string;
}

/** The figures, in the order they stand over the chart. */
export const SALES_METRICS: Readonly<Record<SalesMetricKey, MetricFace>> = {
    won: { label: 'Won', tip: 'Grand Total of the deals won, by Closed Won On', set: 'won', module: 'opportunities', noun: 'deals won' },
    leads: { label: 'New leads', tip: 'Leads, by the day they were created', set: 'leads', module: 'leads', noun: 'new leads' },
    opportunities: { label: 'New opportunities', tip: 'Opportunities, by the day they were created', set: 'opportunities', module: 'opportunities', noun: 'new opportunities' },
    quotations: { label: 'Quotations', tip: 'Quotations, by the day they were created; revisions don’t count', set: 'quotations', module: 'quotations', noun: 'quotations' },
    deals: { label: 'Deals won', tip: 'How many deals were won, by Closed Won On', set: 'won', module: 'opportunities', noun: 'deals won' },
};
export const SALES_METRIC_KEYS = Object.keys(SALES_METRICS) as SalesMetricKey[];

/** What a figure is made up of, and what a row without a value is called. */
export const BREAKDOWNS = {
    sources: { field: 'source', unset: 'No source' },
    people: { field: 'owner', unset: 'Unassigned' },
    categories: { field: 'category', unset: 'No category' },
} as const satisfies Record<string, { field: RecordField; unset: string }>;
export type BreakdownKey = keyof typeof BREAKDOWNS;

/** The lists of what is about to slip away. */
export const PUSH_LISTS = ['quiet', 'expiring'] as const;
export type PushList = (typeof PUSH_LISTS)[number];
/** Rows of a list that stand as tall as the stages of the pipeline beside it (44 px a stage; 56 px a row, and 38 for the button under them). */
export const rowsBeside = ({ pipeline }: Pick<SalesScreenDto, 'pipeline'>): number | undefined => pipeline ? Math.min(8, Math.max(4, Math.round((pipeline.stages.length * 44 - 38) / 56))) : undefined;
/** The ones of `lists` the viewer's role shows. */
export const openPushLists = (data: Pick<SalesScreenDto, PushList>, lists: readonly PushList[]): PushList[] => lists.filter((key) => data[key] !== null);
