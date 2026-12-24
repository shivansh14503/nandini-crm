import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { pulseService } from '@/services/pulse.service';

export const pulseKeys = {
    all: ['pulse'] as const,
    me: ['pulse', 'me'] as const,
    noticePeople: ['pulse', 'notice-people'] as const,
};

/** How soon an open tab notices that an admin turned Pulse on or off, or changed the notice. */
const ME_REFRESH_MS = 5 * 60_000;

/** Whether the signed-in user's activity is recorded, the notice they have to accept, and whose activity they may see. */
export function usePulseMe() {
    const { user } = useAuth();
    return useQuery({ queryKey: pulseKeys.me, queryFn: () => pulseService.me(), enabled: Boolean(user), staleTime: ME_REFRESH_MS, refetchInterval: ME_REFRESH_MS });
}

export function useAcceptPulseNotice() {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn: () => pulseService.acceptNotice(), onSuccess: (me) => queryClient.setQueryData(pulseKeys.me, me) });
}

/** Who accepted the notice and who hasn't (Monitoring area). */
export const usePulseNoticePeople = (enabled: boolean) => useQuery({ queryKey: pulseKeys.noticePeople, queryFn: () => pulseService.noticePeople(), enabled });
