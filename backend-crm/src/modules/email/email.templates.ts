import { fillMergeTags, unknownMergePaths } from '../merge-fields/core/mergeFields.js';
import { escapeHtml, type RenderedEmail } from '../notifications/emailPage.js';

/**
 * System email templates (Admin › Email › Templates; docs/system-design.md › Email). Each template has built-in
 * wording (below) that an admin may replace (EmailTemplate row); "Reset to default" deletes the row.
 *
 * A template is plain text in a few parts (subject, heading, body, button label, text below the button, footer), never
 * admin HTML: the parts are merged ({{firstName}}), escaped and laid out in the CRM's email layout (table layout,
 * inline styles, 600 px, light background, brand button). Templates with a link always show the button, the link as
 * text under it for mail apps that block buttons, and a fixed "never forward" line. Pure, unit tested.
 */

export const EMAIL_TEMPLATE_KEYS = [
    'user_invite',
    'password_reset',
    'password_reset_self',
    'account_locked',
    'morning_summary',
    'security_alert',
    'new_sign_in',
    'system_health',
    'web_form_thank_you',
    'dev_project_update',
    'dev_project_reminder',
    'notification',
    'scheduled_report',
    'ticket_acknowledgement',
] as const;
export type EmailTemplateKey = (typeof EMAIL_TEMPLATE_KEYS)[number];

export const isEmailTemplateKey = (value: unknown): value is EmailTemplateKey =>
    typeof value === 'string' && (EMAIL_TEMPLATE_KEYS as readonly string[]).includes(value);

export interface MergeField {
    key: string;
    label: string;
    /** Shown in the preview. */
    sample: string;
}

export interface TemplateContent {
    subject: string;
    heading: string;
    body: string;
    buttonLabel: string | null;
    afterButton: string | null;
    footer: string | null;
}

export interface EmailTemplateDef {
    key: EmailTemplateKey;
    name: string;
    description: string;
    /** `reserved`: editable now, sent by a later feature. */
    status: 'active' | 'reserved';
    /** Has a `{{link}}` button (set-password / reset links). */
    hasLink: boolean;
    mergeFields: readonly MergeField[];
    defaults: Readonly<TemplateContent>;
}

export const APP_NAME = 'Nandini CRM';

const COMMON: readonly MergeField[] = [
    { key: 'appName', label: 'App name', sample: APP_NAME },
    { key: 'firstName', label: 'First name', sample: 'Asha' },
    { key: 'fullName', label: 'Full name', sample: 'Asha Kulkarni' },
    { key: 'username', label: 'Username', sample: 'asha.k' },
];
const LINK: readonly MergeField[] = [
    { key: 'link', label: 'Link', sample: 'https://crm.nandiniinfosys.com/set-password?token=sample' },
    { key: 'expiresAt', label: 'Link expires at', sample: 'Mon, 30 Nov 2026, 1:05 pm IST' },
    { key: 'linkValidHours', label: 'Link valid for (hours)', sample: '72' },
];
const SENT_BY: MergeField = { key: 'sentBy', label: 'Sent by (admin)', sample: 'Rahul Mehta' };

/** A development project's facts in its emails (development-projects/devProject.notify.ts). */
const DEV_PROJECT_FIELDS: readonly MergeField[] = [
    { key: 'title', label: 'What happened', sample: 'Version 2 is ready to test' },
    { key: 'details', label: 'Details', sample: 'Savita Joshi sent Version 2: GST invoice print with the bank details fixed, and the party-wise outstanding report.' },
    { key: 'projectNumber', label: 'Project ID', sample: 'DP-0001' },
    { key: 'organizationName', label: 'Organization', sample: 'SHARMA TRADERS' },
    { key: 'developerName', label: 'Developer', sample: 'Savita Joshi' },
    { key: 'expectedCloseDate', label: 'Expected close date', sample: '15 Jan 2027' },
    { key: 'projectUrl', label: 'Project link', sample: 'https://crm.nandiniinfosys.com/development-projects/0b6c…' },
];

