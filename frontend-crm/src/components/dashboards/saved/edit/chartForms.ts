import type { ReportChart, SummaryGroup } from '@/types/report.types';

/**
 * The forms a card draws the chart of a definition in (`ReportForm` in ../widgets/ReportWidget.tsx), each named by the chart
 * type that stands for it. The Reports page has more types than there are forms. Pure. It imports types only, so that
 * backend-crm/src/validators/dashboardStarts.test.ts can run it.
 */

export interface ChartForm {
    value: ReportChart;
    label: string;
}

const OVER_TIME: readonly ChartForm[] = [
    { value: 'column', label: 'Columns' },
    { value: 'line', label: 'Line' },
];
const BY_VALUE: readonly ChartForm[] = [
    { value: 'bar', label: 'Bars' },
    { value: 'donut', label: 'Parts of a whole' },
    { value: 'funnel', label: 'Steps' },
];
const EITHER: readonly ChartForm[] = [
    { value: 'stacked', label: 'Stacked' },
    { value: 'number', label: 'Number' },
];

/** "Due" sorts dates into a few boxes (overdue, today, later): that is no line of time. */
const isTime = (by: SummaryGroup | undefined): boolean => Boolean(by?.bucket) && by?.bucket !== 'due';

/** What a chart counts by, as it is run: a date (`dated`) that says no step goes by the month. */
export const steppedBy = (by: SummaryGroup | undefined, dated: boolean): SummaryGroup | undefined => (by && dated && !by.bucket ? { ...by, bucket: 'month' } : by);

/** The forms there are for what a chart counts `by` first. */
export const formsBy = (by: SummaryGroup | undefined): readonly ChartForm[] => [...(isTime(by) ? OVER_TIME : BY_VALUE), ...EITHER];

/** The form a chart type comes out in. */
export function formOf(chart: ReportChart, by: SummaryGroup | undefined): ReportChart {
    if (chart === 'stacked' || chart === 'number') return chart;
    if (isTime(by)) return chart === 'line' || chart === 'area' ? 'line' : 'column';
    if (chart === 'pie' || chart === 'donut') return 'donut';
    return chart === 'funnel' ? 'funnel' : 'bar';
}
