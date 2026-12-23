import type { SeriesModule } from '@/types/documentSeries.types';
import type { ReportModule, SummaryDefinition, SummaryGroup, SummaryMeasure, TableDefinition } from '@/types/report.types';

/**
 * How the records of a module start out on a dashlet of their own, before anybody picks anything: the few columns one is
 * recognised by and worked on with, the date they go by, and what a chart of them shows. Pure. It imports types only, so that
 * backend-crm/src/validators/dashboardStarts.test.ts can hold the fields against the built-in forms.
 */

interface Start {
    /** A record is known by its number: it comes first while the company shows the numbers of this series. */
    series?: SeriesModule;
    columns: readonly string[];
    /** The date a period picks them by, where it isn't the day they were made. */
    date?: string;
    group: SummaryGroup;
    /** What the bars of a chart add up; without it they count the records. */
    total?: SummaryMeasure;
}

const GRAND_TOTAL: SummaryMeasure = { fn: 'sum', fieldKey: 'builtin.grandTotal' };

const STARTS: Readonly<Record<ReportModule, Start>> = {
    activities: { columns: ['subject', 'followupType', 'startAt', 'relatedTo', 'contact', 'assignedTo', 'status'], date: 'startAt', group: { fieldKey: 'followupType' } },
    leads: { columns: ['name', 'organizationName', 'status', 'nextFollowupDate', 'assignedTo'], group: { fieldKey: 'leadSource' } },
    opportunities: { series: 'opportunity', columns: ['organizationName', 'salesStage', 'actualBeforeTax', 'nextFollowupDate', 'assignedTo'], group: { fieldKey: 'salesStage' }, total: GRAND_TOTAL },
    'sub-opportunities': { series: 'subOpportunity', columns: ['status', 'grandTotal', 'invoiceNo', 'invoiceDate'], group: { fieldKey: 'status' }, total: { fn: 'sum', fieldKey: 'grandTotal' } },
    quotations: { series: 'quotation', columns: ['organizationName', 'quoteStage', 'quotationDate', 'validUntil', 'assignedTo'], group: { fieldKey: 'quoteStage' }, total: GRAND_TOTAL },
    organizations: { columns: ['organizationName', 'customerType', 'accountStatus', 'billingCity', 'assignedTo'], group: { fieldKey: 'customerType' } },
    contacts: { columns: ['name', 'organizationName', 'designation', 'mobile', 'assignedTo'], group: { fieldKey: 'designation' } },
    products: { columns: ['productName', 'productCategory', 'type', 'mrp', 'status'], group: { fieldKey: 'productCategory' } },
    tickets: { series: 'ticket', columns: ['ticketSubject', 'organizationName', 'ticketPriority', 'ticketStatus', 'dueDate', 'assignedTo'], group: { fieldKey: 'ticketStatus' } },
    contracts: { series: 'contract', columns: ['contractTitle', 'organizationName', 'endDate', 'contractValue', 'status', 'assignedTo'], date: 'endDate', group: { fieldKey: 'status' }, total: { fn: 'sum', fieldKey: 'contractValue' } },
    'development-projects': { series: 'developmentProject', columns: ['organizationName', 'projectAmount', 'expectedCloseDate', 'assignedTo'], group: { fieldKey: 'assignedTo' } },
    referrals: { columns: ['name', 'companyName', 'mobile', 'status', 'assignedTo'], group: { fieldKey: 'status' } },
};

/** The date the records of a module start out with; null = the server works it out. */
export const startDate = (module: ReportModule): string | null => STARTS[module].date ?? null;

/** `shows`: whether the company shows the numbers of a series. */
export function startTable(module: ReportModule, shows: (series: SeriesModule) => boolean): TableDefinition {
    const { series, columns } = STARTS[module];
    return { kind: 'table', columns: [...(series && shows(series) ? ['record.number'] : []), ...columns], conditions: null, childTotals: [], sortBy: null, sortOrder: 'desc', view: 'table', chart: 'bar', chartBy: null, chartMeasure: null };
}

export function startSummary(module: ReportModule): SummaryDefinition {
    const { group, total } = STARTS[module];
    return { kind: 'summary', groups: [group], measures: total ? [total] : [], conditions: null, childTotals: [], view: 'both', chart: 'bar' };
}
