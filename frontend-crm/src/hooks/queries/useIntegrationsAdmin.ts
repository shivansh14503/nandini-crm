import { useInfiniteQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { queryKeys } from '@/hooks/queries/queryKeys';
import { refreshAfterPull } from '@/components/integrations/useCalendarConnections';
import { integrationsAdminService } from '@/services/integrationsAdmin.service';
import type { CalendarSyncSettings, Connector, ConnectorItemOutcome, IndiamartSavePayload, IntegrationProviderKey, PersonCalendarPayload, PersonEmailPayload, SaveProviderPayload, TestConnectionPayload } from '@/types/integration.types';

/** Admin › Integrations: providers, readiness, calendar settings and Followup Types in one read. */
export function useIntegrationsAdmin() {
    return useQuery({ queryKey: queryKeys.integrations.admin(), queryFn: integrationsAdminService.get, staleTime: 30 * 1000 });
}

/** Active, non-group users with their company email issue and their calendar sync. */
export function usePeople() {
    return useQuery({ queryKey: queryKeys.integrations.people(), queryFn: integrationsAdminService.people, staleTime: 30 * 1000 });
}

/** All integrations tab: every connector's health (refreshed each minute while the tab is open, every 5 s while IndiaMART pulls). */
export function useIntegrationsOverview() {
    return useQuery({
        queryKey: queryKeys.integrations.overview(),
        queryFn: integrationsAdminService.overview,
        staleTime: 15_000,
        refetchInterval: (query) => (query.state.data?.some((c) => c.indiamart?.running) ? 5_000 : 60_000),
    });
}

/** QuickEmailVerification set-up: each save puts the fresh card into the overview. */
export function useQevMutations() {
    const queryClient = useQueryClient();
    const put = (next: Connector) => {
        queryClient.setQueryData<Connector[]>(queryKeys.integrations.overview(), (list) => list?.map((c) => (c.key === next.key ? next : c)));
        // Email Validation reads whether a key is set.
        void queryClient.invalidateQueries({ queryKey: ['email-validation'] });
    };
    return {
        save: useMutation({ mutationFn: (body: { enabled?: boolean; apiKey?: string }) => integrationsAdminService.saveQev(body), onSuccess: put }),
        removeKey: useMutation({ mutationFn: () => integrationsAdminService.removeQevKey(), onSuccess: put }),
        test: useMutation({ mutationFn: (apiKey?: string) => integrationsAdminService.testQev(apiKey) }),
    };
}

const RUNS_PAGE = 25;

/** IndiaMART (INT-01): key, settings, on / off, Pull now and retries; each puts the fresh card into the overview. */
export function useIndiamartMutations() {
    const queryClient = useQueryClient();
    const put = (next: Connector) => queryClient.setQueryData<Connector[]>(queryKeys.integrations.overview(), (list) => list?.map((c) => (c.key === next.key ? next : c)));
    const refresh = () => {
        void queryClient.invalidateQueries({ queryKey: queryKeys.integrations.overview() });
        void queryClient.invalidateQueries({ queryKey: ['integrations', 'indiamart'] });
    };
    return {
        save: useMutation({ mutationFn: (body: IndiamartSavePayload) => integrationsAdminService.saveIndiamart(body), onSuccess: put }),
        removeKey: useMutation({ mutationFn: () => integrationsAdminService.removeIndiamartKey(), onSuccess: put }),
        test: useMutation({ mutationFn: (apiKey?: string) => integrationsAdminService.testIndiamart(apiKey), onSettled: refresh }),
        pull: useMutation({ mutationFn: () => integrationsAdminService.pullIndiamart(), onSuccess: refresh }),
        retry: useMutation({ mutationFn: (id: string) => integrationsAdminService.retryIndiamartItem(id), onSuccess: refresh }),
    };
}

/** IndiaMART run log, newest first (every 5 s while a pull runs). */
export function useIndiamartRuns(enabled = true) {
    return useInfiniteQuery({
        queryKey: queryKeys.integrations.indiamartRuns(),
        queryFn: ({ pageParam }) => integrationsAdminService.indiamartRuns(pageParam),
        initialPageParam: undefined as string | undefined,
        getNextPageParam: (last) => (last.length >= RUNS_PAGE ? last[last.length - 1]?.startedAt : undefined),
        enabled,
        refetchInterval: (query) => (query.state.data?.pages[0]?.some((r) => r.status === 'running') ? 5_000 : 60_000),
    });
}

/** The enquiries one run handled. */
export function useIndiamartRunItems(runId: string | null, running = false) {
    return useQuery({
        queryKey: queryKeys.integrations.indiamartRunItems(runId ?? ''),
        queryFn: () => integrationsAdminService.indiamartRunItems(runId as string),
        enabled: Boolean(runId),
        refetchInterval: running ? 5_000 : false,
    });
}

/** Enquiries by outcome (the "could not be added" list). */
export function useIndiamartItems(outcome: ConnectorItemOutcome, enabled = true) {
    return useQuery({ queryKey: queryKeys.integrations.indiamartItems(outcome), queryFn: () => integrationsAdminService.indiamartItems(outcome), enabled });
}

function useIntegrationsMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: fn,
        onSuccess: () => {
            void queryClient.invalidateQueries({ queryKey: queryKeys.integrations.all });
        },
    });
}

export const useSaveProvider = () =>
    useIntegrationsMutation(({ provider, payload }: { provider: IntegrationProviderKey; payload: SaveProviderPayload }) => integrationsAdminService.saveProvider(provider, payload));
export const useClearProviderSecret = () => useIntegrationsMutation((provider: IntegrationProviderKey) => integrationsAdminService.clearSecret(provider));
export const useTestProvider = () =>
    useIntegrationsMutation(({ provider, payload }: { provider: IntegrationProviderKey; payload?: TestConnectionPayload }) => integrationsAdminService.testProvider(provider, payload));
export const useSaveCalendarSettings = () => useIntegrationsMutation((patch: Partial<CalendarSyncSettings>) => integrationsAdminService.saveSettings(patch));
export const useSaveSyncTypes = () => useIntegrationsMutation((changes: Record<string, boolean>) => integrationsAdminService.saveSyncTypes(changes));
export const useSaveVideoTypes = () => useIntegrationsMutation((changes: Record<string, boolean>) => integrationsAdminService.saveVideoTypes(changes));
/** The user directory (master data) carries emails too: the service broadcasts MASTER_DATA_SYNC_ENTITY, so every tab refreshes it. */
export const useSetPersonEmail = () =>
    useIntegrationsMutation(({ username, payload }: { username: string; payload: PersonEmailPayload }) => integrationsAdminService.setPersonEmail(username, payload));
/** A person's calendar choice (QueryProvider also refreshes the person's own status card). */
export const useSetPersonCalendar = () =>
    useIntegrationsMutation(({ username, payload }: { username: string; payload: PersonCalendarPayload }) => integrationsAdminService.setPersonCalendar(username, payload));
export const useCheckPersonCalendar = () => useIntegrationsMutation((username: string) => integrationsAdminService.checkPersonCalendar(username));
/** "Sync now" on a person: their calendar changes come back (activities refresh when the pull changed some). */
export function useSyncPersonCalendar() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (username: string) => integrationsAdminService.syncPersonCalendar(username),
        // refreshAfterPull re-reads the People rows too (again after a queued pull has had time to run).
        onSuccess: (person) => refreshAfterPull(queryClient, person.sync),
    });
}
