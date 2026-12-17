import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { sessionsAdminService } from '@/services/sessionsAdmin.service';

export const ADMIN_SESSIONS_QUERY_KEY = ['admin-sessions'] as const;

/** Everyone's signed-in sessions, refreshed every 30 seconds while the page is open (every `refetchMs` for a reader that asks less often). */
export function useAdminSessions(refetchMs = 30_000) {
    return useQuery({ queryKey: ADMIN_SESSIONS_QUERY_KEY, queryFn: sessionsAdminService.list, refetchInterval: refetchMs, staleTime: 10_000 });
}

function useSessionsAdminMutation<V, R>(fn: (vars: V) => Promise<R>) {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn: fn, onSettled: () => queryClient.invalidateQueries({ queryKey: ADMIN_SESSIONS_QUERY_KEY }) });
}

export const useAdminRevokeSession = () => useSessionsAdminMutation(({ userId, sessionId }: { userId: number; sessionId: string }) => sessionsAdminService.revokeOne(userId, sessionId));
export const useAdminRevokeAllSessions = () => useSessionsAdminMutation((userId: number) => sessionsAdminService.revokeAll(userId));
