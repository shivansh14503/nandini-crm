import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { ImportEntity } from '@/services/import.service';
import { importMappingsService, type ImportMappingInput, type ImportMappingList } from '@/services/importMappings.service';

/** Saved column mappings of one module's import (DAT-04 PR E). */
export const importMappingsKey = (entity: ImportEntity) => ['import-mappings', entity] as const;

/** Read when the wizard opens; `enabled: false` for modules the user can't import. */
export function useImportMappings(entity: ImportEntity, enabled = true) {
    return useQuery<ImportMappingList>({
        queryKey: importMappingsKey(entity),
        queryFn: () => importMappingsService.list(entity),
        enabled,
        staleTime: 30_000,
        retry: 1,
    });
}

export function useImportMappingMutations(entity: ImportEntity) {
    const queryClient = useQueryClient();
    const refresh = () => queryClient.invalidateQueries({ queryKey: importMappingsKey(entity) });
    return {
        create: useMutation({ mutationFn: (input: ImportMappingInput) => importMappingsService.create(entity, input), onSuccess: refresh }),
        update: useMutation({
            mutationFn: ({ id, ...changes }: Partial<ImportMappingInput> & { id: string; updatedAt: string }) => importMappingsService.update(id, changes),
            onSuccess: refresh,
        }),
        remove: useMutation({ mutationFn: (id: string) => importMappingsService.remove(id), onSuccess: refresh }),
    };
}
