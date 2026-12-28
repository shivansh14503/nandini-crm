/**
 * Every notification kind the CRM writes (the navbar bell), with who gets each. Free of imports, so the producer, the
 * notification centre's catalog and its setting can all read it without a cycle. Admin › Notifications lists them all
 * (notification.catalog.ts).
 */

/**
 * `calendar_sync_issue` (Calendar Phase 2 P2-2b): admins only. A calendar provider can't be used (entityModule
 * `admin-integrations`, entityId the provider), or the nightly digest of people whose calendar isn't syncing (entityId
 * `people:calendar_problem`). It opens Admin › Integrations. P2-2's `calendar_reconnect` is retired (its rows were
 * deleted by migration 20261128090000_calendar_admin_connect).
 *
 * P2-3b (the push engine, calendar-sync/sync.notifications.ts), system kinds that always deliver:
 *   - `calendar_sync_error` → the activity's owner: the calendar refused a change of that activity (entityModule
 *     `activities`; once per activity and business day).
 *   - `calendar_invites_held` → the owner (D41): someone else put guests on the owner's calendar event and nobody was
 *     invited (entityModule `activities`).
 *   - `integration_secret_expiring` → admins: a provider's client secret expires within 30 days (entityModule
 *     `admin-integrations`, entityId the provider; once a week).
 */
/**
 * `booking_created` (Calendar Phase 4, booking links): a visitor booked a time on the owner's public booking page. Sent to
 * the link's owner (entityModule `activities`, entityId the booked activity, so it opens in the calendar). A system kind:
 * no preference switch, always delivered.
 */
/**
 * `records_transferred` (SEC-11 leaver record transfer): "<n> records from <leaver> were moved to you", one per new owner
 * when the transfer run ends (mass-actions/massAction.runner.ts; dedupe key per run and owner). No record link
 * (entityModule / entityId null). A system kind: no preference switch, always delivered.
 */
/**
 * `security_alert` (SEC-12 security alerts, security-alerts/securityAlert.service.ts): a security alert rule fired. Sent to
 * every active, non-group admin of the Monitoring area (entityModule `audit-log`, entityId the alert id: opens Admin ›
 * Audit Log › Alerts with the alert's drawer); dedupe key per alert and admin. A system kind: no preference switch,
 * always delivered, and never muted by quiet mode (a mass update's deletes still alert).
 */
/**
 * `system_health` (DAT-07 / DAT-08 storage and backup warnings, system-health/systemHealth.warnings.ts): the database is
 * 70% / 85% full against the SQL Server Express cap, or the last full backup is too old. Sent to every active, non-group
 * admin of the Monitoring area (entityModule `system-health`, entityId the tab `storage` | `backups`: opens Admin ›
 * System Health on it); dedupe key per warning and admin. A system kind: no preference switch, always delivered.
 */
/**
 * `workers_down` (SYS-02 jobs monitor, jobs/jobs.watch.ts): no background worker has beaten for 3 minutes while Redis is
 * up. Sent to every active, non-group admin of the Monitoring area (entityModule `jobs`, no entity id: opens Admin ›
 * Jobs Monitor); dedupe key per outage and admin. A system kind: no preference switch, always delivered.
 */
/**
 * `dev_project_update` / `dev_project_reminder` (Development Projects, CRM-310, development-projects/devProject.notify.ts):
 * what happened on a project, to the people it concerns (creator, developer), and its reminders (a version waiting 2
 * working days for its test; past the Expected Close Date). entityModule `development-projects`, entityId the project.
 * System kinds: no preference switch (admins switch them off in Admin › Workflows › Development Projects, built-in rules).
 */
/**
 * `workflow_alert` (AUT-01 workflow rules, workflows/workflow.actions.ts): a workflow rule's "Notify people" action, to
 * the people the rule names (the record's owner, their manager, users, roles). entityModule the record's module (leads,
 * opportunities…), entityId the record; dedupe key per run, action and person. Users may turn it off when the admin lets them.
 */
/**
 * `approval_request` / `approval_decision` (AUT-03 approvals, approvals/approval.engine.ts): a record waits for the
 * person's approval (also its reminders and escalation; entityModule `approvals`, entityId the request: opens the
 * Approvals page on it), and the requester's request was approved, rejected, or recalled or cancelled by someone else
 * (entityModule the record's module, entityId the record: opens its drawer, CRM-681). System kinds: no preference switch,
 * always delivered (an approval nobody hears about keeps a record locked).
 */
/**
 * `sla_alert` (AUT-04 SLA policies, sla/sla.engine.ts): a ticket's first response or resolution reached 75% of its SLA
 * target, or missed it. Sent to the assignee, the helpdesk team's lead and the assignee's manager (entityModule
 * `tickets`, entityId the ticket); dedupe key per ticket, clock, warning / breach, due time and person. Users may turn
 * it off when the admin lets them.
 */
/**
 * `ticket_email` (SVC-02 email to ticket, email-to-ticket/emailToTicket.engine.ts): an email to a helpdesk team's
 * support address opened a ticket (to the team's lead and members) or a customer replied on a ticket (to its assignee,
 * else the team). entityModule `tickets`, entityId the ticket; dedupe key per email and person. Users may turn it off
 * when the admin lets them.
 * `helpdesk_mailbox_issue` (SVC-02): a team's support mailbox can't be read (no mail connection for its domain, a
 * missing mail permission, no such mailbox). Sent to the team's lead and the Service setup admins on the first failure
 * (entityModule `helpdesk-teams`, entityId the team: opens Admin › Service setup › Helpdesk Teams); dedupe key per team,
 * problem and business day. A system kind: no preference switch, always delivered.
 */
/**
 * `pulse_reminder` (Pulse, CRM-688, pulse/pulse.remind.ts): somebody who sees a person's Pulse asks them to look at their
 * work, or at one late record; or somebody on an organization's 360 tab (CRM-717, customer-360/customer360.remind.ts) asks for
 * one thing pending there. entityModule `dashboard` (opens the Dashboard's Today tab), or the record's module and id.
 * Dedupe key per person and minute; no second one within two hours. A system kind: no preference switch.
 * `work_handed_over` (CRM-747, employee-360/employee360.handOverNotes.ts): somebody's work is with others while they are away:
 * to who takes it on, to its owner when somebody else handed it over and when it is back. entityModule `my-360` (opens their
 * own 360 page); dedupe key per hand-over and person. A system kind: no preference switch.
 * `new_sign_in` (CRM-712, security-alerts/signInDevice.ts): somebody signed in to the person's account from a browser it
 * wasn't used with before. entityModule `profile` (opens My Profile › Security); dedupe key per device. A system kind.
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
