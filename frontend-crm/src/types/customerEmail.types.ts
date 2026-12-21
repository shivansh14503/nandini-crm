/**
 * Customer emails (admin plan COM-01, Jira CRM-339): templates and emails sent from a record. Mirrors
 * backend-crm/src/modules/customer-emails (customerEmail.constants.ts, the DTOs of its services).
 */

export const CUSTOMER_EMAIL_MODULES = ['leads', 'opportunities', 'quotations', 'contacts', 'tickets', 'referrals'] as const;
export type CustomerEmailModule = (typeof CUSTOMER_EMAIL_MODULES)[number];

export const TEMPLATE_MODULES = ['general', ...CUSTOMER_EMAIL_MODULES] as const;
export type TemplateModule = (typeof TEMPLATE_MODULES)[number];

export const TEMPLATE_MODULE_LABELS: Readonly<Record<TemplateModule, string>> = {
    general: 'Any record',
    leads: 'Leads',
    opportunities: 'Opportunities',
    quotations: 'Quotations',
    contacts: 'Contacts',
    tickets: 'Tickets',
    referrals: 'Referrals',
};

export const TEMPLATE_NAME_MAX = 120;
export const TEMPLATE_FOLDER_MAX = 80;
export const EMAIL_SUBJECT_MAX = 200;
export const MAX_RECIPIENTS = 20;
export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;

export interface EmailTemplate {
    id: string;
    name: string;
    module: TemplateModule;
    folder: string | null;
    subject: string;
    body: string;
    shared: boolean;
    owner: string;
    ownerName: string;
    canEdit: boolean;
    createdAt: string;
    updatedAt: string;
}

export interface EmailTemplateInput {
    name: string;
    module: TemplateModule;
    folder: string | null;
    subject: string;
    body: string;
    shared: boolean;
}

export type RecordEmailStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface RecordEmail {
    id: string;
    sentBy: string;
    sentByName: string;
    fromEmail: string;
    fromName: string | null;
    to: string[];
    cc: string[];
    subject: string;
    body: string;
    attachments: { fileName: string; size: number }[];
    templateId: string | null;
    createdAt: string;
    status: RecordEmailStatus | null;
    retrying: boolean;
}

export interface SuggestedAddress {
    email: string;
    name: string;
    primary: boolean;
}

export interface EmailDraft {
    to: string[];
    suggestions: SuggestedAddress[];
    subject: string;
    body: string;
    signature: string;
    empty: string[];
    pdf: { fileName: string } | null;
    /** `ownGmail`: the email goes out from the sender's own Gmail (My Profile › Gmail sending, CRM-615); null = the company address. */
    mail: { ready: boolean; ownGmail: string | null };
}

export interface EmailFileUpload {
    fileName: string;
    contentType: string;
    /** base64 */
    data: string;
}

export interface SendEmailInput {
    to: string[];
    cc: string[];
    subject: string;
    body: string;
    templateId: string | null;
    attachPdf: boolean;
    files: EmailFileUpload[];
}

/** Admin › Email › Outbound Email › Customer emails (setting `email.customerEmails`). */
export const CUSTOMER_EMAIL_SETTING_KEY = 'email.customerEmails';
export interface CustomerEmailSettings {
    sendAsUser: boolean;
}
