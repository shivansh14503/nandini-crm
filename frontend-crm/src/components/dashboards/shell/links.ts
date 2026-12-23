import { ROUTES } from '@/config/constants';
import type { DashboardFilterPick, DashboardSummaryDto } from '@/types/dashboard.types';
import type { ScreenDto } from '@/types/dashboardScreens.types';
import { SCREEN_KEYS, type ScreenKey } from '@/types/dashboardScreens.types';
import { linkPick } from '../filters/dashboardFilters';

export const isScreenKey = (id: string | null): id is ScreenKey => SCREEN_KEYS.some((key) => key === id);

/** The address of a built-in tab (by its key) or a saved dashboard (by its id); `tv` alone on the whole display. */
export const dashboardHref = (id: string, tv = false) => `${ROUTES.DASHBOARD}?id=${encodeURIComponent(id)}${tv ? '&tv=1' : ''}`;

/** The same with the people and period in it: for an address that must go on showing what is on screen now. */
export function pickedHref(id: string, pick: DashboardFilterPick, tv = false): string {
    const params = new URLSearchParams();
    linkPick(params, pick);
    return `${dashboardHref(id, tv)}&${params}`;
}

/** What can be opened, as the tabs list it. */
export interface DashboardsOpen {
    screens: readonly ScreenDto[];
    saved: readonly DashboardSummaryDto[];
    /** What the page opens on. */
    homeId: string;
}

/** The saved dashboards as the menu groups them. */
export const SAVED_GROUPS: { scope: DashboardSummaryDto['scope']; label: string }[] = [
    { scope: 'personal', label: 'My dashboards' },
    { scope: 'role', label: 'Role dashboards' },
    { scope: 'starter', label: 'Built-in' },
];
