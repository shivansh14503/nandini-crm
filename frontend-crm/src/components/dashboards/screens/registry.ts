import type { ComponentType } from 'react';
import type { ScreenKey } from '@/types/dashboardScreens.types';
import { RenewalsScreen } from './renewals/RenewalsScreen';
import { SalesScreen } from './sales/SalesScreen';
import type { ScreenProps } from './ScreenGate';
import { SupportScreen } from './support/SupportScreen';
import { TeamScreen } from './team/TeamScreen';
import { TodayScreen } from './today/TodayScreen';

/** What draws each fixed screen. The server says who sees which (backend modules/dashboards/screens/screen.registry.ts). */
export const SCREEN_VIEWS: Readonly<Record<ScreenKey, ComponentType<ScreenProps>>> = {
    today: TodayScreen,
    sales: SalesScreen,
    support: SupportScreen,
    team: TeamScreen,
    renewals: RenewalsScreen,
};
