import type { MergeCatalog } from '../lib/merge-fields/mergeFields';
import type { ApiResponse } from '../types/api.types';
import type { CustomerEmailModule, EmailDraft, EmailTemplate, EmailTemplateInput, RecordEmail, SendEmailInput, TemplateModule } from '../types/customerEmail.types';
import { apiClient } from './apiClient';

/** Mirrors backend-crm/src/modules/customer-emails/customerEmail.routes.ts (COM-01). */
const TEMPLATES = '/api/email-templates';
const recordPath = (module: CustomerEmailModule, recordId: string) => `/api/record-emails/${module}/${encodeURIComponent(recordId)}`;

export const customerEmailService = {
    async templates(module?: TemplateModule): Promise<EmailTemplate[]> {
        return (await apiClient.get<ApiResponse<EmailTemplate[]>>(module ? `${TEMPLATES}?module=${module}` : TEMPLATES)).data;
    },
    async mergeFields(module: TemplateModule): Promise<MergeCatalog> {
        return (await apiClient.get<ApiResponse<MergeCatalog>>(`${TEMPLATES}/merge-fields/${module}`)).data;
    },
    async createTemplate(input: EmailTemplateInput): Promise<EmailTemplate> {
        return (await apiClient.post<ApiResponse<EmailTemplate>>(TEMPLATES, input)).data;
    },
    async updateTemplate(id: string, input: EmailTemplateInput): Promise<EmailTemplate> {
        return (await apiClient.put<ApiResponse<EmailTemplate>>(`${TEMPLATES}/${encodeURIComponent(id)}`, input)).data;
    },
    async deleteTemplate(id: string): Promise<void> {
        await apiClient.delete(`${TEMPLATES}/${encodeURIComponent(id)}`);
    },
    async recordEmails(module: CustomerEmailModule, recordId: string): Promise<RecordEmail[]> {
        return (await apiClient.get<ApiResponse<RecordEmail[]>>(recordPath(module, recordId))).data;
    },
    async draft(module: CustomerEmailModule, recordId: string, templateId: string | null): Promise<EmailDraft> {
        return (await apiClient.post<ApiResponse<EmailDraft>>(`${recordPath(module, recordId)}/draft`, templateId ? { templateId } : {})).data;
    },
    async send(module: CustomerEmailModule, recordId: string, input: SendEmailInput): Promise<{ email: RecordEmail; message: string }> {
        const res = await apiClient.post<ApiResponse<RecordEmail>>(`${recordPath(module, recordId)}/send`, input);
        return { email: res.data, message: res.message ?? 'Email sent' };
    },
};
