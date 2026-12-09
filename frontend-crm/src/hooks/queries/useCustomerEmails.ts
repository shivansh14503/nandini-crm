import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { customerEmailService } from '@/services/customerEmail.service';
import type { CustomerEmailModule, EmailTemplateInput, SendEmailInput, TemplateModule } from '@/types/customerEmail.types';

/** Customer emails (COM-01): templates, the emails sent from a record, and sending. */
export const customerEmailKeys = {
    templates: ['email-templates'] as const,
    templatesFor: (module: TemplateModule | 'all') => ['email-templates', module] as const,
    mergeFields: (module: TemplateModule) => ['email-templates', 'merge-fields', module] as const,
    recordEmails: (module: CustomerEmailModule, recordId: string) => ['record-emails', module, recordId] as const,
};

/** The caller's own and the shared templates (for one module: that module's and the general ones). */
export function useEmailTemplates(module?: TemplateModule, enabled = true) {
    return useQuery({ queryKey: customerEmailKeys.templatesFor(module ?? 'all'), queryFn: () => customerEmailService.templates(module), staleTime: 30_000, enabled });
}

export function useEmailTemplateMergeFields(module: TemplateModule, enabled = true) {
    return useQuery({ queryKey: customerEmailKeys.mergeFields(module), queryFn: () => customerEmailService.mergeFields(module), staleTime: 5 * 60_000, enabled });
}

function useTemplateMutation<TArgs, TResult>(fn: (args: TArgs) => Promise<TResult>) {
    const queryClient = useQueryClient();
    return useMutation({ mutationFn: fn, onSuccess: () => void queryClient.invalidateQueries({ queryKey: customerEmailKeys.templates }) });
}

export const useCreateEmailTemplate = () => useTemplateMutation((input: EmailTemplateInput) => customerEmailService.createTemplate(input));
export const useUpdateEmailTemplate = () => useTemplateMutation(({ id, input }: { id: string; input: EmailTemplateInput }) => customerEmailService.updateTemplate(id, input));
export const useDeleteEmailTemplate = () => useTemplateMutation((id: string) => customerEmailService.deleteTemplate(id));

/** The emails sent from a record, newest first. */
export function useSentRecordEmails(module: CustomerEmailModule, recordId: string, enabled = true) {
    return useQuery({ queryKey: customerEmailKeys.recordEmails(module, recordId), queryFn: () => customerEmailService.recordEmails(module, recordId), enabled: enabled && Boolean(recordId) });
}

export function useEmailDraft() {
    return useMutation({
        mutationFn: ({ module, recordId, templateId }: { module: CustomerEmailModule; recordId: string; templateId: string | null }) => customerEmailService.draft(module, recordId, templateId),
    });
}

export function useSendRecordEmail(module: CustomerEmailModule, recordId: string) {
    const queryClient = useQueryClient();
    return useMutation({
        mutationFn: (input: SendEmailInput) => customerEmailService.send(module, recordId, input),
        onSettled: () => void queryClient.invalidateQueries({ queryKey: customerEmailKeys.recordEmails(module, recordId) }),
    });
}
