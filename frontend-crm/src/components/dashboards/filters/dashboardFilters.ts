import { useSyncExternalStore } from 'react';
import type { DashboardFilterPick, DashboardFilters, DashboardPeople, DefaultPeriodPreset, PeopleChoice, Period, PeriodPreset } from '@/types/dashboard.types';
import { daysApart, daysText } from '../kit/numbers';

/**
 * Whose records and which period the Dashboard page shows (CRM-595). The pick stays on this device between visits,
 * like the light / dark mode, and is the same for every dashboard the user opens. Until the user picks a period, each
 * dashboard shows its own default period (CRM-596), or all time when it has none.
 */

const STORAGE_KEY = 'crm:dashboard:filters';

export const EVERYONE: PeopleChoice = { kind: 'everyone' };
export const ALL_TIME: Period = { preset: 'all' };
const NO_PICK: DashboardFilterPick = { people: EVERYONE, period: null };

const PRESET_LABELS: Readonly<Record<PeriodPreset, string>> = {
    all: 'All time',
    today: 'Today',
    yesterday: 'Yesterday',
    tomorrow: 'Tomorrow',
    this_week: 'This week',
    last_week: 'Last week',
    next_week: 'Next week',
    this_month: 'This month',
    last_month: 'Last month',
    next_month: 'Next month',
    this_quarter: 'This quarter',
    last_quarter: 'Last quarter',
    next_quarter: 'Next quarter',
    this_year: 'This financial year',
    last_7_days: 'Last 7 days',
    last_30_days: 'Last 30 days',
    last_90_days: 'Last 90 days',
    next_7_days: 'Next 7 days',
    next_30_days: 'Next 30 days',
    next_90_days: 'Next 90 days',
    custom: 'Custom dates',
};

/** The periods a whole page can go by and a dashboard can open on: the ones counted from today that don't lie ahead. */
const DEFAULT_PERIODS: readonly DefaultPeriodPreset[] = ['today', 'this_week', 'this_month', 'last_month', 'this_quarter', 'last_quarter', 'this_year', 'last_7_days', 'last_30_days', 'last_90_days'];
/** What the page's own picker offers; a dashlet's time can be any of them all. */
const PRESETS = new Set<string>(['all', ...DEFAULT_PERIODS, 'custom']);
/** A day the server counts (backend `daySchema`): a real one, between these years. */
function isDay(v: unknown): v is string {
    if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v) || v < '1900-01-01' || v > '2999-12-31') return false;
    const day = new Date(`${v}T00:00:00Z`);
    // 30 February reads as 2 March.
    return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(v);
}

/** Two days as a period, whichever of them comes first; null when one of them isn't a day. */
const customOf = (from: unknown, to: unknown): Period | null => (isDay(from) && isDay(to) ? { preset: 'custom', from: from < to ? from : to, to: from < to ? to : from } : null);

/** What was stored, as far as it still reads; anything else is the default. */
function parse(raw: string | null): DashboardFilterPick {
    if (!raw) return NO_PICK;
    try {
        const stored = JSON.parse(raw) as { people?: { kind?: unknown; username?: unknown }; period?: { preset?: unknown; from?: unknown; to?: unknown } | null };
        const kind = stored.people?.kind;
        const username = stored.people?.username;
        const people: PeopleChoice = kind === 'me' || kind === 'team' ? { kind } : kind === 'user' && typeof username === 'string' && username ? { kind, username } : EVERYONE;
        const preset = stored.period?.preset;
        const { from, to } = stored.period ?? {};
        const period: Period | null =
            preset === 'custom' ? customOf(from, to) : typeof preset === 'string' && PRESETS.has(preset) ? { preset: preset as PeriodPreset } : null;
        return { people, period };
    } catch {
        return NO_PICK;
    }
}

const listeners = new Set<() => void>();
// One object per stored text, so a render that reads it twice gets the same one.
let cached: { raw: string | null; value: DashboardFilterPick } = { raw: null, value: NO_PICK };
/** A pick storage refused to keep: it lasts for this visit. */
let unsaved: string | null = null;

function readStored(): string | null {
    if (unsaved !== null) return unsaved;
    try {
        return window.localStorage.getItem(STORAGE_KEY);
    } catch {
        return null;
    }
}

function current(): DashboardFilterPick {
    const raw = readStored();
    if (raw !== cached.raw) cached = { raw, value: parse(raw) };
    return cached.value;
}

function subscribe(listener: () => void): () => void {
    listeners.add(listener);
    // Another tab changed the pick.
    window.addEventListener('storage', listener);
    return () => {
        listeners.delete(listener);
        window.removeEventListener('storage', listener);
    };
}

