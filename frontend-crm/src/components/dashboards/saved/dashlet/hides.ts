import type { BuiltInWidgetKey, Widget } from '@/types/dashboard.types';
import type { ScreenDtos, ScreenKey } from '@/types/dashboardScreens.types';
import { compares, openSlipTiles, peopleLists, SLIP_TILES } from '../../screens/renewals/renewalParts';
import { openPushLists, PUSH_LISTS, SALES_METRIC_KEYS } from '../../screens/sales/salesMetrics';
import { openTicketTiles, TICKET_TILES } from '../../screens/support/ticketQueue';
import { openTeamTiles, TEAM_TILES } from '../../screens/team/teamFigures';
import { nextUp, openTodayTiles, TODAY_TILES } from '../../screens/today/todayQueue';
import { measureOf, partsOf } from './settings';
import { DASHLET_SPECS } from './specs';

/**
 * Whether a dashlet of a built-in tab has nothing to say there: nothing comes next, there is nobody to compare, or the role
 * doesn't list what it is made of. Then it stays out of sight, and the others of its row take its place. On a dashboard
 * somebody put together the same dashlet stands, and says it in a few words. Pure.
 */

type Settings = Pick<Widget, 'source' | 'options'>;
type Rules = { [K in ScreenKey]: Partial<Record<BuiltInWidgetKey, (data: ScreenDtos[K], widget: Settings) => boolean>> };

/** What a sales figure is made up of: nothing where the role doesn't list the one it goes by. */
const noFigure = ({ metrics }: ScreenDtos['sales'], widget: Settings): boolean => {
    const own = measureOf(widget, SALES_METRIC_KEYS);
    return !metrics.some(({ key }) => !own || key === own);
};

const RULES: Rules = {
    today: {
        'today-tiles': (data, widget) => openTodayTiles(data, partsOf(widget, TODAY_TILES)).length === 0,
        // Nothing came next when the day was read; it is read again every other minute.
        'next-up': (data) => nextUp(data, Date.parse(data.asOf)) === null,
        'my-goals': ({ goals }) => goals.length === 0,
    },
    sales: {
        'sales-trend': ({ metrics }, widget) => !partsOf(widget, SALES_METRIC_KEYS).some((figure) => metrics.some(({ key }) => key === figure)),
        'sales-pipeline': ({ pipeline }) => pipeline === null,
        'deals-to-push': (data, widget) => openPushLists(data, partsOf(widget, PUSH_LISTS)).length === 0,
        'sales-sources': noFigure,
        // Narrowed to one person, that person is all there is to rank.
        'sales-people': (data, widget) => noFigure(data, widget) || (data.narrowed && data.metrics.every(({ people }) => people.length < 2)),
        'sales-categories': noFigure,
        'lead-sources': noFigure,
        'product-categories': noFigure,
    },
    support: {
        'ticket-tiles': (data, widget) => openTicketTiles(data, partsOf(widget, TICKET_TILES)).length === 0,
        'ticket-load': ({ load }) => load.length < 2,
    },
    team: {
        'team-tiles': (data, widget) => openTeamTiles(data, partsOf(widget, TEAM_TILES)).length === 0,
    },
    renewals: {
        // The one tile of a role without contracts would only repeat the heading of the list under it.
        'renewal-tiles': (data, widget) => openSlipTiles(data, partsOf(widget, SLIP_TILES)).length === 0 || (!data.contracts && !widget.options?.parts),
        'contract-renewals': ({ contracts }) => contracts === null,
        'renewal-calendar': ({ contracts }) => contracts === null,
        'won-and-billed': ({ unbilled }) => unbilled === null,
        'renewal-people': (data) => !peopleLists(data).some((list) => compares(list, data)),
    },
};

/** `data`: what the tab the dashlet is drawn from answered. */
export function hides(widget: Settings, data: ScreenDtos[ScreenKey]): boolean {
    if (widget.source.kind !== 'builtin') return false;
    const key = widget.source.widgetKey;
    const { screen } = DASHLET_SPECS[key];
    const rule = screen && (RULES[screen][key] as ((data: ScreenDtos[ScreenKey], widget: Settings) => boolean) | undefined);
    return rule?.(data, widget) ?? false;
}
