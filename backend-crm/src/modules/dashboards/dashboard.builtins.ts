import type { AuthUser } from '../../types/user.types.js';
import type { PermissionModule } from '../roles/permissions.js';
import { accessLevel, canDo, hasAdminArea } from '../shared/accessControl.js';
import type { WidgetSize } from './dashboard.definition.js';

/**
 * The widget library (dashboard redesign, Jira CRM-594): widgets that draw themselves, offered beside the report
 * widgets. Each is listed here once (its key, name, what it shows, the module whose colour it wears, who may use it)
 * and drawn by the frontend registry (`components/dashboards/builtins`), so a new module adds its widgets in those two
 * places and every dashboard can use them.
 *
 * Four groups: **My work** (the user's own day, what needs attention, CRM-672, and the records they opened last),
 * **Sales** (the pipeline, CRM-599, won and billed, CRM-673, contract renewals, CRM-674, and monthly goals, CRM-606),
 * **Team** (people side by side, for whoever sees other people's records, CRM-598) and **Admin** (the system's state,
 * for the admins of that area).
 */

/** The widgets of My Day (dashboard.myDay.ts): each is a tile of the strip and a widget of the library. */
export const MY_DAY_KEYS = ['today-schedule', 'overdue-work', 'approvals-waiting', 'my-tickets', 'my-renewals'] as const;
export type MyDayKey = (typeof MY_DAY_KEYS)[number];

export const BUILT_IN_WIDGET_KEYS = [...MY_DAY_KEYS, 'needs-attention', 'recently-opened', 'sales-pipeline', 'won-and-billed', 'contract-renewals', 'monthly-goals', 'team-leaderboard', 'team-workload', 'system-health', 'signed-in-now'] as const;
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
 * A team widget (dashboard.team.ts) is for a role that sees other people's records in one of the modules its board
 * reads: with only their own records there is nobody to put beside them.
 */
const seesTeam = (user: Pick<AuthUser, 'role'>, ...modules: PermissionModule[]) =>
    modules.some((module) => {
        const level = accessLevel(user, module, 'list');
        return level === 'all' || level === 'group';
    });

const MY_WORK = 'My work';
const SALES = 'Sales';
const TEAM = 'Team';
const ADMIN = 'Admin';

export const BUILT_IN_WIDGETS: readonly BuiltInWidget[] = [
    {
        key: 'today-schedule',
        name: "Today's schedule",
        description: 'Your calls, meetings, tasks and follow-ups of today, in the order they are due.',
        category: MY_WORK,
        module: 'activities',
        defaultSize: 'small',
        available: seesAgenda,
    },
    {
        key: 'overdue-work',
        name: 'Overdue',
        description: 'Activities and follow-ups that were due before today and are still open, oldest first.',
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
        description: 'Tickets assigned to you that are still open, the nearest SLA deadline first.',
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
        description: 'What is slipping: tickets near their SLA limit, missed follow-ups, approvals waiting on you and deals gone quiet.',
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
        key: 'sales-pipeline',
        name: 'Pipeline',
        description: 'The open deals stage by stage in 3D, with their value, what was won and the latest wins.',
        category: SALES,
        module: 'opportunities',
        defaultSize: 'wide',
        available: (user) => lists(user, 'opportunities'),
    },
    {
        key: 'won-and-billed',
        name: 'Won and billed',
        description: 'What was won against what is billed, and the deals that still have an amount to bill.',
        category: SALES,
        module: 'opportunities',
        defaultSize: 'medium',
        available: (user) => lists(user, 'opportunities'),
    },
    {
        key: 'contract-renewals',
        name: 'Contract renewals',
        description: 'The contracts that end in the next 30, 60 and 90 days, with their value.',
        category: SALES,
        module: 'contracts',
        defaultSize: 'medium',
        available: (user) => lists(user, 'contracts'),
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
        key: 'team-leaderboard',
        name: 'Team leaderboard',
        description: 'Deals won, new leads and activities done by each person over the dashboard’s period.',
        category: TEAM,
        module: 'opportunities',
        defaultSize: 'medium',
        available: (user) => seesTeam(user, 'opportunities', 'leads', 'activities'),
    },
    {
        key: 'team-workload',
        name: 'Team workload',
        description: 'What each person has open now: overdue and planned activities, tickets and deals.',
        category: TEAM,
        module: 'activities',
        defaultSize: 'medium',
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
