import type { AuthUser } from '../../types/user.types.js';
import type { PermissionModule } from '../roles/permissions.js';
import { accessLevel, canDo, hasAdminArea } from '../shared/accessControl.js';
import type { WidgetSize } from './dashboard.definition.js';

/**
 * The widget library (Jira CRM-594): widgets that draw themselves, offered beside the report widgets. Most are a panel of
 * one of the fixed screens (screens/screen.registry.ts), fed by the same request, so a saved dashboard and a screen never
 * show two answers to one question. Each is listed here once (its key, name, what it shows, the module whose colour it
 * wears, who may use it) and drawn by the frontend registry (`components/dashboards/saved/builtins.tsx`).
 *
 * A key is what dashboards were saved with: rename a widget by its `name`, never by its key, and take a key out only when
 * its widget may disappear from everyone's dashboards.
 *
 * Five groups: **My work** (the user's own day, what needs attention, the records they opened last), **Sales**,
 * **Support**, **Team** (people side by side, for whoever sees other people's records) and **Admin** (the system's state,
 * for the admins of that area).
 */

/** The user's own day, a kind at a time: each is a part of the Today screen's queue. */
const MY_DAY_KEYS = ['today-schedule', 'overdue-work', 'approvals-waiting', 'my-tickets', 'my-renewals'] as const;

export const BUILT_IN_WIDGET_KEYS = [
    ...MY_DAY_KEYS,
    'needs-attention',
    'recently-opened',
    'monthly-goals',
    'sales-trend',
    'sales-pipeline',
    'deals-to-push',
    'lead-sources',
    'product-categories',
    'contract-renewals',
    'renewal-calendar',
    'won-and-billed',
    'ticket-queue',
    'ticket-trend',
    'ticket-topics',
    'team-leaderboard',
    'team-workload',
    'system-health',
    'signed-in-now',
] as const;
export type BuiltInWidgetKey = (typeof BUILT_IN_WIDGET_KEYS)[number];

/** What the library needs to know about the company to say who may use a widget. */
export interface LibraryContext {
    /** Approvals are switched on (Admin › Approvals). */
    approvals: boolean;
}

export interface BuiltInWidget {
    key: BuiltInWidgetKey;
    name: string;
    /** One sentence for the library card. */
    description: string;
    /** The heading the library lists it under. */
    category: string;
    /** The module whose identity colour it wears; null = the brand accent. */
    module: PermissionModule | null;
    /** The width it is added with. */
    defaultSize: WidgetSize;
    /** Whether the user may add and see it. */
    available: (user: Pick<AuthUser, 'role'>, context: LibraryContext) => boolean;
}

const lists = (user: Pick<AuthUser, 'role'>, ...modules: PermissionModule[]) => modules.some((module) => canDo(user, module, 'list'));
/** The modules the calendar's agenda reads: activities and the follow-ups of leads and opportunities. */
export const seesAgenda = (user: Pick<AuthUser, 'role'>) => lists(user, 'activities', 'leads', 'opportunities');

/** The modules "Recently opened" lists (dashboard.recent.ts): the ones whose records show as a search card. */
export const RECENTLY_OPENED_MODULES = ['leads', 'opportunities', 'quotations', 'organizations', 'contacts', 'tickets', 'contracts', 'products'] as const satisfies readonly PermissionModule[];

/**
 * A team widget is for a role that sees other people's records in one of the modules it counts: with only their own
 * records there is nobody to put beside them.
 */
const seesTeam = (user: Pick<AuthUser, 'role'>, ...modules: PermissionModule[]) =>
    modules.some((module) => {
        const level = accessLevel(user, module, 'list');
        return level === 'all' || level === 'group';
    });

const MY_WORK = 'My work';
const SALES = 'Sales';
const SUPPORT = 'Support';
const TEAM = 'Team';
const ADMIN = 'Admin';

