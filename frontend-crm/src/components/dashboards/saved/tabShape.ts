import type { WidgetDto } from '@/types/dashboard.types';
import type { ScreenDtos, ScreenKey } from '@/types/dashboardScreens.types';
import { hides } from './dashlet/hides';

/** Which cards of a built-in tab have nothing to say, and which are short: its columns are evened out by that (`evenedBoard`). */
export interface TabShape {
    hidden: readonly string[];
    short: readonly string[];
}

const NO_SHAPE: TabShape = { hidden: [], short: [] };

/** A load list of so few people is no match for the list and the chart beside it: the chart moves under both, and the list takes the room. */
export const FEW = 3;
const isShort = ({ source }: WidgetDto, data: ScreenDtos[ScreenKey]): boolean => source.kind === 'builtin' && source.widgetKey === 'ticket-load' && 'load' in data && data.load.length <= FEW;

const idsOf = (widgets: readonly WidgetDto[]) => widgets.map(({ id }) => id);

/** `widgets`: the dashlets that are drawn from the tab's answer as it comes. */
export function shapeOf(widgets: readonly WidgetDto[], data: ScreenDtos[ScreenKey]): TabShape {
    const hidden = widgets.filter((widget) => hides(widget, data));
    return { hidden: idsOf(hidden), short: idsOf(widgets.filter((widget) => !hidden.includes(widget) && isShort(widget, data))) };
}

const keyOf = (tab: ScreenKey) => `crm:dashboard:shape:${tab}`;

/** The shape a tab had when it was last read on this device. It holds until the tab is read again, so that the page doesn't jump when the first numbers arrive. */
export function shapeBefore(tab: ScreenKey): TabShape {
    try {
        const { hidden, short } = JSON.parse(window.localStorage.getItem(keyOf(tab)) ?? 'null') as TabShape;
        return { hidden: hidden.map(String), short: short.map(String) };
    } catch {
        // The first visit, or nothing that reads.
        return NO_SHAPE;
    }
}

export function keepShape(tab: ScreenKey, shape: TabShape): void {
    try {
        window.localStorage.setItem(keyOf(tab), JSON.stringify(shape));
    } catch {
        // Storage refused it: the page is drawn in full first, as on the first visit.
    }
}
