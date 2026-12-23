import type { BuiltInWidgetKey } from './dashboard.builtins.js';
import { PLAIN_WIDGET, STARTER_DASHBOARD_ID, type Widget, type WidgetSize } from './dashboard.definition.js';
import { isScreenKey } from './screens/screen.registry.js';
import type { ScreenKey } from './screens/screen.types.js';

/**
 * The built-in tabs of the Dashboard page (Today, Sales, Support, Team, Renewals) as boards of widgets: the way everyone
 * finds them. Each person can arrange a tab for themselves, change its dashlets and add their own; what they made is their
 * `DashboardPersonalLayout` of the tab, and deleting it brings this one back. For that a tab has a row in `Dashboard` once
 * somebody has changed it: its key is the row's id, and its scope `screen` keeps it out of every list of saved dashboards.
 *
 * The built-in "Standard reports" dashboard (`starter`) is changed the same way.
 */

/** The scope of the row that carries people's own versions of a built-in tab. */
export const TAB_SCOPE = 'screen';

/** Everything built in that people can arrange for themselves. */
export const isBuiltInBoard = (id: string): boolean => id === STARTER_DASHBOARD_ID || isScreenKey(id);

const place = (key: BuiltInWidgetKey, size: WidgetSize, under = false): Widget => ({ ...PLAIN_WIDGET, id: `tab-${key}`, source: { kind: 'builtin', widgetKey: key }, view: 'list', size, under });
/** Under the one before it, in the same column. */
const below = (key: BuiltInWidgetKey, size: WidgetSize): Widget => place(key, size, true);

/** The widgets of each tab in order; one that isn't open to the viewer's role is left out where the board is drawn, and the others of its row take its place. */
export const TAB_WIDGETS: Readonly<Record<ScreenKey, readonly Widget[]>> = {
    today: [place('today-tiles', 'large'), place('today-queue', 'wide'), place('next-up', 'small'), below('my-goals', 'small'), below('week-ahead', 'small')],
    sales: [
        place('sales-trend', 'large'),
        place('sales-pipeline', 'medium'),
        place('deals-to-push', 'medium'),
        place('sales-sources', 'small'),
        place('sales-people', 'small'),
        place('sales-categories', 'small'),
    ],
    support: [place('ticket-tiles', 'large'), place('ticket-queue', 'wide'), below('ticket-trend', 'wide'), place('ticket-load', 'small'), below('ticket-topics', 'small')],
    team: [place('team-tiles', 'large'), place('team-table', 'large')],
    renewals: [place('renewal-tiles', 'large'), place('contract-renewals', 'medium'), place('won-and-billed', 'medium'), place('renewal-calendar', 'wide'), place('renewal-people', 'small')],
};
