import { createContext, useContext, useSyncExternalStore } from 'react';
import type { DashboardFilters, DashboardPeople, PeopleChoice, Period, PeriodPreset } from '@/types/dashboard.types';

/**
 * Whose records and which period the Dashboard page shows (CRM-595). The pick stays on this device between visits,
 * like the light / dark mode, and is the same for every dashboard the user opens.
 */

const STORAGE_KEY = 'crm:dashboard:filters';

export const EVERYONE: PeopleChoice = { kind: 'everyone' };
export const ALL_TIME: Period = { preset: 'all' };
const DEFAULT_FILTERS: DashboardFilters = { people: EVERYONE, period: ALL_TIME };

/** The periods the page offers, in the order its picker lists them. */
export const PERIOD_OPTIONS: { value: PeriodPreset; label: string }[] = [
    { value: 'all', label: 'All time' },
    { value: 'today', label: 'Today' },
    { value: 'this_week', label: 'This week' },
    { value: 'this_month', label: 'This month' },
    { value: 'last_month', label: 'Last month' },
    { value: 'this_quarter', label: 'This quarter' },
    { value: 'last_quarter', label: 'Last quarter' },
    { value: 'this_year', label: 'This financial year' },
    { value: 'last_7_days', label: 'Last 7 days' },
    { value: 'last_30_days', label: 'Last 30 days' },
    { value: 'last_90_days', label: 'Last 90 days' },
    { value: 'custom', label: 'Custom dates' },
];

const PRESETS = new Set<string>(PERIOD_OPTIONS.map((o) => o.value));
const isDay = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`));

/** What was stored, as far as it still reads; anything else is the default. */
function parse(raw: string | null): DashboardFilters {
    if (!raw) return DEFAULT_FILTERS;
    try {
        const stored = JSON.parse(raw) as { people?: { kind?: unknown; username?: unknown }; period?: { preset?: unknown; from?: unknown; to?: unknown } };
        const kind = stored.people?.kind;
        const username = stored.people?.username;
        const people: PeopleChoice = kind === 'me' || kind === 'team' ? { kind } : kind === 'user' && typeof username === 'string' && username ? { kind, username } : EVERYONE;
        const preset = stored.period?.preset;
        const { from, to } = stored.period ?? {};
        const period: Period =
            preset === 'custom' ? (isDay(from) && isDay(to) ? { preset, from, to } : ALL_TIME) : typeof preset === 'string' && PRESETS.has(preset) ? { preset: preset as PeriodPreset } : ALL_TIME;
        return { people, period };
    } catch {
        return DEFAULT_FILTERS;
    }
}

const listeners = new Set<() => void>();
// One object per stored text, so a render that reads it twice gets the same one.
let cached: { raw: string | null; value: DashboardFilters } = { raw: null, value: DEFAULT_FILTERS };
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

function current(): DashboardFilters {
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

/** The user's pick; the server render, and the first paint, show everyone and all time. */
export function useStoredFilters(): DashboardFilters {
    return useSyncExternalStore(subscribe, current, () => DEFAULT_FILTERS);
}

/** Changes the pick. */
export function setStoredFilters(next: Partial<DashboardFilters>): void {
    const raw = JSON.stringify({ ...current(), ...next });
    try {
        window.localStorage.setItem(STORAGE_KEY, raw);
        unsaved = null;
    } catch {
        unsaved = raw;
    }
    listeners.forEach((listener) => listener());
}

/**
 * The pick as the page can use it: a team or a person the user may no longer pick (someone else signed in on this
 * device, a report moved to another manager) falls back to everyone. Null until the people are known, when the pick
 * needs them.
 */
export function usableFilters(stored: DashboardFilters, people: DashboardPeople | undefined): DashboardFilters | null {
    const { people: choice } = stored;
    if (choice.kind === 'everyone' || choice.kind === 'me') return stored;
    if (!people) return null;
    const allowed = choice.kind === 'user' ? people.users.some((u) => u.username.toLowerCase() === choice.username.toLowerCase()) : people.team > 0;
    return allowed ? stored : { ...stored, people: EVERYONE };
}

/** The filters the widgets of the page run with; null while they are not known yet. */
export const DashboardFiltersContext = createContext<DashboardFilters | null>(DEFAULT_FILTERS);
export const useDashboardFilters = () => useContext(DashboardFiltersContext);

export const periodLabel = (period: Period): string => PERIOD_OPTIONS.find((o) => o.value === period.preset)?.label ?? 'All time';
