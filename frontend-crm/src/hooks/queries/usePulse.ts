import { keepPreviousData, useInfiniteQuery, useMutation, useQuery, useQueryClient, type InfiniteData } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { pulseService, type PulseExportsQuery, type PulseNeglectedQuery, type PulseSignedInAsQuery, type PulseTeamQuery, type PulseViewsFilter } from '@/services/pulse.service';
import type { GoalTargetInput } from '@/types/dashboard.types';
import type { LocationScreen } from '@/types/pulseLocation.types';
import type { PulseDays, PulseGoalKey, PulseNeglected, PulseNow, PulsePersonDay, PulseTeamWork } from '@/types/pulseScreens.types';
import { saveBlob } from '@/utils/csvExport';

export const pulseKeys = {
    all: ['pulse'] as const,
    me: ['pulse', 'me'] as const,
    overview: ['pulse', 'overview'] as const,
    now: ['pulse', 'now'] as const,
    day: ['pulse', 'day'] as const,
    team: ['pulse', 'team'] as const,
    usage: ['pulse', 'usage'] as const,
    exports: ['pulse', 'exports'] as const,
    signedInAs: ['pulse', 'signed-in-as'] as const,
    neglected: ['pulse', 'neglected'] as const,
    views: ['pulse', 'views'] as const,
    goals: ['pulse', 'goals'] as const,
    location: ['pulse', 'location'] as const,
    places: ['pulse', 'places'] as const,
};

/** How soon an open tab notices that an admin turned Pulse on or off. */
const ME_REFRESH_MS = 5 * 60_000;

/** Whether the signed-in user's activity is recorded, and whose activity they may see. */
export function usePulseMe() {
    const { user } = useAuth();
    return useQuery({ queryKey: pulseKeys.me, queryFn: () => pulseService.me(), enabled: Boolean(user), staleTime: ME_REFRESH_MS, refetchInterval: ME_REFRESH_MS });
}

/** Who looked at whose activity (admin area Pulse), read again each time the tab opens. */
export const usePulseViews = (filter: PulseViewsFilter) =>
    useInfiniteQuery({ queryKey: [...pulseKeys.views, filter], queryFn: ({ pageParam }) => pulseService.views(filter, pageParam), initialPageParam: null as string | null, getNextPageParam: (last) => last.nextCursor, refetchOnMount: 'always' });

/** How often Right now reads itself again while its tab is in front. */
export const NOW_REFRESH_MS = 30_000;

/** What everybody is doing right now; `team` narrows it to a manager and the people below them. */
export const usePulseNow = (team: string | null, enabled: boolean) =>
    useQuery({ queryKey: [...pulseKeys.now, team], queryFn: () => pulseService.now(team), enabled, refetchInterval: NOW_REFRESH_MS, refetchIntervalInBackground: false, refetchOnWindowFocus: true, placeholderData: keepPreviousData });

/** Today goes on: a page with it reads itself again. */
const DAY_REFRESH_MS = 60_000;

/** What one person did on a day or several; `days` null = today. The days before stay in view while others of the same person are read. */
export const usePulseDay = (username: string, days: PulseDays | null, enabled = true) =>
    useQuery({
        queryKey: [...pulseKeys.day, username, days],
        queryFn: () => pulseService.day(username, days),
        enabled,
        // Only days with today among them say what goes on now.
        refetchInterval: ({ state }) => (state.data?.now ? DAY_REFRESH_MS : false),
        refetchIntervalInBackground: false,
        placeholderData: (before, query) => (query?.queryKey[2] === username ? before : undefined),
    });

/** Everybody on one page: how much the CRM was used over some days, what was done and what left it. */
export const usePulseOverview = (query: PulseTeamQuery, enabled: boolean) =>
    useQuery({ queryKey: [...pulseKeys.overview, query], queryFn: () => pulseService.overview(query), enabled, placeholderData: keepPreviousData });

/** What people got done over some days. */
export const usePulseTeam = (query: PulseTeamQuery, enabled: boolean) => useQuery({ queryKey: [...pulseKeys.team, query], queryFn: () => pulseService.team(query), enabled, placeholderData: keepPreviousData });

/** How much people use the CRM over some days. */
export const usePulseUsage = (query: PulseTeamQuery, enabled: boolean) => useQuery({ queryKey: [...pulseKeys.usage, query], queryFn: () => pulseService.usage(query), enabled, placeholderData: keepPreviousData });

/** What people exported, made PDFs of and printed over some days. */
export const usePulseExports = (query: PulseExportsQuery, enabled: boolean) =>
    useInfiniteQuery({ queryKey: [...pulseKeys.exports, query], queryFn: ({ pageParam }) => pulseService.exports(query, pageParam), initialPageParam: 0, getNextPageParam: (last) => last.next, enabled, placeholderData: keepPreviousData });

