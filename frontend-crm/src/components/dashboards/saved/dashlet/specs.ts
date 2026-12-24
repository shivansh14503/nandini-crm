import type { BuiltInWidgetKey } from '@/types/dashboard.types';
import type { SalesMetricKey, ScreenKey } from '@/types/dashboardScreens.types';
import type { ReportModule } from '@/types/report.types';
import { SALES_METRICS, SALES_METRIC_KEYS } from '../../screens/sales/salesMetrics';
import { COLUMN_FACES, TEAM_COLUMNS, type TeamColumn } from '../../screens/team/teamFigures';

/**
 * What can be set on each built-in dashlet: the editor offers it, `asks.ts` asks the server for it, and the panels
 * (`builtins.tsx`) draw it. A key of a part or a figure is stored with the dashlet: rename it by its label only.
 */

/** Something a dashlet can show, or go by. */
export interface Choice {
    key: string;
    label: string;
    /** The modules of the records behind it, on a dashlet that counts several: conditions on the others do nothing for it. */
    of?: readonly ReportModule[];
}

/**
 * What a time of its own means: the `period` its figures cover (they can't lie ahead of today); the `days` it lists, ahead or
 * behind; or a `date` of its records, for what shows how things stand now: only those whose date falls in it count.
 */
export type TimeKind = 'period' | 'days' | 'date';

export interface DashletSpec {
    /** The built-in tab whose answer it is drawn from; null = it reads an answer of its own. */
    screen: ScreenKey | null;
    /** Null: it is always about today or this month. */
    time: TimeKind | null;
    /** It can be narrowed to people; otherwise it is always the viewer's own. */
    people: boolean;
    /** The modules of the records it counts: conditions can be set on each. */
    modules: readonly ReportModule[];
    /** The modules of the rows it lists: fields can be added to each. */
    lists: readonly ReportModule[];
    /**
     * What it can be made of, piece by piece, and what the pieces are called. `standard`: those it shows until somebody picks;
     * left out where that is all of them. `ordered` false: they stand in one list by time, so their own order says nothing.
     */
    parts: { label: string; choices: readonly Choice[]; standard?: readonly string[]; ordered?: boolean } | null;
    /** The pieces a time is about: the others show how things stand now, whatever time it has. Null: it is about all it shows. */
    timedParts: readonly string[] | null;
    /** The figures it can go by; and the one it goes by until another is picked, null = the one picked beside it on the board. */
    measures: { label: string; choices: readonly Choice[]; standard: string | null } | null;
    /** Rows its list is made for; null = it is no list. */
    rows: number | null;
    /** Rows the server's answer holds of its list; a dashlet that is to show more asks for them. Null: more than any list shows. */
    holds: number | null;
}

/** The date a module's records go by when a dashlet that shows how things stand now is given a time. */
export const NOW_DATES: Readonly<Partial<Record<ReportModule, string>>> = { tickets: 'dueDate', contracts: 'endDate', opportunities: 'createdAt', quotations: 'validUntil' };

const spec = (part: Partial<DashletSpec>): DashletSpec => ({ screen: null, time: null, people: false, modules: [], lists: [], parts: null, timedParts: null, measures: null, rows: null, holds: null, ...part });

const QUEUE_CHOICES: readonly Choice[] = [
    { key: 'activities', label: 'Activities', of: ['activities'] },
    { key: 'followups', label: 'Follow-ups', of: ['leads', 'opportunities'] },
    { key: 'tickets', label: 'Tickets', of: ['tickets'] },
    { key: 'approvals', label: 'Approvals', of: [] },
    { key: 'renewals', label: 'Renewals', of: ['contracts'] },
];

const SALES: readonly ReportModule[] = ['opportunities', 'leads', 'quotations'];
const METRIC_MODULES: Readonly<Record<SalesMetricKey, ReportModule>> = { won: 'opportunities', leads: 'leads', opportunities: 'opportunities', quotations: 'quotations', deals: 'opportunities' };
const salesChoices = SALES_METRIC_KEYS.map((key): Choice => ({ key, label: SALES_METRICS[key].label, of: [METRIC_MODULES[key]] }));
/** What makes up a sales figure: the one picked in "Sales over time" beside it, unless it has one of its own. */
const breakdown = (standard: string | null) => spec({ screen: 'sales', time: 'period', people: true, modules: SALES, measures: { label: 'Figure', choices: salesChoices, standard }, rows: 7 });

const RENEWALS: readonly ReportModule[] = ['contracts', 'opportunities'];
const TICKETS: readonly ReportModule[] = ['tickets'];
const teamChoices = TEAM_COLUMNS.map((key): Choice => ({ key, label: COLUMN_FACES[key].label }));
const TEAM_TIMED: readonly TeamColumn[] = ['won', 'deals', 'leads', 'activities'];
const teamTable = (...standard: TeamColumn[]) => spec({ screen: 'team', time: 'period', people: true, parts: { label: 'Columns', choices: teamChoices, standard }, timedParts: TEAM_TIMED, rows: 10 });

/** What is planned: activities, and the follow-ups of leads and deals. */
const WORK: readonly ReportModule[] = ['activities', 'leads', 'opportunities'];

/** One kind of what needs the viewer. */
const mine = (part: Partial<DashletSpec>) => spec({ screen: 'today', rows: 6, ...part });

