import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { pdfTemplateService } from '@/services/pdfTemplate.service';
import type { SavedItemContent } from '@/lib/pdf-document';
import type { PdfDocument } from '@/lib/pdf-document';
import type { PdfModule, PdfSampleKey, PdfTemplate, PdfTemplateCreateInput, PdfTemplatePublishInput, PdfTemplateUpdateInput } from '@/types/pdfTemplate.types';
import { queryKeys } from './queryKeys';

const keys = queryKeys.pdfTemplates;
const TEMPLATE_STALE_MS = 60 * 1000;
const FIELDS_STALE_MS = 5 * 60 * 1000;

/** Active templates of a module (inactive ones too when `includeInactive`; honoured for admins only). */
export function usePdfTemplates(params: { module?: PdfModule; includeInactive?: boolean } = {}, options: { enabled?: boolean } = {}) {
    return useQuery({
        queryKey: keys.list({ module: params.module, includeInactive: params.includeInactive ? 'true' : undefined }),
        queryFn: () => pdfTemplateService.list(params),
        staleTime: TEMPLATE_STALE_MS,
        enabled: options.enabled ?? true,
    });
}

export function usePdfTemplate(id: string | undefined) {
    return useQuery({
        queryKey: keys.detail(id ?? ''),
        queryFn: () => pdfTemplateService.get(id as string),
        enabled: Boolean(id),
        staleTime: TEMPLATE_STALE_MS,
    });
}

/**
 * The saved template as a PDF filled with sample data (the list's preview drawer): the published version, or its
 * unpublished draft when `draft` is set and there is one.
 */
export function usePdfTemplatePreview(template: PdfTemplate | undefined, draft = false) {
    const document = template ? ((draft ? template.draft : null) ?? template.document) : undefined;
    return useQuery({
        queryKey: keys.preview(template?.id ?? '', `${template?.updatedAt ?? ''}:${draft && template?.draft ? 'draft' : 'published'}`),
        queryFn: ({ signal }) => pdfTemplateService.previewPdf((template as PdfTemplate).module, document as NonNullable<typeof document>, undefined, 'standard', signal),
        enabled: Boolean(template),
        staleTime: TEMPLATE_STALE_MS,
    });
}

/** Published versions of a template, newest first (CRM-367). */
export function usePdfTemplateVersions(id: string | undefined) {
    return useQuery({ queryKey: keys.versions(id ?? ''), queryFn: () => pdfTemplateService.versions(id as string), enabled: Boolean(id), staleTime: TEMPLATE_STALE_MS });
}

/** One version with its document; a published version never changes, so it is kept as long as it is in use. */
export function usePdfTemplateVersion(id: string | undefined, versionNo: number | undefined) {
    return useQuery({
        queryKey: keys.version(id ?? '', versionNo ?? 0),
        queryFn: () => pdfTemplateService.version(id as string, versionNo as number),
        enabled: Boolean(id && versionNo),
        staleTime: Infinity,
    });
}

/** Sample-data PDF of a document under a stable key (a version number, or the draft with its save time). */
export function usePdfDocumentPreview(module: PdfModule, id: string, which: string, document: PdfDocument | undefined) {
    return useQuery({
        queryKey: keys.versionPreview(id, which),
        queryFn: ({ signal }) => pdfTemplateService.previewPdf(module, document as PdfDocument, undefined, 'standard', signal),
        enabled: Boolean(document),
        staleTime: Infinity,
        gcTime: 5 * 60 * 1000,
    });
}

export function useRestorePdfTemplateVersion() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: ({ id, versionNo, version, publish }: { id: string; versionNo: number; version: number; publish: boolean }) => pdfTemplateService.restoreVersion(id, versionNo, { version, publish }),
        onSuccess: (template) => invalidate(template),
    });
}

export function usePdfFields(module: PdfModule) {
    return useQuery({
        queryKey: keys.fields(module),
        queryFn: () => pdfTemplateService.fields(module),
        staleTime: FIELDS_STALE_MS,
    });
}

