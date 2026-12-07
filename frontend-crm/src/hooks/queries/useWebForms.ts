import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { webFormService } from '@/services/webForm.service';
import type { WebForm, WebFormInput, WebFormSubmissionQuery } from '@/types/webForm.types';

/** Admin › Web Forms (SAL-05). */
export const WEB_FORMS_KEY = ['web-forms'] as const;

export function useWebFormMeta() {
    return useQuery({ queryKey: [...WEB_FORMS_KEY, 'meta'], queryFn: () => webFormService.meta(), staleTime: 60_000 });
}

export function useWebForms() {
    return useQuery({ queryKey: [...WEB_FORMS_KEY, 'list'], queryFn: () => webFormService.list(), staleTime: 15_000 });
}

export function useWebFormSubmissions(query: WebFormSubmissionQuery, enabled = true) {
    return useQuery({
        queryKey: [...WEB_FORMS_KEY, 'submissions', query],
        queryFn: () => webFormService.submissions(query),
        placeholderData: keepPreviousData,
        enabled,
        refetchInterval: 60_000,
    });
}

export function useWebFormMutations() {
    const queryClient = useQueryClient();
    const refresh = () => void queryClient.invalidateQueries({ queryKey: WEB_FORMS_KEY });
    return {
        create: useMutation({ mutationFn: (input: WebFormInput) => webFormService.create(input), onSuccess: refresh }),
        update: useMutation({ mutationFn: ({ form, input }: { form: WebForm; input: WebFormInput }) => webFormService.update(form.id, input), onSuccess: refresh }),
        remove: useMutation({ mutationFn: (id: string) => webFormService.remove(id), onSuccess: refresh }),
        retry: useMutation({ mutationFn: (id: string) => webFormService.retry(id), onSuccess: refresh }),
    };
}