export const BUILT_IN_WIDGETS: readonly BuiltInWidget[] = [
    {
        key: 'today-schedule',
        name: 'Today’s schedule',
        description: 'Your calls, meetings, tasks and follow-ups of today, in the order they are due.',
        category: MY_WORK,
        module: 'activities',
        defaultSize: 'small',
        available: seesAgenda,
    },
    {
        key: 'overdue-work',
        name: 'Overdue',
        description: 'Your activities and follow-ups that were due before today and are still open, the longest late first.',
        category: MY_WORK,
        module: 'activities',
        defaultSize: 'small',
        available: seesAgenda,
    },
    {
        key: 'approvals-waiting',
        name: 'Approvals waiting on me',
        description: 'Requests that wait for your decision, the longest waiting first.',
        category: MY_WORK,
        module: null,
        defaultSize: 'small',
        available: (_user, context) => context.approvals,
    },
    {
        key: 'my-tickets',
        name: 'My open tickets',
        description: 'Tickets assigned to you that are still open, the least time left first.',
        category: MY_WORK,
        module: 'tickets',
        defaultSize: 'small',
        available: (user) => lists(user, 'tickets'),
    },
    {
        key: 'my-renewals',
        name: 'My contract renewals',
        description: 'Your contracts that end in the next 30 days, soonest first.',
        category: MY_WORK,
        module: 'contracts',
        defaultSize: 'small',
        available: (user) => lists(user, 'contracts'),
    },
    {
        key: 'needs-attention',
        name: 'Needs attention',
        description: 'What is slipping: tickets late or due soon, overdue work, approvals waiting for you and deals gone quiet.',
        category: MY_WORK,
        module: null,
        defaultSize: 'medium',
        // One of its kinds is enough: the others are left out (dashboard.attention.ts).
        available: (user, context) => context.approvals || seesAgenda(user) || lists(user, 'tickets'),
    },
    {
        key: 'recently-opened',
        name: 'Recently opened',
        description: 'The records you opened last, across modules, to pick up where you left off.',
        category: MY_WORK,
        module: null,
        defaultSize: 'small',
        available: (user) => RECENTLY_OPENED_MODULES.some((module) => canDo(user, module, 'view')),
    },
    {
        key: 'monthly-goals',
        name: 'Monthly goals',
        description: 'This month’s goals for deals won, new leads and activities done, and how far along they are.',
        category: SALES,
        module: null,
        defaultSize: 'medium',
        // The figures a goal is set for (dashboard.goals.ts) are counted in these modules.
        available: (user) => lists(user, 'opportunities', 'leads', 'activities'),
    },
    {
        key: 'sales-trend',
        name: 'Sales over time',
        description: 'What was won, and the new leads, opportunities and quotations, day by day against the period before.',
        category: SALES,
        module: 'opportunities',
        defaultSize: 'large',
        available: (user) => lists(user, 'opportunities', 'leads', 'quotations'),
    },
    {
        key: 'sales-pipeline',
        name: 'Pipeline',
        description: 'The open deals stage by stage, with how much of each stage has gone quiet.',
        category: SALES,
        module: 'opportunities',
        defaultSize: 'medium',
        available: (user) => lists(user, 'opportunities'),
    },
    {
        key: 'deals-to-push',
        name: 'Needs a push',
        description: 'Deals nobody has touched for two weeks and quotations about to expire, with what to do next.',
        category: SALES,
        module: 'opportunities',
        defaultSize: 'medium',
        available: (user) => lists(user, 'opportunities', 'quotations'),
    },
    {
        key: 'lead-sources',
        name: 'Lead sources',
        description: 'Where the new leads of the period came from.',
        category: SALES,
        module: 'leads',
        defaultSize: 'small',
        available: (user) => lists(user, 'leads'),
    },
    {
        key: 'product-categories',
        name: 'Product categories',
        description: 'What the deals won in the period were for, by value.',
        category: SALES,
        module: 'products',
        defaultSize: 'small',
        available: (user) => lists(user, 'opportunities'),
    },
    {
        key: 'contract-renewals',
        name: 'Contract renewals',
        description: 'The contracts that ended or end in the next 90 days, with their value.',
        category: SALES,
        module: 'contracts',
        defaultSize: 'medium',
        available: (user) => lists(user, 'contracts'),
    },
    {
        key: 'renewal-calendar',
        name: 'Renewals by month',
        description: 'The value of the contracts that end in each of the next 12 months.',
        category: SALES,
        module: 'contracts',
        defaultSize: 'medium',
        available: (user) => lists(user, 'contracts'),
    },
    {
        key: 'won-and-billed',
        name: 'Not billed yet',
        description: 'The deals that still have an amount to bill, by how long ago they were won.',
        category: SALES,
        module: 'opportunities',
        defaultSize: 'medium',
        available: (user) => lists(user, 'opportunities'),
    },
    {
        key: 'ticket-queue',
        name: 'Ticket queue',
        description: 'The open tickets, the least time left first, to take, assign or work on.',
        category: SUPPORT,
        module: 'tickets',
        defaultSize: 'wide',
        available: (user) => lists(user, 'tickets'),
    },
    {
        key: 'ticket-trend',
        name: 'Tickets opened and closed',
        description: 'How many tickets were opened and closed over the period.',
        category: SUPPORT,
        module: 'tickets',
        defaultSize: 'wide',
        available: (user) => lists(user, 'tickets'),
    },
    {
        key: 'ticket-topics',
        name: 'What tickets are about',
        description: 'The period’s tickets by nature of call, organization and priority.',
        category: SUPPORT,
        module: 'tickets',
        defaultSize: 'small',
        available: (user) => lists(user, 'tickets'),
    },
    {
        key: 'team-leaderboard',
        name: 'Team leaderboard',
        description: 'What each person won, and their new leads and activities over the period, against their goals.',
        category: TEAM,
        module: 'opportunities',
        defaultSize: 'wide',
        available: (user) => seesTeam(user, 'opportunities', 'leads', 'activities'),
    },
    {
        key: 'team-workload',
        name: 'Team workload',
        description: 'What each person has open now: overdue work, deals and tickets, and what they did on the last working days.',
        category: TEAM,
        module: 'activities',
        defaultSize: 'wide',
        available: (user) => seesTeam(user, 'activities', 'tickets', 'opportunities'),
    },
    {
        key: 'system-health',
        name: 'System health',
        description: 'The live checks of the database, email, queues and storage, problems first.',
        category: ADMIN,
        module: null,
        defaultSize: 'small',
        available: (user) => hasAdminArea(user, 'monitoring'),
    },
    {
        key: 'signed-in-now',
        name: 'Signed in now',
        description: 'Who is signed in to the CRM right now and when each was last active.',
        category: ADMIN,
        module: null,
        defaultSize: 'small',
        available: (user) => hasAdminArea(user, 'users'),
    },
];

const BY_KEY: ReadonlyMap<string, BuiltInWidget> = new Map(BUILT_IN_WIDGETS.map((widget) => [widget.key, widget]));

export const builtInWidget = (key: string): BuiltInWidget | undefined => BY_KEY.get(key);

/** The library as the user may use it, in its listed order. */
export function builtInWidgetsFor(user: Pick<AuthUser, 'role'>, context: LibraryContext): BuiltInWidget[] {
    return BUILT_IN_WIDGETS.filter((widget) => widget.available(user, context));
}
