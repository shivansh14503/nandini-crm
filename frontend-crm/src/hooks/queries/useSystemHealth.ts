import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { systemHealthService } from '@/services/systemHealth.service';
import { HEALTH_WARNINGS_SETTING_KEY, type HealthWarnings, type RestoreDrillInput } from '@/types/systemHealth.types';

/** Root of the Storage & Backups queries: invalidating it is the page's Refresh. */
export const systemHealthKeys = {
    all: ['admin-system-health'] as const,
    storage: () => ['admin-system-health', 'storage'] as const,
    backups: () => ['admin-system-health', 'backups'] as const,
};

/** The server caches its live read for 60 s, so asking more often only returns the same answer. */
const STALE_MS = 60_000;

/** Admin › Storage & Backups › Storage (DAT-07). Read again when the window regains focus. */
export function useStorageStatus(enabled = true) {
    return useQuery({ queryKey: systemHealthKeys.storage(), queryFn: () => systemHealthService.storage(), staleTime: STALE_MS, refetchOnWindowFocus: true, enabled });
}

/** Admin › Storage & Backups › Backups (DAT-08). Read again when the window regains focus. */
export function useBackupStatus(enabled = true) {
    return useQuery({ queryKey: systemHealthKeys.backups(), queryFn: () => systemHealthService.backups(), staleTime: STALE_MS, refetchOnWindowFocus: true, enabled });
}

/** Logs a restore drill; the Backups tab reloads so the drill shows in its list and summary. */
export function useRecordRestoreDrill() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: RestoreDrillInput) => systemHealthService.recordRestoreDrill(input),
        onSuccess: () => void queryClient.invalidateQueries({ queryKey: systemHealthKeys.backups() }),
    });
}

/**
 * The `system.healthWarnings` company setting (versioned: a save after another admin's answers 409). GET /storage
 * answers with the size limit it sets (`limitSource: override`), GET /backups with the max age and the level it gives,
 * and both tabs say whether admins are warned, so call `refreshStatus()` after a save: otherwise the tabs keep the old
 * figures until their 60 s staleTime runs out.
 */
export function useHealthWarningsSetting() {
    const queryClient = useQueryClient();
    const setting = useAdminSetting<HealthWarnings>(HEALTH_WARNINGS_SETTING_KEY);
    const refreshStatus = () => queryClient.invalidateQueries({ queryKey: systemHealthKeys.all });
    return { ...setting, refreshStatus };
}
