import { ROUTES } from '@/config/constants';
import type { PulseMe } from '@/types/pulse.types';

/** The tabs of the Pulse page, in order. */
export const PULSE_TABS = ['settings'] as const;
export type PulseTab = (typeof PULSE_TABS)[number];

export const pulseHref = (tab: PulseTab) => `${ROUTES.PULSE}?tab=${tab}`;

/** The tabs a person may open: the settings need the Monitoring area, which is what sees everyone. */
export const tabsFor = (me: PulseMe): readonly PulseTab[] => PULSE_TABS.filter((tab) => tab !== 'settings' || me.sees === 'everyone');