const NEVER_FORWARD = 'Never forward this email: anyone with the link can use it for this account.';

export const EMAIL_TEMPLATES: Readonly<Record<EmailTemplateKey, EmailTemplateDef>> = {
    user_invite: {
        key: 'user_invite',
        name: 'New user invite / first login',
        description: 'Sent when an admin adds a user or clicks Resend invite. The button opens the page where they set their first password.',
        status: 'active',
        hasLink: true,
        mergeFields: [...COMMON, ...LINK, SENT_BY],
        defaults: {
            subject: 'You’re invited to {{appName}}',
            heading: 'Welcome to {{appName}}, {{firstName}}',
            body: '{{sentBy}} added you to {{appName}}. Set your password to sign in for the first time.\n\nYour username: {{username}}',
            buttonLabel: 'Set your password',
            afterButton: 'The link works once and expires on {{expiresAt}} ({{linkValidHours}} hours after it was sent). After that, ask your administrator to send a new one.',
            footer: 'If you weren’t expecting this invite, you can ignore this email: nothing happens until the link is used.',
        },
    },
    password_reset: {
        key: 'password_reset',
        name: 'Password reset (sent by an admin)',
        description: 'Sent when an admin clicks Send password reset link on Admin › Users.',
        status: 'active',
        hasLink: true,
        mergeFields: [...COMMON, ...LINK, SENT_BY],
        defaults: {
            subject: 'Reset your {{appName}} password',
            heading: 'Hi {{firstName}}, reset your password',
            body: '{{sentBy}} sent you a link to choose a new password for your {{appName}} account.\n\nYour username: {{username}}',
            buttonLabel: 'Choose a new password',
            afterButton: 'The link works once and expires on {{expiresAt}} ({{linkValidHours}} hours after it was sent). After that, ask your administrator to send a new one.',
            footer: 'If you didn’t expect this, you can ignore this email: your current password keeps working until you choose a new one.',
        },
    },
    password_reset_self: {
        key: 'password_reset_self',
        name: 'Password reset (Forgot password)',
        description: 'Sent when a user asks for a reset link on the sign-in page (Forgot password).',
        status: 'active',
        hasLink: true,
        mergeFields: [...COMMON, ...LINK],
        defaults: {
            subject: 'Reset your {{appName}} password',
            heading: 'Hi {{firstName}}, reset your password',
            body: 'We received a request to reset the password for your {{appName}} account. Use the link below to choose a new one.\n\nYour username: {{username}}',
            buttonLabel: 'Choose a new password',
            afterButton: 'The link works once and expires on {{expiresAt}} ({{linkValidHours}} hours after it was sent). After that, you can ask for a new one from the sign-in page.',
            footer: 'If you didn’t ask for this, you can ignore this email: your current password keeps working, and nothing changes unless the link is used.',
        },
    },
    account_locked: {
        key: 'account_locked',
        name: 'Account locked',
        description: 'Reserved: will be sent when an account is locked after too many unsuccessful sign-in attempts.',
        status: 'reserved',
        hasLink: false,
        mergeFields: [
            ...COMMON,
            { key: 'lockedAt', label: 'Locked at', sample: 'Sat, 28 Nov 2026, 11:46 am IST' },
            { key: 'unlockAt', label: 'Unlocks at', sample: 'Sat, 28 Nov 2026, 12:16 pm IST' },
        ],
        defaults: {
            subject: 'Your {{appName}} account was locked',
            heading: 'Hi {{firstName}}, your account is locked',
            body: 'Your {{appName}} account ({{username}}) was locked on {{lockedAt}} after too many unsuccessful sign-in attempts.\n\nYou can sign in again after {{unlockAt}}, or use Forgot password on the sign-in page to choose a new password now.',
            buttonLabel: null,
            afterButton: null,
            footer: 'If this wasn’t you, tell your administrator straight away.',
        },
    },
    morning_summary: {
        key: 'morning_summary',
        name: 'Morning email',
        description: 'Reserved: the morning email keeps its built-in layout for now; this wording will be used when it moves onto templates.',
        status: 'reserved',
        hasLink: false,
        mergeFields: [...COMMON, { key: 'date', label: 'Date', sample: 'Sat, 28 Nov 2026' }],
        defaults: {
            subject: 'Your day ahead: {{date}}',
            heading: 'Good morning, {{firstName}}',
            body: 'Here is what is planned for you today.',
            buttonLabel: null,
            afterButton: null,
            footer: null,
        },
    },
    security_alert: {
        key: 'security_alert',
        name: 'Security alert',
        description:
            'Sent to every admin of the Monitoring area when a security alert rule fires (failed sign-ins, many deletes, a large export, many records opened, a sign-in from a new device, admin access granted), if Email admins is on in the alert rules.',
        status: 'active',
        // The link to the alert is plain text in the body: it is no credential (only Monitoring admins can open it).
        hasLink: false,
        mergeFields: [
            ...COMMON,
            { key: 'title', label: 'Alert', sample: '6 failed sign-ins from 203.0.113.5 in 10 minutes' },
            { key: 'ruleLabel', label: 'Rule', sample: 'Failed sign-ins' },
            { key: 'details', label: 'Details', sample: 'IP address: 203.0.113.5\nFailed sign-ins: 6 in 10 minutes\nAccounts tried: asha.k' },
            { key: 'time', label: 'Raised at', sample: 'Fri, 4 Dec 2026, 11:46 am IST' },
            { key: 'alertUrl', label: 'Alert link', sample: 'https://crm.nandiniinfosys.com/admin/audit-log?tab=alerts&alert=12' },
        ],
        defaults: {
            subject: 'Security alert: {{title}}',
            heading: 'Security alert: {{ruleLabel}}',
            body: 'Hi {{firstName}},\n\n{{title}}\n\n{{details}}\n\nRaised at {{time}}.\n\nOpen the alert to acknowledge or resolve it: {{alertUrl}}',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this email because you are an admin of the Monitoring area of {{appName}}. The alert rules are on Admin › Audit Log › Alerts.',
        },
    },
    new_sign_in: {
        key: 'new_sign_in',
        name: 'New sign-in',
        description: 'Sent to a user when somebody signs in to their account from a browser it wasn’t used with before.',
        status: 'active',
        // The link to My Profile is plain text in the body: it is no credential.
        hasLink: false,
        mergeFields: [
            ...COMMON,
            { key: 'device', label: 'Device', sample: 'Chrome on Windows' },
            { key: 'time', label: 'Signed in at', sample: 'Sat, 26 Dec 2026, 12:40 pm IST' },
            { key: 'ip', label: 'IP address', sample: '203.0.113.5' },
            { key: 'securityUrl', label: 'Security page link', sample: 'https://crm.nandiniinfosys.com/profile?tab=security' },
        ],
        defaults: {
            subject: 'New sign-in to your {{appName}} account',
            heading: 'New sign-in to your account',
            body: 'Hi {{firstName}},\n\nYour {{appName}} account ({{username}}) was signed in to from a browser we haven’t seen you use before.\n\nDevice: {{device}}\nTime: {{time}}\nIP address: {{ip}}\n\nIf this was you, there is nothing to do.\n\nIf it wasn’t, change your password and sign out your other sessions straight away: {{securityUrl}}',
            buttonLabel: null,
            afterButton: null,
            footer: 'If you can’t sign in, tell your administrator.',
        },
    },
    system_health: {
        key: 'system_health',
        name: 'Storage or backup warning',
        description:
            'Sent to every admin of the Monitoring area when the database is 70% or 85% full against its size limit (the SQL Server Express cap of 10 GB, 50 GB from SQL Server 2025, or a limit an admin set), or the last full backup is too old, if Email admins is on in the warning settings of Admin › System Health.',
        status: 'active',
        // The page link is plain text in the body: it is no credential (only Monitoring admins can open it).
        hasLink: false,
        mergeFields: [
            ...COMMON,
            { key: 'title', label: 'Warning', sample: 'Database is 72% full (36 GB of 50 GB)' },
            {
                key: 'meaning',
                label: 'What it means',
                sample: 'The database is filling up towards the SQL Server Express limit of 50 GB of data. When it is full, saving records, attachments and audit entries fails.',
            },
            {
                key: 'action',
                label: 'What to do',
                sample: 'Open System Health to see the biggest tables. Remove attachments and files that are no longer needed, plan an archive of old audit log entries, or move the database to a paid SQL Server edition (Standard has no such cap).',
            },
            { key: 'time', label: 'Checked at', sample: 'Fri, 4 Dec 2026, 11:46 am IST' },
            { key: 'pageUrl', label: 'Page link', sample: 'https://crm.nandiniinfosys.com/admin/system-health?tab=storage' },
        ],
        defaults: {
            subject: 'CRM warning: {{title}}',
            heading: '{{title}}',
            body: 'Hi {{firstName}},\n\n{{meaning}}\n\nWhat to do: {{action}}\n\nChecked at {{time}}.\n\nOpen System Health: {{pageUrl}}',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this email because you are an admin of the Monitoring area of {{appName}}. The warning settings are on Admin › System Health.',
        },
    },
    web_form_thank_you: {
        key: 'web_form_thank_you',
        name: 'Web form thank-you',
        description:
            'Sent to a visitor who sent a web form with an email address, when the form has "Email a thank-you" on (Admin › Web Forms). It goes to people outside the company.',
        status: 'active',
        hasLink: false,
        mergeFields: [
            { key: 'appName', label: 'App name', sample: APP_NAME },
            { key: 'firstName', label: 'First name', sample: 'Asha' },
            { key: 'fullName', label: 'Full name', sample: 'Asha Kulkarni' },
            { key: 'formTitle', label: 'Form heading', sample: 'Talk to our Tally experts' },
            { key: 'companyName', label: 'Company name', sample: 'Nandini Infosys' },
        ],
        defaults: {
            subject: 'Thank you for contacting {{companyName | us}}',
            heading: 'Thank you, {{firstName}}',
            body: 'Hi {{firstName}},\n\nThank you for writing to us through "{{formTitle}}". We have your details and someone from our team will get in touch with you shortly.',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this email because you sent a form on our website. If that wasn\'t you, you can ignore it.',
        },
    },
    dev_project_update: {
        key: 'dev_project_update',
        name: 'Development project update',
        description:
            'Sent to the people a development project concerns when something happens on it: it is created (creator and developer), the developer asks a question (creator), a question is answered, the requirement list or the developer changes, a version is sent (creator) or tested (developer), it is put on hold, resumed or cancelled (developer). Never carries the files: people sign in to download them.',
        status: 'active',
        hasLink: false,
        mergeFields: [...COMMON, ...DEV_PROJECT_FIELDS],
        defaults: {
            subject: '{{projectNumber}}: {{title}}',
            heading: '{{title}}',
            body: 'Hi {{firstName}},\n\n{{details}}\n\nProject: {{projectNumber}}\nOrganization: {{organizationName}}\nDeveloper: {{developerName}}\nExpected close: {{expectedCloseDate | not set}}\n\nOpen the project: {{projectUrl}}',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this email because you created or develop this project in {{appName}}. Sign in to download its files.',
        },
    },
    dev_project_reminder: {
        key: 'dev_project_reminder',
        name: 'Development project reminder',
        description:
            'Sent to the creator when a version has waited for its test (2 working days unless changed), and every working day to the creator and the developer once a running project is past its Expected Close Date. Admins switch each reminder off in Admin › Workflows › Development Projects (built-in rules).',
        status: 'active',
        hasLink: false,
        mergeFields: [...COMMON, ...DEV_PROJECT_FIELDS],
        defaults: {
            subject: 'Reminder: {{projectNumber}} {{title}}',
            heading: 'Reminder: {{title}}',
            body: 'Hi {{firstName}},\n\n{{details}}\n\nProject: {{projectNumber}}\nOrganization: {{organizationName}}\nDeveloper: {{developerName}}\nExpected close: {{expectedCloseDate | not set}}\n\nOpen the project: {{projectUrl}}',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this reminder because you created or develop this project in {{appName}}.',
        },
    },
    notification: {
        key: 'notification',
        name: 'Notification',
        description:
            'The email copy of a bell notification (activity reminders, assignments and invitations, contract renewals, bookings, calendar problems, records transferred…), sent for the types whose Email switch is on in Admin › Notifications, unless the person turned it off on My Profile › Notifications. Types with an email of their own (security alerts, storage warnings, development projects) keep theirs.',
        status: 'active',
        hasLink: false,
        mergeFields: [
            ...COMMON,
            { key: 'title', label: 'Notification', sample: 'Reminder: Demo call with SHARMA TRADERS' },
            { key: 'details', label: 'Details', sample: 'Today, 3:00 pm · Call · SHARMA TRADERS' },
            { key: 'type', label: 'Notification type', sample: 'Activity reminders' },
            { key: 'url', label: 'Link', sample: 'https://crm.nandiniinfosys.com/calendar?activity=0b6c…' },
        ],
        defaults: {
            subject: '{{title}}',
            heading: '{{title}}',
            body: 'Hi {{firstName}},\n\n{{details}}\n\nOpen it in {{appName}}: {{url}}',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this email because email is on for {{type}} in {{appName}}. You can turn it off on My Profile › Notifications if your admin allows it.',
        },
    },
    scheduled_report: {
        key: 'scheduled_report',
        name: 'Scheduled report',
        description:
            'A report or dashboard sent on a schedule (Reports › Scheduled, RPT-04), with the file attached. Each person gets it as they would see it in the CRM: only the records they can open.',
        status: 'active',
        hasLink: false,
        mergeFields: [
            ...COMMON,
            { key: 'reportName', label: 'Report or dashboard name', sample: 'Open leads by source' },
            { key: 'schedule', label: 'Schedule', sample: 'Every Monday at 09:00' },
            { key: 'details', label: 'What is attached', sample: 'Open leads by source (PDF, 128 records).' },
            { key: 'ownerName', label: 'Scheduled by', sample: 'Rahul Mehta' },
            { key: 'url', label: 'Link', sample: 'https://crm.nandiniinfosys.com/reports/0b6c…' },
        ],
        defaults: {
            subject: '{{reportName}}',
            heading: '{{reportName}}',
            body: 'Hi {{firstName}},\n\n{{details}}\n\nOpen it in {{appName}}: {{url}}',
            buttonLabel: null,
            afterButton: null,
            footer: '{{ownerName}} scheduled this email ({{schedule}}). Ask them, or an admin, to change who gets it.',
        },
    },
    ticket_acknowledgement: {
        key: 'ticket_acknowledgement',
        name: 'Ticket acknowledgement',
        description:
            'Sent to whoever emailed a helpdesk team\'s support address when the email opened a new ticket (SVC-02), if the team\'s "Send an acknowledgement" switch is on (Admin › Service setup › Helpdesk Teams). It goes to people outside the company, from or with replies to the support address. The subject always carries the ticket number in brackets so replies join the ticket: it is added in front when the subject below leaves it out.',
        status: 'active',
        hasLink: false,
        mergeFields: [
            { key: 'appName', label: 'App name', sample: APP_NAME },
            { key: 'firstName', label: 'First name', sample: 'Asha' },
            { key: 'fullName', label: 'Full name', sample: 'Asha Kulkarni' },
            { key: 'ticketNumber', label: 'Ticket number', sample: 'TKT-0042' },
            { key: 'subject', label: 'Subject of their email', sample: 'Tally not opening after the update' },
            { key: 'teamName', label: 'Helpdesk team', sample: 'Tally Support' },
            { key: 'companyName', label: 'Company name', sample: 'Nandini Infosys' },
        ],
        defaults: {
            subject: '[{{ticketNumber}}] {{subject}}',
            heading: 'We have your request',
            body: 'Hi {{firstName}},\n\nThank you for writing to {{companyName | us}}. Your request is ticket {{ticketNumber}} and our {{teamName}} team will get back to you soon.\n\nTo add anything, reply to this email and keep {{ticketNumber}} in the subject.',
            buttonLabel: null,
            afterButton: null,
            footer: 'You get this email because you wrote to our support address. If that wasn\'t you, you can ignore it.',
        },
    },
};

