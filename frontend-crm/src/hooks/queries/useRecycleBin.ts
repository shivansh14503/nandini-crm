import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { recycleBinService, type RecycleBinQuery } from '@/services/recycleBin.service';
import type { CrmModuleKey } from '@/types/formConfig.types';
import { RECYCLE_BIN_SETTING_KEY, type RecycleBinSettings } from '@/types/recycleBin.types';
import { useAdminSetting } from './useAdminSetting';

/** Admin › Data › Recycle bin (DAT-06). */
export const RECYCLE_BIN_KEY = ['recycle-bin'] as const;

export function useRecycleBin(q: RecycleBinQuery) {
    return useQuery({ queryKey: [...RECYCLE_BIN_KEY, 'list', q], queryFn: () => recycleBinService.list(q), placeholderData: keepPreviousData, staleTime: 15_000 });
}

export function useRecycleBinCounts() {
    return useQuery({ queryKey: [...RECYCLE_BIN_KEY, 'counts'], queryFn: () => recycleBinService.counts(), staleTime: 15_000 });
}

export function useRecycleBinRestore() {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ module, ids }: { module: CrmModuleKey; ids: string[] }) => recycleBinService.restore(module, ids),
        // Restored records are back in their lists: every list query refreshes on its next read.
        onSuccess: () => queryClient.invalidateQueries(),
    });
}

/** The `data.recycleBin` company setting (how long deleted records are kept). */
export function useRecycleBinSetting() {
    const queryClient = useQueryClient();
    const setting = useAdminSetting<RecycleBinSettings>(RECYCLE_BIN_SETTING_KEY);
    return { ...setting, refresh: () => queryClient.invalidateQueries({ queryKey: RECYCLE_BIN_KEY }) };
}