/** The starter gallery's designs of a module (CRM-432); they only change with a release. */
export function usePdfStarters(module: PdfModule, enabled = true) {
    return useQuery({
        queryKey: keys.starters(module),
        queryFn: () => pdfTemplateService.starters(module),
        staleTime: FIELDS_STALE_MS,
        enabled,
    });
}

/** Context the builder canvas renders with: a real quotation when `recordId` is set, else sample data. */
export function usePdfContext(module: PdfModule, recordId: string | undefined, sample: PdfSampleKey) {
    return useQuery({
        queryKey: keys.context(module, recordId ?? `sample:${sample}`),
        queryFn: () => pdfTemplateService.context(module, recordId, sample),
        staleTime: TEMPLATE_STALE_MS,
        placeholderData: (previous) => previous,
    });
}

export function usePdfSavedItems(module: PdfModule) {
    return useQuery({ queryKey: keys.saved(module), queryFn: () => pdfTemplateService.savedItems(module), staleTime: TEMPLATE_STALE_MS });
}

export function useSavePdfItem(module: PdfModule) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ name, content, synced }: { name: string; content: SavedItemContent; synced: boolean }) => pdfTemplateService.saveItem(module, name, content, synced),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.saved(module) }),
    });
}

/** "Update everywhere" for a synced library item (CRM-431). */
export function useSyncPdfSavedItem(module: PdfModule) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: ({ id, ...input }: { id: string; revision: number; content: SavedItemContent; templateId?: string }) => pdfTemplateService.syncItem(id, input),
        onSuccess: () => Promise.all([queryClient.invalidateQueries({ queryKey: keys.saved(module) }), queryClient.invalidateQueries({ queryKey: keys.all })]),
    });
}

export function useRemovePdfSavedItem(module: PdfModule) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (id: string) => pdfTemplateService.removeSavedItem(id),
        onSuccess: () => queryClient.invalidateQueries({ queryKey: keys.saved(module) }),
    });
}

function useInvalidatePdfTemplates() {
    const queryClient = useQueryClient();
    return (template?: PdfTemplate) => {
        if (template) queryClient.setQueryData(keys.detail(template.id), template);
        return queryClient.invalidateQueries({ queryKey: keys.all });
    };
}

export function useCreatePdfTemplate() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: (input: PdfTemplateCreateInput) => pdfTemplateService.create(input),
        onSuccess: (template) => invalidate(template),
    });
}

export function useUpdatePdfTemplate() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: ({ id, input }: { id: string; input: PdfTemplateUpdateInput }) => pdfTemplateService.update(id, input),
        onSuccess: (template) => invalidate(template),
    });
}

export function usePublishPdfTemplate() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: ({ id, input }: { id: string; input: PdfTemplatePublishInput }) => pdfTemplateService.publish(id, input),
        onSuccess: (template) => invalidate(template),
    });
}

export function useDiscardPdfTemplateDraft() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: ({ id, version }: { id: string; version: number }) => pdfTemplateService.discardDraft(id, version),
        onSuccess: (template) => invalidate(template),
    });
}

export function useDuplicatePdfTemplate() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: ({ id, name }: { id: string; name?: string }) => pdfTemplateService.duplicate(id, name),
        onSuccess: (template) => invalidate(template),
    });
}

/** Imports an exported template file as a new, inactive template (CRM-429). */
export function useImportPdfTemplate() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: (file: unknown) => pdfTemplateService.importFile(file),
        onSuccess: (result) => invalidate(result.template),
    });
}

/** Each module's Print / PDF button text and tooltip (CRM-451); Admin › PDF Templates › Print buttons edits them. */
export function usePrintButtons() {
    return useQuery({ queryKey: keys.printButtons(), queryFn: () => pdfTemplateService.printButtons(), staleTime: FIELDS_STALE_MS });
}

export function useSetPdfTemplateActive() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: ({ id, isActive }: { id: string; isActive: boolean }) => pdfTemplateService.setActive(id, isActive),
        onSuccess: () => invalidate(),
    });
}

export function useDeletePdfTemplate() {
    const invalidate = useInvalidatePdfTemplates();
    return useMutation({
        mutationFn: (id: string) => pdfTemplateService.remove(id),
        onSuccess: () => invalidate(),
    });
}