/** Merge tags used in a text that the template doesn't offer (the shared merge field grammar, F-04). */
export function unknownMergeTags(def: EmailTemplateDef, text: string | null | undefined): string[] {
    return unknownMergePaths(text, new Set(def.mergeFields.map((f) => f.key)));
}

/**
 * Replaces {{tags}} with their values through the shared merge renderer (F-04): a known tag with no value is
 * empty (or its `{{tag | fallback}}`), a tag `known` doesn't list stays as written. `known` defaults to the keys
 * of `vars`. The result is plain text, escaped later.
 */
export function mergeText(text: string, vars: Readonly<Record<string, string | null | undefined>>, known: ReadonlySet<string> = new Set(Object.keys(vars))): string {
    return fillMergeTags(text, (key) => (known.has(key) ? (vars[key] ?? '') : undefined));
}

/** Sample values of a template's merge fields (preview, test sends). */
export const sampleVars = (def: EmailTemplateDef): Record<string, string> => Object.fromEntries(def.mergeFields.map((f) => [f.key, f.sample]));

const FONT = "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";
// Email clients don't read CSS variables: the light layout's fixed colours (the brand blue is the light theme's).
const C = {
    page: '#EEF2F7',
    card: '#FFFFFF',
    band: '#F8FAFC',
    border: '#E2E8F0',
    heading: '#0F172A',
    body: '#475569',
    muted: '#64748B',
    brand: '#2563EB',
    onBrand: '#FFFFFF',
} as const;

