export const APP_CONFIG = {
    appName: 'Nandini Infosys CRM',
    companyName: 'Nandini Infosys',
    logoAlt: 'Nandini Infosys Logo',
    defaultExpiresIn: '8h',
} as const;

export const ROUTES = {
    HOME: '/',
    LOGIN: '/login',
    FORGOT_PASSWORD: '/forgot-password',
    /** Choose a password from a one-time link token (invite, reset, or an expired password at sign-in). */
    SET_PASSWORD: (token: string) => `/set-password?token=${encodeURIComponent(token)}`,
    DASHBOARD: '/dashboard',
    ORGANIZATIONS: '/organizations',
    ORGANIZATION_NEW: '/organizations/new',
    ORGANIZATION_DETAIL: (id: string | number) => `/organizations/${id}`,
    ORGANIZATION_PRINT: (id: string | number, templateId?: string) =>
        `/organizations/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    ORGANIZATION_EDIT: (id: string | number) => `/organizations/${id}/edit`,
    CONTACTS: '/contacts',
    CONTACT_NEW: '/contacts/new',
    CONTACT_DETAIL: (id: string | number) => `/contacts/${id}`,
    CONTACT_PRINT: (id: string | number, templateId?: string) =>
        `/contacts/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    CONTACT_EDIT: (id: string | number) => `/contacts/${id}/edit`,
    LEADS: '/leads',
    LEAD_NEW: '/leads/new',
    LEAD_DETAIL: (id: string | number) => `/leads/${id}`,
    LEAD_PRINT: (id: string | number, templateId?: string) =>
        `/leads/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    LEAD_EDIT: (id: string | number) => `/leads/${id}/edit`,
    LEAD_CONVERT: (id: string | number) => `/leads/${id}/convert`,
    OPPORTUNITIES: '/opportunities',
    OPPORTUNITY_NEW: '/opportunities/new',
    OPPORTUNITY_DETAIL: (id: string | number) => `/opportunities/${id}`,
    OPPORTUNITY_PRINT: (id: string | number, templateId?: string) =>
        `/opportunities/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    OPPORTUNITY_EDIT: (id: string | number) => `/opportunities/${id}/edit`,
    OPPORTUNITY_CREATE_QUOTE: (id: string | number) => `/opportunities/${id}/quote`,
    /** "Create Sub-opportunity": bill part of the opportunity's lines (CRM-473). */
    OPPORTUNITY_CREATE_SUB_OPPORTUNITY: (id: string | number) => `/opportunities/${id}/sub-opportunity`,
    SUB_OPPORTUNITIES: '/sub-opportunities',
    SUB_OPPORTUNITY_DETAIL: (id: string | number) => `/sub-opportunities/${id}`,
    SUB_OPPORTUNITY_EDIT: (id: string | number) => `/sub-opportunities/${id}/edit`,
    /** Printed with the opportunity PDF templates (CRM-474). */
    SUB_OPPORTUNITY_PRINT: (id: string | number, templateId?: string) =>
        `/sub-opportunities/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    QUOTATIONS: '/quotations',
    QUOTATION_DETAIL: (id: string | number) => `/quotations/${id}`,
    QUOTATION_EDIT: (id: string | number) => `/quotations/${id}/edit`,
    /** "Revise Quotation" (CRM-235). */
    QUOTATION_REVISE: (id: string | number) => `/quotations/${id}/revise`,
    QUOTATION_PRINT: (id: string | number, templateId?: string) =>
        `/quotations/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    PRODUCTS: '/products',
    PRODUCT_NEW: '/products/new',
    PRODUCT_DETAIL: (id: string | number) => `/products/${id}`,
    PRODUCT_EDIT: (id: string | number) => `/products/${id}/edit`,
    TICKETS: '/tickets',
    TICKET_NEW: '/tickets/new',
    TICKET_DETAIL: (id: string | number) => `/tickets/${id}`,
    TICKET_PRINT: (id: string | number, templateId?: string) =>
        `/tickets/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    TICKET_EDIT: (id: string | number) => `/tickets/${id}/edit`,
    CONTRACTS: '/contracts',
    CONTRACT_NEW: '/contracts/new',
    CONTRACT_DETAIL: (id: string | number) => `/contracts/${id}`,
    CONTRACT_EDIT: (id: string | number) => `/contracts/${id}/edit`,
    CONTRACT_PRINT: (id: string | number, templateId?: string) =>
        `/contracts/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    DEVELOPMENT_PROJECTS: '/development-projects',
    DEVELOPMENT_PROJECT_NEW: '/development-projects/new',
    /** New project filled in from a won opportunity (organization, contact, amount, Tally serial). */
    DEVELOPMENT_PROJECT_FROM_OPPORTUNITY: (opportunityId: string) => `/development-projects/new?opportunityId=${encodeURIComponent(opportunityId)}`,
    DEVELOPMENT_PROJECT_DETAIL: (id: string | number) => `/development-projects/${id}`,
    DEVELOPMENT_PROJECT_PRINT: (id: string | number, templateId?: string) =>
        `/development-projects/${id}/print${templateId ? `?templateId=${encodeURIComponent(templateId)}` : ''}`,
    DEVELOPMENT_PROJECT_EDIT: (id: string | number) => `/development-projects/${id}/edit`,
    // Activities & Calendar: the pages arrive with Calendar Phase 1 PR2.
    ACTIVITIES: '/activities',
    ACTIVITY_NEW: '/activities/new',
    ACTIVITY_DETAIL: (id: string | number) => `/activities/${id}`,
    ACTIVITY_EDIT: (id: string | number) => `/activities/${id}/edit`,
    CALENDAR: '/calendar',
    /** Reports (RPT-02): saved reports; `/reports/new` builds one, `/reports/<id>` opens a saved one. */
    REPORTS: '/reports',
    EMAIL_TEMPLATES: '/email-templates',
    REPORT_NEW: '/reports/new',
    REPORT_DETAIL: (id: string) => `/reports/${encodeURIComponent(id)}`,
    /** A standard report (RPT-03), e.g. `/reports/standard/pipeline-by-stage`. */
    REPORT_STANDARD: (id: string) => `/reports/standard/${encodeURIComponent(id)}`,
    DOCUMENTS: '/documents',
    DOCUMENT_DETAIL: (id: string | number) => `/documents/${id}`,
    REFERRALS: '/referrals',
    REFERRAL_NEW: '/referrals/new',
    REFERRAL_DETAIL: (id: string | number) => `/referrals/${id}`,
    REFERRAL_EDIT: (id: string | number) => `/referrals/${id}/edit`,
    /** The signed-in user's approval requests (AUT-03); `?request=<id>` opens one. */
    APPROVALS: '/approvals',
    /** My Profile (any signed-in user); `?tab=notifications` / `?tab=connected-accounts` / `?tab=security` open those tabs. */
    PROFILE: '/profile',
    PROFILE_SECURITY: '/profile?tab=security',
    PROFILE_NOTIFICATIONS: '/profile?tab=notifications',
    /**
     * My Profile › Connected accounts: the employee's company calendar sync, status only (admin-managed since P2-2b).
     * Same value as the backend CALENDAR_CONNECTIONS_PAGE (contract-tested).
     */
    PROFILE_CONNECTED_ACCOUNTS: '/profile?tab=connected-accounts',
    /** Booking links (Calendar Phase 4): the signed-in user's public scheduling pages (user menu › Booking links). */
    BOOKING_LINKS: '/booking-links',
    /** A public booking page (no sign-in, outside the app shell). Same path as the API's BookingLinkDto.path. */
    BOOK: (slug: string) => `/book/${encodeURIComponent(slug)}`,
    /** A public web form (SAL-05; no sign-in, outside the app shell, embeddable). */
    WEB_FORM: (slug: string) => `/web-forms/${encodeURIComponent(slug)}`,
    ADMIN: '/admin',
    FORM_CUSTOMIZATION: '/admin/form-customization',
    /** Form Customization with a form open, optionally on one of its views (`dropdowns`, `fields`, `rules`, `preview`, `drawer`). */
    FORM_CUSTOMIZATION_FOR: (module: string, view?: string) =>
        `/admin/form-customization?module=${encodeURIComponent(module)}${view ? `&view=${encodeURIComponent(view)}` : ''}`,
    /** Admin › Rating & Response Rules: Form Customization on a form's rules, listing only the forms that have rules. */
    RATING_RULES_FOR: (module: 'leads' | 'opportunities' | 'contracts') => `/admin/form-customization?module=${module}&view=rules&scope=rules`,
    DOCUMENT_SERIES: '/admin/document-series',
    /** Admin › Company formats: date, time and number display formats for everyone. */
    COMPANY_FORMATS: '/admin/company-formats',
    COMPANY_DETAILS: '/admin/company-details',
    EMAIL_VALIDATION: '/admin/email-validation',
    /** Admin › Mass Update (DAT-03): change the owner of, set a field on, or delete many records picked by filter. */
    ADMIN_MASS_UPDATE: '/admin/mass-update',
    /** Admin › Duplicate Rules (DAT-01): what counts as a duplicate per module, and whether it blocks, warns or only hints. */
    ADMIN_DUPLICATE_RULES: '/admin/duplicate-rules',
    /** Admin › Data › Duplicates (DAT-02): groups of duplicate leads, contacts and organizations; the dismissed pairs and values. The only place the finder lives. */
    ADMIN_DUPLICATES: '/admin/duplicates',
    /**
     * Admin › Data › Import history (DAT-04): every bulk import with its outcome; `?import=<id>` opens one import's
     * details (the import results' "Open in Import history").
     */
    ADMIN_IMPORT_HISTORY: '/admin/import-history',
    ADMIN_EXPORT_HISTORY: '/admin/export-history',
    ADMIN_EXPORT_FIELDS: '/admin/export-fields',
    ADMIN_FILE_EXPORT: '/admin/file-export',
    ADMIN_RECYCLE_BIN: '/admin/recycle-bin',
    ADMIN_BUSINESS_HOURS: '/admin/business-hours',
    ADMIN_AUTO_ASSIGNMENT: '/admin/auto-assignment',
    ADMIN_WORKFLOWS: '/admin/workflows',
    ADMIN_APPROVALS: '/admin/approvals',
    ADMIN_DISCOUNT_POLICY: '/admin/discount-policy',
    /** Admin › Record Pickers (CRM-496): what a form's record picker shows (recently viewed, records shown). */
    ADMIN_RECORD_PICKERS: '/admin/record-pickers',
    ADMIN_HELPDESK_TEAMS: '/admin/helpdesk-teams',
    ADMIN_SLA_POLICIES: '/admin/sla-policies',
    /** Admin › Web Forms (SAL-05): web-to-lead forms, their link and embed code, and the submissions log. */
    ADMIN_WEB_FORMS: '/admin/web-forms',
    /** Admin › Notifications (COM-02): per notification type its email, browser notification, user choice and extra recipients. */
    ADMIN_NOTIFICATIONS: '/admin/notifications',
    /** Admin › Email: Outbound Email, Templates, Email Queue (`?tab=outbound|templates|queue`). */
    ADMIN_EMAIL: '/admin/email',
    HOLIDAYS: '/admin/holidays',
    /**
     * Admin › Integrations: Google / Microsoft 365 / Zoom set-up, calendar sync settings, People. `calendar_sync_issue`
     * notifications land here (backend ADMIN_INTEGRATIONS_PAGE, contract-tested); `?tab=people&issue=calendar_problem`.
     */
    /** Admin › Integrations (all connectors, Calendar & email, People; `?tab=calendar|people`). */
    ADMIN_INTEGRATIONS: '/admin/integrations',
    AUDIT_LOG: '/admin/audit-log',
    /**
     * Admin › System Health (DAT-07 / DAT-08): database size against the SQL Server Express limit, biggest tables,
     * last backups and restore drills (`?tab=storage|backups`). `system_health` notifications land here.
     */
    ADMIN_SYSTEM_HEALTH: '/admin/system-health',
    /** Admin › Jobs Monitor (SYS-02): background queues, failed jobs and workers. `workers_down` notifications land here. */
    ADMIN_JOBS: '/admin/jobs',
    /** Admin › Development Projects: the testing and overdue reminders (`developmentProjects.reminders`). */
    ADMIN_DEVELOPMENT_PROJECTS: '/admin/development-projects',
    LIST_SCORECARDS: '/admin/scorecards',
    /** List Scorecards with a module's settings open. */
    LIST_SCORECARDS_FOR: (module: string) => `/admin/scorecards?module=${encodeURIComponent(module)}`,
    PDF_TEMPLATES: '/admin/pdf-templates',
    PDF_TEMPLATE_NEW: '/admin/pdf-templates/new',
    PDF_TEMPLATE_EDIT: (id: string) => `/admin/pdf-templates/${id}`,
    /** Admin › Password & Sign-in (SEC-01): the company's password rules, history, expiry and lockout. */
    ADMIN_PASSWORD_POLICY: '/admin/password-policy',
    ADMIN_ROLES: '/admin/roles',
    /** Admin › Sessions (SEC-02): who's signed in, and the session rules (`?tab=rules`). */
    ADMIN_SESSIONS: '/admin/sessions',
    ADMIN_SECURITY_GROUPS: '/admin/security-groups',
    /** Admin › Assignment rules (SEC-07): who people may assign records to, and who the user pickers list. */
    ADMIN_ASSIGNMENT_RULES: '/admin/assignment-rules',
    ADMIN_USERS: '/admin/users',
};

// The deprecated address lists (INDIAN_STATES, COUNTRIES) live in ./addressOptions so this file, which nearly every
// screen imports, does not pull the whole ISO 3166 address master into every page's JavaScript.

export const REGISTRATION_TYPES: string[] = [
    'Registered',
    'Unregistered',
    'Composition Scheme',
    'Consumer',
    'Overseas / Export',
    'Special Economic Zone (SEZ)',
];

/** The Customer Type of partner organizations (org_customer_type). */
export const PARTNER_CUSTOMER_TYPE = 'Partner';

/**
 * Whether an organization's Customer Type is Partner (the organizations a Partner Company can name). Mirrors
 * `isPartnerCustomerType` in backend-crm/src/modules/shared/customerType.ts.
 */
export const isPartnerCustomerType = (customerType?: string | null): boolean =>
    (customerType ?? '').trim().toLowerCase() === PARTNER_CUSTOMER_TYPE.toLowerCase();

export const ACCOUNT_TYPES: string[] = [
    'Current Account',
    'Savings Account',
    'Cash Credit (CC)',
    'Overdraft (OD)',
    'Escrow Account',
    'Other',
];