/** The user's pick; the server render, and the first paint, have none. */
export function useStoredFilters(): DashboardFilterPick {
    return useSyncExternalStore(subscribe, current, () => NO_PICK);
}

/** Changes the pick. */
export function setStoredFilters(next: Partial<DashboardFilterPick>): void {
    const raw = JSON.stringify({ ...current(), ...next });
    try {
        window.localStorage.setItem(STORAGE_KEY, raw);
        unsaved = null;
    } catch {
        unsaved = raw;
    }
    listeners.forEach((listener) => listener());
}

// ── In the address ───────────────────────────────────────────────────────────

const LINK_PARAMS = ['people', 'period', 'from', 'to'] as const;
/** The period each dashboard opens on, said in a link: it wins over what was picked last, like any other. */
const OPENS_ON = 'default';

/** The pick a link carries (`?people=team&period=this_month`), as far as it reads; what it leaves out is what was picked last. */
export function linkedPick(params: Pick<URLSearchParams, 'get'>): Partial<DashboardFilterPick> {
    const who = params.get('people') ?? '';
    const username = who.startsWith('user:') ? who.slice(5).trim() : '';
    const people: PeopleChoice | null = who === 'everyone' || who === 'me' || who === 'team' ? { kind: who } : username ? { kind: 'user', username } : null;
    const preset = params.get('period') ?? '';
    const period: Period | null = preset === 'custom' ? customOf(params.get('from'), params.get('to')) : PRESETS.has(preset) ? { preset: preset as PeriodPreset } : null;
    return { ...(people ? { people } : {}), ...(period || preset === OPENS_ON ? { period } : {}) };
}

/** Writes a pick into an address, so that it can be passed on as it is. */
export function linkPick(params: URLSearchParams, { people, period }: DashboardFilterPick): void {
    LINK_PARAMS.forEach((param) => params.delete(param));
    params.set('people', people.kind === 'user' ? `user:${people.username}` : people.kind);
    params.set('period', period?.preset ?? OPENS_ON);
    if (period?.preset === 'custom' && period.from && period.to) {
        params.set('from', period.from);
        params.set('to', period.to);
    }
}

/** The pick of one address as text to add to a link to another dashboard; '' when it has none. */
export function carriedPick(params: Pick<URLSearchParams, 'get'>): string {
    const kept = new URLSearchParams();
    LINK_PARAMS.forEach((param) => {
        const value = params.get(param);
        if (value) kept.set(param, value);
    });
    const text = kept.toString();
    return text && `&${text}`;
}

/**
 * What the open dashboard's widgets run with: the user's pick, with the dashboard's default period while they picked
 * none. A team or a person the user may no longer pick (someone else signed in on this device, a report moved to
 * another manager) falls back to everyone. Null until the people are known, when the pick needs them.
 */
export function usableFilters(pick: DashboardFilterPick, people: DashboardPeople | undefined, defaultPeriod: DefaultPeriodPreset | null): DashboardFilters | null {
    const period = pick.period ?? (defaultPeriod ? { preset: defaultPeriod } : ALL_TIME);
    const { people: choice } = pick;
    if (choice.kind === 'everyone' || choice.kind === 'me') return { people: choice, period };
    if (!people) return null;
    const allowed = choice.kind === 'user' ? people.users.some((u) => u.username.toLowerCase() === choice.username.toLowerCase()) : people.team > 0;
    return { people: allowed ? choice : EVERYONE, period };
}

export const presetLabel = (preset: PeriodPreset): string => PRESET_LABELS[preset];
/** What a period is called: its preset, or the two days that were picked. */
export const periodText = ({ preset, from, to }: Period, today: string): string => (preset === 'custom' && from && to ? daysText({ from, to }, today) : presetLabel(preset));

/** What a list of days doesn't stretch over. */
const LONG: ReadonlySet<PeriodPreset> = new Set(['last_quarter', 'last_90_days', 'this_quarter', 'this_year', 'next_quarter', 'next_90_days']);
/** Whether a period can be picked where quarters and years can't (`short`), and two dates of one's own have `most` days. */
export const takesPeriod = ({ short = false, most = Infinity }: { short?: boolean; most?: number }, { preset, from, to }: Period): boolean =>
    !(short && LONG.has(preset)) && !(preset === 'custom' && from && to && daysApart(from, to) >= most);

/** The periods a dashboard can open on. */
export const DEFAULT_PERIOD_OPTIONS = DEFAULT_PERIODS.map((value) => ({ value, label: presetLabel(value) }));
