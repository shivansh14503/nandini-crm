import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { pushService } from '@/services/push.service';
import type { BrowserSubscriptionJson } from '@/types/push.types';

/** My Profile › Notifications › Browser notifications (COM-02). */
export const PUSH_STATUS_QUERY_KEY = ['me', 'push'] as const;

export function usePushStatus() {
    return useQuery({ queryKey: PUSH_STATUS_QUERY_KEY, queryFn: () => pushService.status(), staleTime: 60 * 1000 });
}

function usePushMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn: fn, onSettled: () => void queryClient.invalidateQueries({ queryKey: PUSH_STATUS_QUERY_KEY }) });
}

export const useSavePushSubscription = () => usePushMutation((subscription: BrowserSubscriptionJson) => pushService.subscribe(subscription));
export const useDeletePushSubscription = () => usePushMutation((endpoint: string) => pushService.unsubscribe(endpoint));
export const useRemovePushDevice = () => usePushMutation((id: string) => pushService.removeDevice(id));
export const useTestPush = () => usePushMutation(() => pushService.test());
