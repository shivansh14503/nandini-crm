import type { NotificationKind } from './notification.kinds.js';

/**
 * The notification centre's catalog (admin plan COM-02, Jira CRM-338): every notification type the CRM sends, in the
 * order Admin › Notifications and My Profile › Notifications list them, with who gets it and which channels it can use.
 * Pure. Frontend `types/notificationCenter.types.ts` reads it from the API, never a copy.
 *
 * Channels: the bell is every type's record (a row in the navbar bell); email and browser push go out for a bell row
 * once it is created (notification.channels.ts). `email`:
 *   - `switch`: the generic "Notification" email template, switched per type in Admin › Notifications;
 *   - `own`: the type already sends its own email, set up on another page (`emailPage`), so the switch isn't offered;
 *   - `none`: no email (workers down: queued email itself waits for a worker).
 */

export const NOTIFICATION_GROUPS = ['Activities', 'Contracts', 'Calendar', 'Records', 'Development Projects', 'Admin and monitoring'] as const;
export type NotificationGroup = (typeof NOTIFICATION_GROUPS)[number];

export type NotificationEmailMode = 'switch' | 'own' | 'none';

export interface NotificationTypeDef {
    kind: NotificationKind;
    group: NotificationGroup;
    label: string;
    /** When it is sent. */
    description: string;
    /** Who gets it, in words. */
    recipients: string;
    email: NotificationEmailMode;
    /** `own`: where that email is set up (label + path); `none`: why there is no email. */
    emailNote: string | null;
    emailHref: string | null;
    /** Built-in admin defaults: users may turn it off (the four types My Profile always offered), email off, push on. */
    userChoiceDefault: boolean;
}

const def = (
    kind: NotificationKind,
    group: NotificationGroup,
    label: string,
    description: string,
    recipients: string,
    extra: Partial<Pick<NotificationTypeDef, 'email' | 'emailNote' | 'emailHref' | 'userChoiceDefault'>> = {},
): NotificationTypeDef => ({
    kind,
    group,
    label,
    description,
    recipients,
    email: extra.email ?? 'switch',
    emailNote: extra.emailNote ?? null,
    emailHref: extra.emailHref ?? null,
    userChoiceDefault: extra.userChoiceDefault ?? false,
});

const DEV_PROJECT_EMAIL = { email: 'own', emailNote: 'Sent with its own email (Admin › Email › Templates).', emailHref: '/admin/email?tab=templates' } as const;

/** Every type, in display order. A kind missing here fails notification.catalog.test.ts. */
export const NOTIFICATION_TYPES: readonly NotificationTypeDef[] = [
    def('activity_reminder', 'Activities', 'Activity reminders', 'At the reminder time of an activity.', 'The owner and the invited users', { userChoiceDefault: true }),
    def('activity_assigned', 'Activities', 'Activity assignments', 'Someone else makes a user the owner of an activity.', 'The new owner', { userChoiceDefault: true }),
    def('activity_invited', 'Activities', 'Activity invitations', 'Someone invites a user to an activity.', 'The invited users', { userChoiceDefault: true }),
    def('pulse_reminder', 'Activities', 'Reminders from colleagues', "Someone presses Remind in Pulse, or on an organization's 360 tab.", 'The reminded user'),
    def('work_handed_over', 'Activities', 'Work handed over', "Somebody's work is handed over while they are away, and when it goes back.", 'Who takes it on, and whose work it is'),
    def('contract_renewal', 'Contracts', 'Contract renewals', 'On the Renewal Reminder Date of a contract.', 'The Contract Manager', { userChoiceDefault: true }),
    def('booking_created', 'Calendar', 'New bookings', 'A visitor books a time on a public booking page.', "The booking link's owner"),
    def('calendar_sync_error', 'Calendar', 'Calendar sync errors', "The user's calendar refused a change of an activity.", "The activity's owner"),
    def('calendar_invites_held', 'Calendar', 'Invitations held back', "Someone else put guests on a user's calendar event, so nobody was invited.", "The event's owner"),
    def('records_transferred', 'Records', 'Records transferred', 'Records of a user who left were moved to a new owner.', 'Each new owner'),
    def('workflow_alert', 'Records', 'Workflow alerts', 'A workflow rule notifies people about a record (Admin › Automation › Workflows).', 'The people the rule names'),
    def('approval_request', 'Records', 'Approval requests', 'A record waits for approval, with reminders and escalation (Admin › Automation › Approvals).', 'The people asked to approve'),
    def('approval_decision', 'Records', 'Approval decisions', 'An approval request is approved, rejected, or recalled by someone else.', 'The person who asked'),
    def('sla_alert', 'Records', 'SLA warnings', "A ticket's first response or resolution reaches 75% of its SLA time, or misses it (Admin › Service setup › SLA Policies).", "The assignee, the team lead and the assignee's manager"),
    def('ticket_email', 'Records', 'Email tickets and replies', "An email to a helpdesk team's support address opens a ticket, or a customer replies on a ticket by email.", "The team's lead and members for a new ticket; the assignee (else the team) for a reply"),
    def('dev_project_update', 'Development Projects', 'Project updates', 'Something happens on a development project: created, question, version sent or tested, on hold, cancelled.', 'The creator and the developer', DEV_PROJECT_EMAIL),
    def('dev_project_reminder', 'Development Projects', 'Project reminders', 'A version waits for its test, or a project is past its Expected Close Date.', 'The creator and the developer', DEV_PROJECT_EMAIL),
    def('calendar_sync_issue', 'Admin and monitoring', 'Calendar connection problems', "A calendar provider can't be used, and the nightly list of people whose calendar isn't syncing.", 'Admins of Channels and integrations'),
    def('helpdesk_mailbox_issue', 'Admin and monitoring', 'Support mailbox problems', "A helpdesk team's support mailbox can't be read, so its email stops opening tickets (Admin › Service setup › Helpdesk Teams).", "Service setup admins and the team's lead"),
    def('integration_secret_expiring', 'Admin and monitoring', 'Provider secret expiring', "A calendar provider's client secret expires within 30 days.", 'Admins of Channels and integrations'),
    def('new_sign_in', 'Admin and monitoring', 'New sign-ins', "Someone signs in to a user's account from a browser it wasn't used with before.", 'The owner of the account', {
        email: 'own',
        emailNote: 'Always emailed too. Its wording is in Admin › Email › Templates.',
        emailHref: '/admin/email?tab=templates',
    }),
    def('security_alert', 'Admin and monitoring', 'Security alerts', 'A security alert rule fired.', 'Monitoring admins', {
        email: 'own',
        emailNote: 'Emailed per alert rule (Admin › System Audit & Security › Security alerts).',
        emailHref: '/admin/audit-log?tab=alerts',
    }),
    def('system_health', 'Admin and monitoring', 'Storage and backup warnings', 'The database is filling up against its size limit, or the last full backup is too old.', 'Monitoring admins', {
        email: 'own',
        emailNote: 'Emailed when "Email admins" is on in the warning settings (Admin › System Health).',
        emailHref: '/admin/system-health?tab=storage',
    }),
    def('workers_down', 'Admin and monitoring', 'Background workers stopped', 'No background worker has run for 3 minutes.', 'Monitoring admins', {
        email: 'none',
        emailNote: 'No email: queued email itself waits for a worker.',
    }),
];

const BY_KIND = new Map(NOTIFICATION_TYPES.map((type) => [type.kind, type]));

/** The type of a kind (every NotificationKind has one; the test checks). */
export const notificationTypeOf = (kind: NotificationKind): NotificationTypeDef => BY_KIND.get(kind)!;
