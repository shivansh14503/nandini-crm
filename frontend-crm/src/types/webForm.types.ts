/**
 * Web-to-lead forms (SAL-05): backend modules/web-forms (webForm.service.ts, webForm.public.ts). Contract-tested in
 * backend-crm/src/validators/contractSync.test.ts.
 */

/** The field key of the visitor's name: always asked, always first, always required. */
export const WEB_FORM_NAME_KEY = 'name';
/** A long text that goes into the lead's Description. */
export const WEB_FORM_MESSAGE_KEY = 'message';
/** Custom lead fields are `custom:<fieldKey>`. */
export const WEB_FORM_CUSTOM_PREFIX = 'custom:';
export const WEB_FORM_MAX_FIELDS = 40;
/** Submissions are kept this long. */
export const WEB_FORM_SUBMISSION_KEEP_DAYS = 400;

export const WEB_FORM_SUBMISSION_OUTCOMES = ['created', 'linked', 'skipped', 'failed'] as const;
export type WebFormSubmissionOutcome = (typeof WEB_FORM_SUBMISSION_OUTCOMES)[number];

/** Error codes of the public API. */
export const WEB_FORM_ERROR_CODES = { expired: 'FORM_EXPIRED' } as const;

/** UTM tags the page passes on (query parameters `utm_<tag>`). */
export const WEB_FORM_UTM_TAGS = ['source', 'medium', 'campaign', 'term', 'content'] as const;
export type WebFormUtmTag = (typeof WEB_FORM_UTM_TAGS)[number];

export interface WebFormFieldSpec {
    key: string;
    required: boolean;
}

/** A field a form can ask (the editor's list). */
export interface WebFormFieldOption {
    key: string;
    label: string;
    type: string;
    custom: boolean;
}

export interface WebFormEditorMeta {
    fields: WebFormFieldOption[];
    defaultSuccessMessage: string;
}

export interface WebForm {
    id: string;
    slug: string;
    name: string;
    title: string;
    intro: string | null;
    fields: WebFormFieldSpec[];
    submitLabel: string;
    successMessage: string | null;
    leadSource: string;
    owner: string | null;
    consentText: string | null;
    sendThankYou: boolean;
    isActive: boolean;
    createdBy: string;
    updatedBy: string | null;
    createdAt: string;
    updatedAt: string;
    recentSubmissions: number;
    lastSubmittedAt: string | null;
}

export interface WebFormInput {
    name: string;
    title: string;
    intro: string;
    fields: WebFormFieldSpec[];
    submitLabel: string;
    successMessage: string;
    leadSource: string;
    owner: string;
    consentText: string;
    sendThankYou: boolean;
    isActive: boolean;
}

export interface WebFormSubmission {
    id: string;
    formId: string | null;
    formName: string;
    submittedAt: string;
    outcome: WebFormSubmissionOutcome;
    recordModule: string | null;
    recordId: string | null;
    recordLabel: string | null;
    error: string | null;
    attempts: number;
    name: string;
    email: string | null;
    phone: string | null;
    values: Record<string, unknown>;
    utm: Record<WebFormUtmTag, string | null>;
    pageUrl: string | null;
    referrer: string | null;
    consentText: string | null;
    thankYouSent: boolean;
}

export interface WebFormSubmissionPage {
    items: WebFormSubmission[];
    total: number;
    page: number;
    pageSize: number;
}

export interface WebFormSubmissionQuery {
    formId?: string;
    outcome?: WebFormSubmissionOutcome;
    page: number;
    pageSize: number;
}

// ── Public page ──

export interface PublicWebFormField {
    key: string;
    label: string;
    /** text, textarea, phone, email, number, amount, percentage, date, select, multiselect, checkbox, uppercase, pincode */
    type: string;
    required: boolean;
    placeholder: string | null;
    hint: string | null;
    options: { value: string; label: string }[] | null;
}

export interface PublicWebForm {
    slug: string;
    title: string;
    intro: string | null;
    submitLabel: string;
    consentText: string | null;
    fields: PublicWebFormField[];
    token: string;
}

export interface WebFormSubmitPayload {
    token: string;
    website: string;
    values: Record<string, unknown>;
    consent?: boolean;
    pageUrl?: string;
    referrer?: string;
    utm: Partial<Record<WebFormUtmTag, string>>;
}

/** The message the embedding page gets when the form's height changes (auto-height iframe). */
export const WEB_FORM_HEIGHT_MESSAGE = 'nandini-web-form-height';
