import { ROUTES } from '@/config/constants';
import type { PulseMe } from '@/types/pulse.types';
import type { PulseDays, PulseUsageLevel } from '@/types/pulseScreens.types';

/** The tabs of the Pulse page, in order. */
export const PULSE_TABS = ['overview', 'now', 'location', 'team', 'usage', 'exports', 'signed-in-as', 'neglected', 'views', 'settings'] as const;
export type PulseTab = (typeof PULSE_TABS)[number];

export const TAB_LABELS: Record<PulseTab, string> = {
    overview: 'Overview',
    now: 'Right now',
    location: 'Location',
    team: 'Team',
    usage: 'CRM usage',
    exports: 'Exports and prints',
    'signed-in-as': 'Signed in as',
    neglected: 'Neglected',
    views: 'View log',
    settings: 'Settings',
};

/** What each tab tells, in a line under its name. */
export const TAB_HINTS: Record<PulseTab, string> = {
    overview: 'Everyone on one page: how much the CRM was used, what got done in it, and what was taken out of it.',
    now: 'Who is using the CRM at this moment, what they have open, and who may need help.',
    location: 'Where people are, or were last, while they had the CRM open.',
    team: 'What each person got done on the days you pick, and how much of it was on time.',
    usage: 'How much people use the CRM, and which modules nobody opens.',
    exports: 'What people took out of the CRM: exported files, PDFs of records, and printed pages.',
    'signed-in-as': 'Who signed in as another person, for how long, and what they changed while they were in that account.',
    neglected: 'Open leads and opportunities that nobody has touched for a while, and whose they are.',
    views: 'Who looked at whose activity in Pulse, and when.',
    settings: 'What Pulse records, who counts as needing attention, and how long it is all kept.',
};

/** The periods of the tabs about some days: Overview, Team, CRM usage, Exports and prints, Signed in as (backend `daysQuerySchema`). */
export const TEAM_PERIODS = ['today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days', 'custom'] as const;
export type TeamPeriod = (typeof TEAM_PERIODS)[number];
export interface TeamPeriodPick {
    period: TeamPeriod;
    /** Two days of the viewer's own (`custom`). */
    from?: string;
    to?: string;
}
/** Without any days in the address. How much somebody uses the CRM, and what they take out of it, shows over weeks only. */
export const USUAL_PERIOD = {
    overview: { period: 'last_30_days' },
    team: { period: 'last_7_days' },
    usage: { period: 'last_30_days' },
    exports: { period: 'last_30_days' },
    'signed-in-as': { period: 'last_30_days' },
} as const satisfies Partial<Record<PulseTab, TeamPeriodPick>>;

const isDay = (value: string | null): value is string => value !== null && /^\d{4}-\d{2}-\d{2}$/.test(value);

/** The period in an address; null when nothing in it reads as one. */
export function teamPeriodOf(params: Pick<URLSearchParams, 'get'>): TeamPeriodPick | null {
    const period = TEAM_PERIODS.find((one) => one === params.get('period'));
    if (!period) return null;
    if (period !== 'custom') return { period };
    const [from, to] = [params.get('from'), params.get('to')];
    return isDay(from) && isDay(to) ? { period, from, to } : null;
}

const LEVELS: readonly PulseUsageLevel[] = ['high', 'medium', 'low', 'inactive'];

/** What CRM usage opens narrowed to, `level=low`; null = everybody. */
export const usageLevelOf = (value: string | null): PulseUsageLevel | null => LEVELS.find((level) => level === value) ?? null;

/** Untouched for how many days, on the Neglected tab (backend `NEGLECTED_DAYS`). */
export const NEGLECTED_DAYS = [7, 14, 30, 60, 90] as const;
export type NeglectedDays = (typeof NEGLECTED_DAYS)[number];

/** The days in an address, `days=30`; two weeks without any. */
export const neglectedDaysOf = (value: string | null): NeglectedDays => NEGLECTED_DAYS.find((days) => String(days) === value) ?? 14;

/** The query of a tab, narrowed to a manager's team; what a person's day is given to find the way back. */
export const pulseQuery = (tab: PulseTab, team: string | null = null, pick: (TeamPeriodPick & { level?: PulseUsageLevel }) | { days: string } | null = null): string => new URLSearchParams({ tab, ...(team ? { team } : {}), ...pick }).toString();

export const pulseHref = (...place: Parameters<typeof pulseQuery>) => `${ROUTES.PULSE}?${pulseQuery(...place)}`;

/** The tabs about how Pulse itself is used: for the admin area Pulse, and never narrowed to a team. */
const ADMIN_TABS: readonly PulseTab[] = ['views', 'settings'];
export const isAdminTab = (tab: PulseTab): boolean => ADMIN_TABS.includes(tab);

/** The tabs a person may open: those about people for who sees anybody, the others by a right of their own. */
export const tabsFor = ({ sees, locates, manages }: PulseMe): readonly PulseTab[] =>
    PULSE_TABS.filter((tab) => {
        if (isAdminTab(tab)) return manages;
        if (tab === 'location') return locates;
        // Told only to who sees both people: a manager doesn't see the admin who was in an account of their team.
        if (tab === 'signed-in-as') return sees === 'everyone';
        return sees !== 'nobody';
    });

/** The days in the address of a person's page: `date=` one, `from=&to=` several; null = today. */
export function personDaysOf(params: Pick<URLSearchParams, 'get'>): PulseDays | null {
    const [date, from, to] = [params.get('date'), params.get('from'), params.get('to')];
    if (isDay(from) && isDay(to) && from <= to) return { from, to };
    return isDay(date) ? { from: date, to: date } : null;
}

/** The address of what one person did on some days, today by default; `back` is the query (`pulseQuery`) of the screen it was opened from. */
export function personHref(username: string, { days = null, back = null }: { days?: PulseDays | null; back?: string | null } = {}): string {
    const query: Record<string, string> = days === null ? {} : days.from === days.to ? { date: days.from } : { from: days.from, to: days.to };
    return `${ROUTES.PULSE}?${new URLSearchParams({ person: username, ...query, ...(back ? { back } : {}) }).toString()}`;
}