const paragraphsOf = (text: string | null | undefined): string[] =>
    (text ?? '')
        .replace(/\r\n?/g, '\n')
        .split(/\n\s*\n/)
        .map((p) => p.trim())
        .filter(Boolean);

const htmlParagraph = (text: string, style = '') =>
    `<p style="margin:0 0 14px 0;font-family:${FONT};font-size:15px;line-height:23px;color:${C.body};overflow-wrap:anywhere;${style}">${escapeHtml(text).replace(/\n/g, '<br>')}</p>`;

const anchor = (href: string, label: string, style: string) => `<a href="${escapeHtml(href)}" style="${style}" target="_blank" rel="noopener">${escapeHtml(label)}</a>`;

/** Only http(s) links become buttons (a merge value can't turn into javascript:). */
const safeUrl = (url: string | null | undefined): string | null => (url && /^https?:\/\//i.test(url.trim()) ? url.trim() : null);

/**
 * Subject, HTML and plain text of a template with these values. `content` is the admin's wording (or the defaults);
 * `vars.link` is the button's target for templates with a link. `options.logoUrl`: the company logo's absolute address
 * (Admin › Company Details, ORG-01), shown above the app name in the header band; none = the name only.
 */
export function renderEmailTemplate(
    def: EmailTemplateDef,
    content: TemplateContent,
    vars: Readonly<Record<string, string | null | undefined>>,
    options: { logoUrl?: string } = {},
): RenderedEmail {
    const known = new Set(def.mergeFields.map((f) => f.key));
    const merged = (text: string | null | undefined) => (text ? mergeText(text, vars, known) : '');
    const subject = merged(content.subject).replace(/\s+/g, ' ').trim().slice(0, 200) || APP_NAME;
    const heading = merged(content.heading).replace(/\s+/g, ' ').trim();
    const body = paragraphsOf(merged(content.body));
    const after = paragraphsOf(merged(content.afterButton));
    const footer = paragraphsOf(merged(content.footer));
    const url = def.hasLink ? safeUrl(vars.link) : null;
    const buttonLabel = merged(content.buttonLabel).trim() || 'Open';
    const logoUrl = safeUrl(options.logoUrl);

    const button = url
        ? `<div style="padding:6px 0 20px 0;"><table role="presentation" cellpadding="0" cellspacing="0" border="0"><tr><td style="border-radius:8px;background-color:${C.brand};">${anchor(
              url,
              buttonLabel,
              `display:inline-block;padding:12px 24px;font-family:${FONT};font-size:15px;font-weight:600;line-height:20px;color:${C.onBrand};text-decoration:none;border-radius:8px;`,
          )}</td></tr></table></div>`
        : '';
    const fallback = url
        ? [
              htmlParagraph('If the button doesn’t work, copy this link into your browser:', `font-size:13px;line-height:19px;color:${C.muted};margin-bottom:4px;`),
              `<p style="margin:0 0 20px 0;font-family:Consolas,Menlo,monospace;font-size:12px;line-height:18px;word-break:break-all;">${anchor(url, url, `color:${C.brand};text-decoration:underline;`)}</p>`,
          ].join('\n')
        : '';
    const footerLines = [...footer, ...(url ? [NEVER_FORWARD] : [])];

    const html = [
        '<!DOCTYPE html>',
        '<html lang="en"><head>',
        '<meta charset="utf-8">',
        '<meta name="viewport" content="width=device-width, initial-scale=1">',
        '<meta name="color-scheme" content="light">',
        '<meta name="supported-color-schemes" content="light">',
        '<meta name="referrer" content="no-referrer">',
        `<title>${escapeHtml(subject)}</title>`,
        '</head>',
        `<body style="margin:0;padding:0;background-color:${C.page};">`,
        `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:${C.page};">${escapeHtml(body[0] ?? subject)}</div>`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;background-color:${C.page};"><tr><td align="center" style="padding:24px 12px;">`,
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background-color:${C.card};border:1px solid ${C.border};border-radius:12px;">`,
        `<tr><td style="padding:24px 24px 4px 24px;background-color:${C.band};border-radius:12px 12px 0 0;border-bottom:1px solid ${C.border};">`,
        logoUrl ? `<img src="${escapeHtml(logoUrl)}" alt="${escapeHtml(APP_NAME)}" height="36" style="display:block;height:36px;width:auto;max-width:200px;border:0;margin:0 0 8px 0;">` : '',
        `<div style="font-family:${FONT};font-size:13px;line-height:19px;color:${C.muted};">${escapeHtml(APP_NAME)}</div>`,
        `<h1 style="margin:6px 0 16px 0;font-family:${FONT};font-size:20px;line-height:28px;color:${C.heading};overflow-wrap:anywhere;">${escapeHtml(heading)}</h1>`,
        '</td></tr>',
        `<tr><td style="padding:20px 24px 4px 24px;">`,
        ...body.map((p) => htmlParagraph(p)),
        button,
        ...after.map((p) => htmlParagraph(p, 'font-size:14px;line-height:21px;')),
        fallback,
        '</td></tr>',
        ...(footerLines.length
            ? [
                  `<tr><td style="padding:16px 24px 24px 24px;border-top:1px solid ${C.border};font-family:${FONT};font-size:12px;line-height:18px;color:${C.muted};">`,
                  ...footerLines.map((line, i) => `<p style="margin:0 0 ${i === footerLines.length - 1 ? 0 : 8}px 0;overflow-wrap:anywhere;">${escapeHtml(line).replace(/\n/g, '<br>')}</p>`),
                  '</td></tr>',
              ]
            : []),
        '</table>',
        '</td></tr></table>',
        '</body></html>',
    ]
        .filter(Boolean)
        .join('\n');

    const text = [
        heading,
        '',
        ...body.flatMap((p) => [p, '']),
        ...(url ? [`${buttonLabel}: ${url}`, ''] : []),
        ...after.flatMap((p) => [p, '']),
        ...footerLines,
    ]
        .join('\n')
        .trim();

    return { subject, html, text };
}