export const DASHLET_SPECS: Readonly<Record<BuiltInWidgetKey, DashletSpec>> = {
    'today-tiles': spec({
        screen: 'today',
        parts: {
            label: 'Figures',
            choices: [
                { key: 'late', label: 'Late' },
                { key: 'today', label: 'Today' },
                { key: 'tickets', label: 'Tickets' },
                { key: 'approvals', label: 'Approvals' },
                { key: 'renewals', label: 'Renewals' },
            ],
        },
    }),
    'today-queue': spec({ screen: 'today', time: 'days', modules: ['activities', 'leads', 'opportunities', 'tickets', 'contracts'], lists: ['activities', 'leads', 'opportunities', 'tickets', 'contracts'], parts: { label: 'Kinds', choices: QUEUE_CHOICES, ordered: false }, rows: 10 }),
    'next-up': spec({ screen: 'today' }),
    'week-ahead': spec({ screen: 'today', time: 'days' }),
    'my-goals': spec({ screen: 'today' }),
    'today-schedule': mine({ time: 'days', modules: WORK, lists: WORK }),
    'overdue-work': mine({ modules: WORK, lists: WORK }),
    'approvals-waiting': mine({}),
    'my-tickets': mine({ time: 'days', modules: TICKETS, lists: TICKETS }),
    'my-renewals': mine({ time: 'days', modules: ['contracts'], lists: ['contracts'] }),
    'needs-attention': spec({
        people: true,
        parts: {
            label: 'Kinds',
            choices: [
                { key: 'tickets', label: 'Tickets late or due soon' },
                { key: 'overdue', label: 'Overdue' },
                { key: 'approvals', label: 'Approvals' },
                { key: 'deals', label: 'Quiet deals' },
            ],
        },
        rows: 6,
        holds: 8,
    }),
    'recently-opened': spec({ rows: 8, holds: 8 }),
    'monthly-goals': spec({ people: true }),
    'sales-trend': spec({ screen: 'sales', time: 'period', people: true, modules: SALES, parts: { label: 'Figures', choices: salesChoices } }),
    'sales-pipeline': spec({ screen: 'sales', time: 'date', people: true, modules: ['opportunities'] }),
    'deals-to-push': spec({
        screen: 'sales',
        time: 'date',
        people: true,
        modules: ['opportunities', 'quotations'],
        lists: ['opportunities', 'quotations'],
        parts: {
            label: 'Kinds',
            choices: [
                { key: 'quiet', label: 'Quiet deals', of: ['opportunities'] },
                { key: 'expiring', label: 'Expiring quotations', of: ['quotations'] },
            ],
        },
        // A deal is quiet because nothing is planned for it: no day can pick one.
        timedParts: ['expiring'],
        rows: 6,
        holds: 8,
    }),
    'sales-sources': breakdown(null),
    'sales-people': breakdown(null),
    'sales-categories': breakdown(null),
    'lead-sources': breakdown('leads'),
    'product-categories': breakdown('won'),
    'renewal-tiles': spec({
        screen: 'renewals',
        people: true,
        modules: RENEWALS,
        parts: {
            label: 'Figures',
            choices: [
                { key: 'ended', label: 'Ended', of: ['contracts'] },
                { key: 'd30', label: 'Ending in 30 days', of: ['contracts'] },
                { key: 'unbilled', label: 'Not billed', of: ['opportunities'] },
            ],
        },
    }),
    'contract-renewals': spec({ screen: 'renewals', time: 'date', people: true, modules: ['contracts'], lists: ['contracts'], rows: 6, holds: 8 }),
    'renewal-calendar': spec({ screen: 'renewals', people: true, modules: ['contracts'] }),
    'won-and-billed': spec({ screen: 'renewals', time: 'date', people: true, modules: ['opportunities'], lists: ['opportunities'], rows: 6, holds: 8 }),
    'renewal-people': spec({ screen: 'renewals', people: true, modules: RENEWALS, rows: 6 }),
    'ticket-tiles': spec({
        screen: 'support',
        time: 'period',
        people: true,
        modules: TICKETS,
        parts: {
            label: 'Figures',
            choices: [
                { key: 'late', label: 'Late' },
                { key: 'soon', label: 'Due soon' },
                { key: 'unassigned', label: 'Unassigned' },
                { key: 'open', label: 'Open' },
                { key: 'response', label: 'First response' },
                { key: 'resolution', label: 'Time to resolve' },
            ],
        },
        timedParts: ['response', 'resolution'],
    }),
    'ticket-queue': spec({ screen: 'support', time: 'date', people: true, modules: TICKETS, lists: TICKETS, rows: 6, holds: 10 }),
    'ticket-load': spec({ screen: 'support', time: 'date', people: true, modules: TICKETS, rows: 8 }),
    'ticket-trend': spec({ screen: 'support', time: 'period', people: true, modules: TICKETS }),
    'ticket-topics': spec({
        screen: 'support',
        time: 'period',
        people: true,
        modules: TICKETS,
        measures: {
            label: 'By',
            choices: [
                { key: 'natures', label: 'Nature' },
                { key: 'organizations', label: 'Organization' },
                { key: 'priorities', label: 'Priority' },
            ],
            standard: null,
        },
        rows: 7,
    }),
    'team-tiles': spec({
        screen: 'team',
        time: 'period',
        people: true,
        parts: {
            label: 'Figures',
            choices: [
                { key: 'won', label: 'Won' },
                { key: 'activities', label: 'Activities done' },
                { key: 'overdue', label: 'Overdue' },
                { key: 'behind', label: 'Behind goal' },
            ],
        },
        timedParts: ['won', 'activities', 'behind'],
    }),
    // How many deals were won is in the tooltip of what they brought in.
    'team-table': teamTable('won', 'leads', 'activities', 'days', 'overdue', 'openDeals', 'tickets'),
    'team-leaderboard': teamTable('won', 'deals', 'leads', 'activities'),
    'team-workload': teamTable('overdue', 'openDeals', 'tickets', 'days'),
    'system-health': spec({}),
    'signed-in-now': spec({}),
};
