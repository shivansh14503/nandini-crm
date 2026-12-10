import { addDays } from '../shared/listQuery/reportSql.js';
import type { ReportDefinition, ReportModule } from './report.definition.js';

/**
 * Standard reports (admin plan RPT-03, Jira CRM-321): ready-made reports on the Reports page, defined here in code
 * and run like any saved report (the reader's own access applies). They are read only: "Save a copy" makes one the
 * user can change. Fields and dropdown values named here are built-in ones (system options only), checked against the
 * default forms by report.standard.test.ts. Date windows are worked out from `today` each time they are listed.
 *
 * "Sign-ins by user" is not here: it reads the sign-in history (Admin › Audit Log), not a module, so the page builds it
 * for Monitoring admins from GET /api/admin/audit/users.
 */

export interface StandardReport {
    /** Stable, in the page's URL: /reports/standard/<id>. */
    id: string;
    name: string;
    description: string;
    module: ReportModule;
    definition: ReportDefinition;
}

/** Days ahead the contract renewals report looks. */
export const RENEWAL_WINDOW_DAYS = 90;
/** Days back the activities report looks. */
export const ACTIVITY_WINDOW_DAYS = 30;

/** The standard reports, with date windows ending or starting `today` (`YYYY-MM-DD`, business clock). */
export function standardReports(today: string): StandardReport[] {
    return [
        {
            id: 'pipeline-by-stage',
            name: 'Pipeline by stage and month',
            description: 'Opportunities by Sales Stage and the month they were created, with their Grand Total.',
            module: 'opportunities',
            definition: {
                kind: 'summary',
                groups: [{ fieldKey: 'salesStage' }, { fieldKey: 'createdAt', bucket: 'month' }],
                measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }],
                conditions: null,
                childTotals: [],
                view: 'both',
                chart: 'bar',
            },
        },
        {
            id: 'lead-source-performance',
            name: 'Lead source performance and conversion',
            description: 'Leads by Lead Source and Status: how many each source brings and how many reach Converted.',
            module: 'leads',
            definition: { kind: 'summary', groups: [{ fieldKey: 'leadSource' }, { fieldKey: 'status' }], measures: [], conditions: null, childTotals: [], view: 'both', chart: 'stacked' },
        },
        {
            id: 'follow-ups-due',
            name: 'Follow-ups due and overdue by person',
            description: 'Planned activities by who they are assigned to, split into overdue, today, the next 7 days and later.',
            module: 'activities',
            definition: {
                kind: 'summary',
                groups: [{ fieldKey: 'assignedTo' }, { fieldKey: 'startAt', bucket: 'due' }],
                measures: [],
                conditions: { match: 'all', conditions: [{ field: 'status', op: 'in', values: ['Planned'] }] },
                childTotals: [],
                view: 'both',
                chart: 'stacked',
            },
        },
        {
            id: 'activities-by-person',
            name: 'Activities by person',
            description: `Activities of the last ${ACTIVITY_WINDOW_DAYS} days by who they are assigned to and their Followup Type.`,
            module: 'activities',
            definition: {
                kind: 'summary',
                groups: [{ fieldKey: 'assignedTo' }, { fieldKey: 'followupType' }],
                measures: [],
                conditions: { match: 'all', conditions: [{ field: 'startAt', op: 'between', value: addDays(today, -(ACTIVITY_WINDOW_DAYS - 1)), value2: today }] },
                childTotals: [],
                view: 'both',
                chart: 'stacked',
            },
        },
        {
            id: 'quotation-win-rate',
            name: 'Quotation win rate and value',
            description: 'Quotations by Quote Stage with their count and Grand Total: the Confirmed share is the win rate.',
            module: 'quotations',
            definition: {
                kind: 'summary',
                groups: [{ fieldKey: 'quoteStage' }],
                measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }],
                conditions: null,
                childTotals: [],
                view: 'both',
                chart: 'donut',
            },
        },
        {
            id: 'lost-reasons',
            name: 'Lost reasons',
            description: 'Closed Lost opportunities by the Customer Response they ended on, with the value lost.',
            module: 'opportunities',
            definition: {
                kind: 'summary',
                groups: [{ fieldKey: 'customerResponse' }],
                measures: [{ fn: 'sum', fieldKey: 'builtin.grandTotal' }],
                conditions: { match: 'all', conditions: [{ field: 'salesStage', op: 'in', values: ['Closed Lost'] }] },
                childTotals: [],
                view: 'both',
                chart: 'bar',
            },
        },
        {
            id: 'tickets-by-status',
            name: 'Tickets by status',
            description: 'Tickets by Ticket Status and Ticket Priority.',
            module: 'tickets',
            definition: { kind: 'summary', groups: [{ fieldKey: 'ticketStatus' }, { fieldKey: 'ticketPriority' }], measures: [], conditions: null, childTotals: [], view: 'both', chart: 'stacked' },
        },
        {
            id: 'contract-renewals',
            name: 'Contract renewals',
            description: `Contracts ending in the next ${RENEWAL_WINDOW_DAYS} days, soonest first.`,
            module: 'contracts',
            definition: {
                kind: 'table',
                columns: ['record.number', 'contractTitle', 'organizationName', 'endDate', 'renewalReminderDate', 'status', 'contractValue', 'assignedTo'],
                conditions: { match: 'all', conditions: [{ field: 'endDate', op: 'between', value: today, value2: addDays(today, RENEWAL_WINDOW_DAYS) }] },
                childTotals: [],
                sortBy: 'endDate',
                sortOrder: 'asc',
                view: 'table',
                chart: 'bar',
                chartBy: null,
                chartMeasure: null,
            },
        },
    ];
}
