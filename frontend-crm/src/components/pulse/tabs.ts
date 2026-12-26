import { ROUTES } from '@/config/constants';
import type { PulseMe } from '@/types/pulse.types';

/** The tabs of the Pulse page, in order. */
export const PULSE_TABS = ['now', 'team', 'usage', 'neglected', 'views', 'settings'] as const;
export type PulseTab = (typeof PULSE_TABS)[number];

export const TAB_LABELS: Record<PulseTab, string> = { now: 'Right now', team: 'Team', usage: 'CRM usage', neglected: 'Neglected', views: 'View log', settings: 'Settings' };

/** The periods of the Team and CRM usage tabs (backend `daysQuerySchema`). */
export const TEAM_PERIODS = ['this_week', 'last_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days', 'custom'] as const;
export type TeamPeriod = (typeof TEAM_PERIODS)[number];
export interface TeamPeriodPick {
    period: TeamPeriod;
    /** Two days of the viewer's own (`custom`). */
    from?: string;
    to?: string;
}
/** Without any days in the address. How often somebody uses the CRM shows over weeks only. */
export const USUAL_PERIOD = { team: { period: 'last_7_days' }, usage: { period: 'last_30_days' } } as const satisfies Partial<Record<PulseTab, TeamPeriodPick>>;

const isDay = (value: string | null): value is string => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The period in an address; null when nothing in it reads as one. */
export function teamPeriodOf(params: Pick<URLSearchParams, 'get'>): TeamPeriodPick | null {
    const period = TEAM_PERIODS.find((one) => one === params.get('period'));
    if (!period) return null;
    if (period !== 'custom') return { period };
    const [from, to] = [params.get('from'), params.get('to')];
    return isDay(from) && isDay(to) ? { period, from, to } : null;
}

/** Untouched for how many days, on the Neglected tab (backend `NEGLECTED_DAYS`). */
export const NEGLECTED_DAYS = [7, 14, 30, 60, 90] as const;
export type NeglectedDays = (typeof NEGLECTED_DAYS)[number];

/** The days in an address, `days=30`; two weeks without any. */
export const neglectedDaysOf = (value: string | null): NeglectedDays => NEGLECTED_DAYS.find((days) => String(days) === value) ?? 14;

/** The query of a tab, narrowed to a manager's team; what a person's day is given to find the way back. */
export const pulseQuery = (tab: PulseTab, team: string | null = null, pick: TeamPeriodPick | { days: string } | null = null): string => new URLSearchParams({ tab, ...(team ? { team } : {}), ...pick }).toString();

export const pulseHref = (...place: Parameters<typeof pulseQuery>) => `${ROUTES.PULSE}?${pulseQuery(...place)}`;

/** The tabs about how Pulse itself is used: for the admin area Pulse, and never narrowed to a team. */
const ADMIN_TABS: readonly PulseTab[] = ['views', 'settings'];
export const isAdminTab = (tab: PulseTab): boolean => ADMIN_TABS.includes(tab);

/** The tabs a person may open: those about people for who sees anybody, the others for who holds the admin area Pulse. */
export const tabsFor = ({ sees, manages }: PulseMe): readonly PulseTab[] => PULSE_TABS.filter((tab) => (isAdminTab(tab) ? manages : sees !== 'nobody'));

/** The address of one person's day; `back` is the query (`pulseQuery`) of the screen it was opened from. */
export function personHref(username: string, { date = null, back = null }: { date?: string | null; back?: string | null } = {}): string {
    const params = new URLSearchParams({ ...(date ? { date } : {}), ...(back ? { back } : {}) }).toString();
    return `${ROUTES.PULSE}/${encodeURIComponent(username)}${params ? `?${params}` : ''}`;
}
