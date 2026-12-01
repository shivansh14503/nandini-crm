import { useMutation, useQuery } from '@tanstack/react-query';
import { mergeFieldsService, type MergeFieldsModule } from '@/services/mergeFields.service';

export const mergeFieldKeys = {
    all: ['merge-fields'] as const,
    catalog: (module: MergeFieldsModule) => ['merge-fields', module] as const,
};

/**
 * The merge field catalog of a module for an "Insert field" picker (admin plan F-04), grouped as the server builds it
 * from the Form Builder: record, related records, Assigned User, Sender, Company, System.
 *
 *   const { data: catalog } = useMergeFieldCatalog('leads');
 *   const preview = useMergeFieldPreview('leads'); preview.mutate({ text, recordId });
 */
export function useMergeFieldCatalog(module: MergeFieldsModule, enabled = true) {
    return useQuery({ queryKey: mergeFieldKeys.catalog(module), queryFn: () => mergeFieldsService.catalog(module), staleTime: 60_000, enabled });
}

export function useMergeFieldPreview(module: MergeFieldsModule) {
    return useMutation({ mutationFn: ({ text, recordId }: { text: string; recordId?: string }) => mergeFieldsService.preview(module, text, recordId) });
}
