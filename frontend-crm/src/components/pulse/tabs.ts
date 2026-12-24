import { ROUTES } from '@/config/constants';
import type { PulseMe } from '@/types/pulse.types';

/** The tabs of the Pulse page, in order. */
export const PULSE_TABS = ['now', 'settings'] as const;
export type PulseTab = (typeof PULSE_TABS)[number];

/** The address of a tab, narrowed to a manager's team. */
export const pulseHref = (tab: PulseTab, team: string | null = null) => `${ROUTES.PULSE}?${new URLSearchParams({ tab, ...(team ? { team } : {}) })}`;

/** The tabs a person may open: the settings need the Monitoring area, which is what sees everyone. */
export const tabsFor = (me: PulseMe): readonly PulseTab[] => PULSE_TABS.filter((tab) => tab !== 'settings' || me.sees === 'everyone');
