import type { ApiResponse } from '../types/api.types';
import type {
    PublicWebForm,
    WebForm,
    WebFormEditorMeta,
    WebFormInput,
    WebFormSubmission,
    WebFormSubmissionPage,
    WebFormSubmissionQuery,
    WebFormSubmitPayload,
} from '../types/webForm.types';
import { apiClient } from './apiClient';

const ADMIN = '/api/admin/web-forms';
const PUBLIC = '/api/public/web-forms';
const enc = encodeURIComponent;

/** Admin › Web Forms (SAL-05): backend modules/web-forms/webForm.routes.ts. */
export const webFormService = {
    async meta(): Promise<WebFormEditorMeta> {
        return (await apiClient.get<ApiResponse<WebFormEditorMeta>>(`${ADMIN}/meta`)).data;
    },
    async list(): Promise<WebForm[]> {
        return (await apiClient.get<ApiResponse<WebForm[]>>(ADMIN)).data;
    },
    async create(input: WebFormInput): Promise<WebForm> {
        return (await apiClient.post<ApiResponse<WebForm>>(ADMIN, input)).data;
    },
    async update(id: string, input: WebFormInput): Promise<WebForm> {
        return (await apiClient.put<ApiResponse<WebForm>>(`${ADMIN}/${enc(id)}`, input)).data;
    },
    async remove(id: string): Promise<void> {
        await apiClient.delete(`${ADMIN}/${enc(id)}`);
    },
    async submissions(query: WebFormSubmissionQuery): Promise<WebFormSubmissionPage> {
        return (await apiClient.get<ApiResponse<WebFormSubmissionPage>>(`${ADMIN}/submissions`, { params: { ...query } })).data;
    },
    async retry(id: string): Promise<WebFormSubmission> {
        return (await apiClient.post<ApiResponse<WebFormSubmission>>(`${ADMIN}/submissions/${enc(id)}/retry`)).data;
    },
};

/** The public web form page (no sign-in): backend modules/web-forms/webForm.public.routes.ts. */
export const publicWebFormService = {
    async view(slug: string): Promise<PublicWebForm> {
        return (await apiClient.get<ApiResponse<PublicWebForm>>(`${PUBLIC}/${enc(slug)}`)).data;
    },
    async submit(slug: string, payload: WebFormSubmitPayload): Promise<{ message: string }> {
        return (await apiClient.post<ApiResponse<{ message: string }>>(`${PUBLIC}/${enc(slug)}/submit`, payload)).data;
    },
};
