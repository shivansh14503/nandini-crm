import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { exportFieldSetsService, type ExportFieldSetInput } from '@/services/exportFieldSets.service';
import type { CrmModuleKey } from '@/types/formConfig.types';

/** Admin › Data › Export fields (DAT-05 PR B). */
export const exportFieldSetsKey = (module: CrmModuleKey) => ['admin-export-field-sets', module] as const;

export function useExportFieldSets(module: CrmModuleKey) {
    return useQuery({ queryKey: exportFieldSetsKey(module), queryFn: () => exportFieldSetsService.list(module), staleTime: 30_000 });
}

/** Every column the module can export (its form fields and record columns). */
export function useExportColumns(module: CrmModuleKey) {
    return useQuery({ queryKey: ['admin-export-columns', module], queryFn: () => exportFieldSetsService.columns(module), staleTime: 60_000 });
}

export function useExportFieldSetMutations(module: CrmModuleKey) {
    const queryClient = useQueryClient();
    const refresh = () =>
        Promise.all([
            queryClient.invalidateQueries({ queryKey: exportFieldSetsKey(module) }),
            // The list screens' Export dialog reads them too.
            queryClient.invalidateQueries({ queryKey: ['export-field-sets'] }),
        ]);
    return {
        create: useMutation({ mutationFn: (input: ExportFieldSetInput) => exportFieldSetsService.create(module, input), onSuccess: refresh }),
        update: useMutation({
            mutationFn: ({ id, ...changes }: Partial<ExportFieldSetInput> & { id: string; updatedAt: string }) => exportFieldSetsService.update(id, changes),
            onSuccess: refresh,
        }),
        remove: useMutation({ mutationFn: (id: string) => exportFieldSetsService.remove(id), onSuccess: refresh }),
    };
}
