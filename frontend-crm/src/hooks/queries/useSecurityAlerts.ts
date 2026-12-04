import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AUDIT_LOG_KEY } from '@/components/settings/audit-log/auditLogUi';
import { auditAdminService } from '@/services/auditAdmin.service';
import type { SecurityAlertDetail, SecurityAlertStatusFilter } from '@/types/securityAlert.types';

/** Under the audit log's root key, so the page's Refresh reloads the alerts too. */
export const securityAlertKeys = {
    all: [...AUDIT_LOG_KEY, 'alerts'] as const,
    list: (status: SecurityAlertStatusFilter, page: number, pageSize: number) => [...AUDIT_LOG_KEY, 'alerts', 'list', status, page, pageSize] as const,
    summary: () => [...AUDIT_LOG_KEY, 'alerts', 'summary'] as const,
    one: (id: number) => [...AUDIT_LOG_KEY, 'alerts', 'one', id] as const,
};

/** One page of the Alerts tab (newest first); the previous page stays on screen while the next loads. */
export function useSecurityAlerts(status: SecurityAlertStatusFilter, page: number, pageSize = 25, enabled = true) {
    return useQuery({
        queryKey: securityAlertKeys.list(status, page, pageSize),
        queryFn: () => auditAdminService.alerts(status, page, pageSize),
        placeholderData: keepPreviousData,
        enabled,
    });
}

/** Open / acknowledged counts (the Open alerts tile); checked again every minute while the page is open. */
export function useSecurityAlertSummary() {
    return useQuery({ queryKey: securityAlertKeys.summary(), queryFn: () => auditAdminService.alertSummary(), refetchInterval: 60_000 });
}

export function useSecurityAlert(id: number | null) {
    return useQuery({ queryKey: securityAlertKeys.one(id ?? 0), queryFn: () => auditAdminService.alert(id!), enabled: id !== null });
}

/** After a change: the alert as saved, and every list / count reloaded (another admin may have changed others). */
function useAlertMutation<V>(mutationFn: (vars: V) => Promise<SecurityAlertDetail>) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn,
        onSuccess: (alert) => {
            queryClient.setQueryData(securityAlertKeys.one(alert.id), alert);
            void queryClient.invalidateQueries({ queryKey: securityAlertKeys.all });
            // Acknowledge / Resolve write an audit entry.
            void queryClient.invalidateQueries({ queryKey: [...AUDIT_LOG_KEY, 'list'] });
        },
        // 409 ALERT_STATE_CHANGED: someone else resolved it; show what is saved now.
        onError: () => void queryClient.invalidateQueries({ queryKey: securityAlertKeys.all }),
    });
}

export function useAcknowledgeAlert() {
    return useAlertMutation((id: number) => auditAdminService.acknowledgeAlert(id));
}

export function useResolveAlert() {
    return useAlertMutation(({ id, note }: { id: number; note?: string }) => auditAdminService.resolveAlert(id, note));
}