/** Who was signed in as whom over some days, and what they did then. */
export const usePulseSignedInAs = (query: PulseSignedInAsQuery, enabled: boolean) =>
    useInfiniteQuery({ queryKey: [...pulseKeys.signedInAs, query], queryFn: ({ pageParam }) => pulseService.signedInAs(query, pageParam), initialPageParam: 0, getNextPageParam: (last) => last.next, enabled, placeholderData: keepPreviousData });

/** Open leads and opportunities nothing has happened on for days. */
export const usePulseNeglected = (query: PulseNeglectedQuery, enabled: boolean) =>
    useInfiniteQuery({ queryKey: [...pulseKeys.neglected, query], queryFn: ({ pageParam }) => pulseService.neglected(query, pageParam), initialPageParam: 0, getNextPageParam: (last) => last.next, enabled, placeholderData: keepPreviousData });

export const useExportPulseTeam = () => useMutation({ mutationFn: ({ query, rows }: { query: PulseTeamQuery; rows: 'people' | 'days' }) => pulseService.teamFile(query, rows), onSuccess: ({ blob, fileName }) => saveBlob(blob, fileName) });

/** The people whose daily goals the user sets: read while the dialog is open. */
export const usePulseGoals = () => useQuery({ queryKey: pulseKeys.goals, queryFn: () => pulseService.goals(), staleTime: 0, gcTime: 0 });

/** Sets daily goals from today on; the screens that show them are read again. */
export function useSavePulseGoals() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (goals: GoalTargetInput<PulseGoalKey>[]) => pulseService.saveGoals(goals),
        onSuccess: () => Promise.all([pulseKeys.now, pulseKeys.day, pulseKeys.team].map((queryKey) => queryClient.invalidateQueries({ queryKey }))),
    });
}

/** Somebody's open CRM answers a ping within this long, or it is in the background or closed. */
export const PING_ANSWER_MS = 60_000;
/** While a ping waits for its answer the screen reads itself again this often. */
const PING_REFRESH_MS = 4_000;

/** Whether the place of anybody was asked for a moment ago, and hasn't come yet. */
const isAnswerDue = (screen: LocationScreen | undefined) => Boolean(screen?.people.some(({ pingedAt, inFront }) => pingedAt && inFront && Date.now() - Date.parse(pingedAt) < PING_ANSWER_MS));

/** Where everybody is, or was last; `team` narrows it to a manager and the people below them. */
export const usePulseLocations = (team: string | null, enabled: boolean) =>
    useQuery({
        queryKey: [...pulseKeys.location, team],
        queryFn: () => pulseService.locations(team),
        enabled,
        refetchInterval: ({ state }) => (isAnswerDue(state.data) ? PING_REFRESH_MS : NOW_REFRESH_MS),
        refetchIntervalInBackground: false,
        refetchOnWindowFocus: true,
        placeholderData: keepPreviousData,
    });

/** One person's places on a day; `lastAt` = when the last one known is from, so a new one is read at once. */
export const usePulsePlaces = (username: string, date: string | null, lastAt: string | null) =>
    useQuery({ queryKey: [...pulseKeys.places, username, date, date === null ? lastAt : null], queryFn: () => pulseService.places(username, date), placeholderData: (before, query) => (query?.queryKey[2] === username ? before : undefined) });

/** Asks somebody's open CRM where they are now; the answer comes with the next readings of the screen. */
export function usePingPerson() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (username: string) => pulseService.ping(username),
        onSuccess: (row) => queryClient.setQueriesData<LocationScreen>({ queryKey: pulseKeys.location }, (screen) => screen && { ...screen, people: screen.people.map((one) => (one.person.username === row.person.username ? row : one)) }),
    });
}

export interface Reminder {
    username: string;
    /** One open record of theirs; null = their work in general. */
    record: { module: string; id: string } | null;
}

/** Asks somebody to look at their work, with a notification. */
export function useRemindPerson() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ username, record }: Reminder) => pulseService.remind(username, record),
        onSuccess: ({ remindedAt }, { username, record }) => {
            if (record) {
                const isIt = (one: { module: string; id: string | null }) => one.id === record.id && one.module === record.module;
                queryClient.setQueriesData<InfiniteData<PulseNeglected>>(
                    { queryKey: pulseKeys.neglected },
                    (data) => data && { ...data, pages: data.pages.map((page) => ({ ...page, records: page.records.map((row) => (isIt(row.record) ? { ...row, remindedAt } : row)) })) },
                );
                queryClient.setQueriesData<PulsePersonDay>({ queryKey: [...pulseKeys.day, username] }, (day) => day && { ...day, tasks: day.tasks.map((task) => (isIt(task.record) ? { ...task, remindedAt } : task)) });
            } else {
                queryClient.setQueriesData<PulseNow>({ queryKey: pulseKeys.now }, (now) => now && { ...now, people: now.people.map((row) => (row.person.username === username ? { ...row, remindedAt } : row)) });
                queryClient.setQueriesData<PulseTeamWork>({ queryKey: pulseKeys.team }, (team) => team && { ...team, people: team.people.map((row) => (row.person.username === username ? { ...row, remindedAt } : row)) });
            }
        },
    });
}
