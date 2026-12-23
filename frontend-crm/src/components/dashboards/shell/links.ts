import { ROUTES } from '@/config/constants';
import type { ScreenDto } from '@/types/dashboardScreens.types';
import { SCREEN_KEYS, type ScreenKey } from '@/types/dashboardScreens.types';
import type { DashboardSummaryDto } from '@/types/dashboard.types';

export const isScreenKey = (id: string | null): id is ScreenKey => SCREEN_KEYS.some((key) => key === id);

/** The address of a screen (by its key) or a saved dashboard (by its id); `tv` alone on the whole display. */
export const dashboardHref = (id: string, tv = false) => `${ROUTES.DASHBOARD}?id=${encodeURIComponent(id)}${tv ? '&tv=1' : ''}`;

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
