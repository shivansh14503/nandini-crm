import { useQuery } from '@tanstack/react-query';
import { notificationCenterService } from '@/services/notificationCenter.service';

/** Admin › Notifications (COM-02): the types and what the page needs besides the setting. */
export function useNotificationCenterOverview() {
    return useQuery({ queryKey: ['admin-notification-center'] as const, queryFn: () => notificationCenterService.overview(), staleTime: 60 * 1000 });
}
