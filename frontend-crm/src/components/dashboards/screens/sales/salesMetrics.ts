import type { RecordSetKey, SalesMetricKey } from '@/types/dashboardScreens.types';

interface MetricFace {
    label: string;
    /** What it counts, exactly. */
    tip: string;
    /** The records it counts. */
    set: RecordSetKey;
    /** What its records are, for a card with none of them. */
    noun: string;
}

/** The figures of the Sales screen, in the order its strip shows them. */
export const SALES_METRICS: Readonly<Record<SalesMetricKey, MetricFace>> = {
    won: { label: 'Won', tip: 'Grand Total of the deals won, by Closed Won On', set: 'won', noun: 'deals won' },
    leads: { label: 'New leads', tip: 'Leads, by the day they were created', set: 'leads', noun: 'new leads' },
    opportunities: { label: 'New opportunities', tip: 'Opportunities, by the day they were created', set: 'opportunities', noun: 'new opportunities' },
    quotations: { label: 'Quotations', tip: 'Quotations, by the day they were created; revisions don’t count', set: 'quotations', noun: 'quotations' },
    deals: { label: 'Deals won', tip: 'How many deals were won, by Closed Won On', set: 'won', noun: 'deals won' },
};
export const SALES_METRIC_KEYS = Object.keys(SALES_METRICS) as SalesMetricKey[];
