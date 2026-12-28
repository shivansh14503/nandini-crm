/**
 * In-app notifications (navbar bell) and the morning summary email preview: the contract of `/api/notifications`
 * (backend-crm/src/modules/notifications, docs/api-plan.md). Empty values are `''`, never `null`.
 */

export const NOTIFICATION_KINDS = [
    'activity_reminder',
    'activity_assigned',
    'activity_invited',
    'contract_renewal',
    'calendar_sync_issue',
    'calendar_sync_error',
    'calendar_invites_held',
    'integration_secret_expiring',
    'booking_created',
    'records_transferred',
    'security_alert',
    'system_health',
    'workers_down',
    'dev_project_update',
    'dev_project_reminder',
    'workflow_alert',
    'approval_request',
    'approval_decision',
    'sla_alert',
    'ticket_email',
    'helpdesk_mailbox_issue',
    'pulse_reminder',
    'work_handed_over',
    'new_sign_in',
] as const;
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number];

/** Module of the record a notification is about. */
/**
 * `admin-integrations`: calendar_sync_issue / integration_secret_expiring (admins only), opens Admin › API
 * Integrations. calendar_sync_error / calendar_invites_held are about an activity (`activities`). `audit-log`:
 * security_alert (Monitoring admins only), the entity id is the alert's id; opens Admin › Audit Log on the alert.
 * `system-health`: system_health (Monitoring admins only, DAT-07 / DAT-08), the entity id is the tab (`storage` or
 * `backups`); opens Admin › System Health on that tab. `jobs`: workers_down (Monitoring admins only, SYS-02), no
 * entity id; opens Admin › Jobs Monitor. `development-projects`: dev_project_update (a step of a development project:
 * created, question, version sent, test result…) and dev_project_reminder (a version waiting for its test, a project past
 * its Expected Close Date); opens the project. workflow_alert (AUT-01, a workflow rule's "Notify people") is about a
 * record of any CRM module (`leads`, `opportunities`…) and opens it. `approvals`: approval_request (AUT-03),
 * the entity id is the approval request; opens the Approvals page on it. approval_decision (how the request ended) is
 * about the record itself and opens its drawer (CRM-681). sla_alert (AUT-04, a ticket's SLA at
 * 75% or breached) is about a ticket (`tickets`) and opens it. ticket_email (SVC-02, a new email ticket or a customer's
 * reply) opens the ticket. `helpdesk-teams`: helpdesk_mailbox_issue (SVC-02, a support mailbox can't be read), the
 * entity id is the team; opens Admin › Service setup › Helpdesk Teams. pulse_reminder (Pulse, CRM-688, a manager asks the
 * user to look at their work) is about one late record, or `dashboard`; opens the record or the Dashboard's Today tab.
 * new_sign_in (CRM-712, a sign-in to the user's account from a browser it wasn't used with before) is about `profile`;
 * opens My Profile › Security. work_handed_over (CRM-747, somebody's work is with others while they are away) is about
 * `my-360`; opens the user's own 360 page.
 */
export type NotificationEntityModule =
    | 'activities'
    | 'contracts'
    | 'development-projects'
    | 'leads'
    | 'opportunities'
    | 'quotations'
    | 'organizations'
    | 'contacts'
    | 'products'
    | 'tickets'
    | 'referrals'
    | 'admin-integrations'
    | 'audit-log'
    | 'system-health'
    | 'jobs'
    | 'approvals'
    | 'helpdesk-teams'
    | 'dashboard'
    | 'profile'
    | 'my-360'
    | '';

/** One notification of the bell (named so it doesn't shadow the browser's own `Notification` type). */
export interface CrmNotification {
    id: string;
    /** A known kind, or a newer one this build doesn't know yet (shown with the generic icon). */
    kind: NotificationKind | (string & {});
    /** e.g. `Reminder: Demo with ACME`, `Assigned to you: …`, `Invitation: …`, `Contract renewal due: …`. */
    title: string;
    body: string;
    entityModule: NotificationEntityModule | (string & {});
    entityId: string;
    /** ISO instant the notification is about (activity start, renewal reminder), '' when none. */
    dueAt: string;
    /** Username of who caused it, `system`, or ''. */
    actor: string;
    /** ISO instant, '' while unread. */
    readAt: string;
    /** ISO instant. */
    createdAt: string;
    /** App route to open: `/calendar?activity=<id>`, `/contracts/<id>`, `/admin/integrations` (`?tab=people&issue=calendar_problem`),
     * `/admin/audit-log?tab=alerts&alert=<id>`, `/admin/system-health?tab=storage|backups`, or '' when nowhere. */
    href: string;
}

/** `GET /api/notifications`: newest first. */
export interface NotificationPage {
    data: CrmNotification[];
    /** Pass as `before` for the next (older) page; null on the last page. */
    nextCursor: string | null;
    unreadCount: number;
}

export interface NotificationListParams {
    unreadOnly?: boolean;
    /** 1–50, default 20. */
    limit?: number;
    /** `nextCursor` of the previous page (`<createdAt ISO>|<id>`). */
    before?: string;
}

export interface NotificationReadResult {
    id: string;
    readAt: string;
}

/** Row counts of each morning summary section. */
export interface MorningSummaryCounts {
    todayActivities: number;
    overdueActivities: number;
    followupsToday: number;
    overdueFollowups: number;
    contracts: number;
}

/** `GET /api/notifications/morning-summary/preview`: the caller's email for today, sent nowhere. */
export interface MorningSummaryPreview {
    subject: string;
    /** The email's HTML (inline styles, light background): render it in a sandboxed iframe only. */
    html: string;
    text: string;
    counts: MorningSummaryCounts;
    /** Nothing due today: with the default settings no email goes out. */
    empty: boolean;
    /** Whether outgoing email is turned on on the server. */
    mailEnabled: boolean;
    /** The caller's email address ('' when none: they get no email). */
    email: string;
    /**
     * Why the caller gets no morning email even with mail on: they turned it off (My Profile › Notifications), are
     * out of office today, or an admin marked them on leave. null when nothing stops it.
     */
    notSentReason: MorningSummaryNotSentReason | null;
}

export type MorningSummaryNotSentReason = 'opted_out' | 'out_of_office' | 'on_leave';

/** `POST /api/notifications/morning-summary/test` (admin roles). */
export interface MorningSummaryTestResult {
    status: 'sent' | 'failed' | 'skipped' | 'duplicate';
    error?: string;
    /** Where it went. */
    email: string;
    /** For the toast (also the response's `message`). */
    message: string;
}
