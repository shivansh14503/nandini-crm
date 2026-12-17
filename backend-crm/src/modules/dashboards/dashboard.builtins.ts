import type { AuthUser } from '../../types/user.types.js';
import type { PermissionModule } from '../roles/permissions.js';
import { canDo } from '../shared/accessControl.js';
import type { WidgetSize } from './dashboard.definition.js';

/**
 * The widget library (dashboard redesign, Jira CRM-594): widgets that draw themselves, offered beside the report
 * widgets. Each is listed here once (its key, name, what it shows, the module whose colour it wears, who may use it)
 * and drawn by the frontend registry (`components/dashboards/builtins`), so a new module adds its widgets in those two
 * places and every dashboard can use them.
 */

/** The widgets of My Day (dashboard.myDay.ts): each is a tile of the strip and a widget of the library. */
export const MY_DAY_KEYS = ['today-schedule', 'overdue-work', 'approvals-waiting', 'my-tickets', 'my-renewals'] as const;
export type MyDayKey = (typeof MY_DAY_KEYS)[number];

export const BUILT_IN_WIDGET_KEYS = [...MY_DAY_KEYS] as const;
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
const seesAgenda = (user: Pick<AuthUser, 'role'>) => lists(user, 'activities', 'leads', 'opportunities');

const MY_WORK = 'My work';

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
];

const BY_KEY: ReadonlyMap<string, BuiltInWidget> = new Map(BUILT_IN_WIDGETS.map((widget) => [widget.key, widget]));

export const builtInWidget = (key: string): BuiltInWidget | undefined => BY_KEY.get(key);

/** The library as the user may use it, in its listed order. */
export function builtInWidgetsFor(user: Pick<AuthUser, 'role'>, context: LibraryContext): BuiltInWidget[] {
    return BUILT_IN_WIDGETS.filter((widget) => widget.available(user, context));
}
