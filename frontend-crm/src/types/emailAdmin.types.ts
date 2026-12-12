/** Admin › Email (backend modules/email/email.admin.service.ts; docs/api-plan.md › Admin email). */

export type OutboundProvider = 'gmail' | 'smtp';

export interface OutboundEmailDto {
    provider: OutboundProvider;
    enabled: boolean;
    senderEmail: string | null;
    senderName: string | null;
    replyTo: string | null;
    dailyLimit: number;
    maxDailyLimit: number;
    updatedBy: string | null;
    updatedAt: string | null;
    status: {
        ready: boolean;
        reason: string | null;
        lastTestAt: string | null;
        lastTestOk: boolean | null;
        lastTestMessage: string | null;
        sentToday: number;
        queued: number;
        failed: number;
    };
    gmail: { keyConfigured: boolean; serviceAccountEmail: string | null; clientId: string | null; scope: string };
    smtp: {
        /** Where SMTP sends from now: the server entered on the page, the server's SMTP_* settings, or nowhere. */
        source: 'page' | 'server' | null;
        host: string | null;
        port: number;
        secure: boolean;
        username: string | null;
        /** A password is saved (it is never sent to the browser). */
        passwordSaved: boolean;
        canStorePassword: boolean;
        server: { configured: boolean; host: string | null; port: number; secure: boolean; username: string | null };
        from: string;
        presets: Record<SmtpPresetKey, SmtpPreset>;
    };
}

export type SmtpPresetKey = 'gmail' | 'outlook';

export interface SmtpPreset {
    label: string;
    host: string;
    port: number;
    secure: boolean;
}

export interface SaveOutboundEmailPayload {
    provider?: OutboundProvider;
    enabled?: boolean;
    senderEmail?: string | null;
    senderName?: string | null;
    replyTo?: string | null;
    dailyLimit?: number;
    /** Empty / null = use the server's SMTP settings (clears the saved username and password). */
    smtpHost?: string | null;
    smtpPort?: number;
    smtpSecure?: boolean;
    smtpUser?: string | null;
    /** A new password; left out = keep the saved one; null = remove it. */
    smtpPassword?: string | null;
}

export interface OutboundCheckResult {
    ok: boolean;
    message: string;
    outbound: OutboundEmailDto;
}

export type EmailTemplateKey = 'user_invite' | 'password_reset' | 'password_reset_self' | 'account_locked' | 'morning_summary' | 'security_alert' | 'system_health' | 'web_form_thank_you' | 'dev_project_update' | 'dev_project_reminder' | 'notification' | 'scheduled_report' | 'ticket_acknowledgement';

export interface EmailTemplateContent {
    subject: string;
    heading: string;
    body: string;
    buttonLabel: string | null;
    afterButton: string | null;
    footer: string | null;
}

export interface EmailTemplateDto {
    key: EmailTemplateKey;
    name: string;
    description: string;
    status: 'active' | 'reserved';
    hasLink: boolean;
    mergeFields: { key: string; label: string; sample: string }[];
    content: EmailTemplateContent;
    defaults: EmailTemplateContent;
    customised: boolean;
    updatedBy: string | null;
    updatedAt: string | null;
}

export interface RenderedEmailPreview {
    subject: string;
    html: string;
    text: string;
}

export type EmailLogStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface EmailLogDto {
    id: string;
    kind: string;
    kindLabel: string;
    templateKey: string | null;
    toEmail: string;
    toUsername: string | null;
    fromEmail: string | null;
    subject: string;
    status: EmailLogStatus;
    provider: string | null;
    error: string | null;
    attempts: number;
    maxAttempts: number;
    createdAt: string;
    sentAt: string | null;
    lastAttemptAt: string | null;
    nextAttemptAt: string | null;
    retry: 'send' | 'resend_link' | null;
}

export interface EmailQueueQuery {
    status?: EmailLogStatus;
    kind?: string;
    q?: string;
    page: number;
    limit: number;
}

export interface EmailQueueResult {
    data: EmailLogDto[];
    total: number;
    page: number;
    limit: number;
    summary: {
        counts: Record<EmailLogStatus, number>;
        sentToday: number;
        dailyLimit: number;
        kinds: { value: string; label: string }[];
    };
}

export interface EmailRetryResult {
    ok: boolean;
    message: string;
    email: EmailLogDto | null;
}
