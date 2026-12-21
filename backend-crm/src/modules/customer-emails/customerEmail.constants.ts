/**
 * Customer emails (admin plan COM-01, Jira CRM-339): emails a user sends to a customer from a record's Email button,
 * from personal or shared templates with merge fields. Frontend `types/customerEmail.types.ts` mirrors these.
 */

/** The modules whose records have the Email button. */
export const CUSTOMER_EMAIL_MODULES = ['leads', 'opportunities', 'quotations', 'contacts', 'tickets', 'referrals'] as const;
export type CustomerEmailModule = (typeof CUSTOMER_EMAIL_MODULES)[number];

/** A template is for one of those modules, or `general` (any record: only the sender, company and system fields). */
export const TEMPLATE_MODULES = ['general', ...CUSTOMER_EMAIL_MODULES] as const;
export type TemplateModule = (typeof TEMPLATE_MODULES)[number];

export const isCustomerEmailModule = (value: string): value is CustomerEmailModule => (CUSTOMER_EMAIL_MODULES as readonly string[]).includes(value);

export const TEMPLATE_NAME_MAX = 120;
export const TEMPLATE_FOLDER_MAX = 80;
/** EmailLog.subject holds 200. */
export const EMAIL_SUBJECT_MAX = 200;
/** To and Cc together. */
export const MAX_RECIPIENTS = 20;
export const MAX_ATTACHMENTS = 5;
/** All attachments of one email together (the quotation PDF included); Gmail takes 25 MB after encoding. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const ATTACHMENT_NAME_MAX = 150;
/** The request carries the files base64 encoded (4 / 3 of their size) plus the text. */
export const SEND_BODY_LIMIT = '15mb';
/** Templates a user sees at most (own + shared). */
export const MAX_TEMPLATES_LISTED = 500;

/** EmailLog.kind of a customer email. */
export const CUSTOMER_EMAIL_KIND = 'customer_email';
