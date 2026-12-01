import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminSettingsService } from '@/services/adminSettings.service';
import type { AdminSettingDto } from '@/types/adminSettings.types';

export const adminSettingKeys = {
    all: ['admin-settings'] as const,
    one: (key: string) => ['admin-settings', key] as const,
};

/**
 * One company setting of the settings registry (admin plan F-01) with save and reset. Both send the version the screen
 * loaded, so a save after someone else's fails with 409 (show the message and offer Reload) instead of overwriting it.
 *
 *   const { query, save, reset } = useAdminSetting<PasswordPolicy>('security.passwordPolicy');
 *   save.mutate(draft);
 */
export function useAdminSetting<T>(key: string) {
    const queryClient = useQueryClient();
    const query = useQuery({ queryKey: adminSettingKeys.one(key), queryFn: () => adminSettingsService.get<T>(key) });
    const apply = (dto: AdminSettingDto<T>) => {
        queryClient.setQueryData(adminSettingKeys.one(key), dto);
        void queryClient.invalidateQueries({ queryKey: adminSettingKeys.all, exact: true });
    };
    const version = () => queryClient.getQueryData<AdminSettingDto<T>>(adminSettingKeys.one(key))?.version ?? null;
    const save = useMutation({ mutationFn: (value: T) => adminSettingsService.save<T>(key, value, version()), onSuccess: apply });
    const reset = useMutation({ mutationFn: () => adminSettingsService.reset<T>(key, version()), onSuccess: apply });
    return { query, save, reset };
}
