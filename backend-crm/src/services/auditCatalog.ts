/**
 * What every audit entry is about: its module, category and severity, the fields an update changed, and the
 * redaction of values that must never be stored. Pure functions (unit tested in auditCatalog.test.ts); the same
 * mapping backfilled the rows written before these columns existed (migration 20261121200000_audit_ledger).
 */

export type AuditEntityType =
    | 'Organization'
    | 'Contact'
    | 'Lead'
    | 'Opportunity'
    /** An invoice raised against part of an opportunity (CRM-472): its own fields and lines; access follows the parent. */
    | 'SubOpportunity'
    | 'Quotation'
    | 'Product'
    | 'Ticket'
    | 'Contract'
    /** A project of Support › Development Projects (CRM-306): requirement lines as text, files by name. */
    | 'DevelopmentProject'
    | 'Activity'
    /**
     * A recurring activity series (Calendar Phase 4, activities/activity.series.ts): CREATE (rule, first activity, a
     * split's `splitFrom`), UPDATE (diff + `scope` + occurrence counts), DELETE. Its occurrences keep their own Activity
     * entries (created occurrences write a small `{ subject, seriesId, originalStartAt }`).
     */
    | 'ActivitySeries'
    /** A file uploaded to a record field (an opportunity's Upload Doc); `changes.module` is its module. */
    | 'RecordFile'
    | 'Referral'
    /**
     * A person of Admin › Users: CREATE / UPDATE (diff) / STATUS_CHANGE and the sign-in actions. Groups set from the user
     * drawer are an UPDATE with `securityGroups: { from, to }` (group names); each group also gets its own entry.
     */
    | 'User'
    /** A role of Admin › Roles: its name, description, admin panel switch and per-module permissions. */
    | 'Role'
    /**
     * A team / branch of Admin › Security Groups: CREATE / UPDATE / DELETE with its name, description, parent and
     * archived state; member changes are an UPDATE with `membersAdded` / `membersRemoved` (usernames).
     */
    | 'SecurityGroup'
    | 'Import'
    | 'DropdownCategory'
    | 'DropdownOption'
    | 'FormField'
    | 'ModuleSetting'
    | 'Scorecard'
    | 'DrawerLayout'
    | 'DrawerPiece'
    | 'PdfTemplate'
    | 'PdfAsset'
    | 'PdfSavedItem'
    | 'DocumentSeries'
    /** Company-wide display formats (Admin › Company formats); one entity, id `company-formats`, action UPDATE. */
    | 'CompanyFormats'
    /** The company's own details (Admin › Company Details: the Company State); one entity, id `company-settings`. */
    | 'CompanySettings'
    /** A principal or branch company (Admin › Company Details, Jira CRM-195); id = the company's id. */
    | 'Company'
    /** A company holiday (Admin › Holidays). */
    | 'Holiday'
    /** A shared column mapping of the import wizard (DAT-04 PR E); personal ones are not audited. */
    | 'ImportMapping'
    /** An export field set of the server-built list exports (Admin › Data › Export fields, DAT-05 PR B). */
    | 'ExportFieldSet'
    /** An auto-assignment rule (Admin › Automation › Auto-assignment, AUT-02). */
    | 'AssignmentRule'
    /** A workflow rule (Admin › Automation › Workflows, AUT-01). */
    | 'WorkflowRule'
    /** An approval process (Admin › Automation › Approvals, AUT-03). */
    | 'ApprovalProcess'
    /** A record's approval request (AUT-03): made, each decision, how it ended. */
    | 'ApprovalRequest'
    /** An SLA policy (Admin › Service setup › SLA Policies, AUT-04). */
    | 'SlaPolicy'
    /** A scheduled report or dashboard email (Reports › Scheduled, RPT-04). */
    | 'ReportSchedule'
    | 'City'
    /** A provider's company set-up on Admin › Integrations (Google, Microsoft 365, Zoom); id = provider key. */
    | 'IntegrationProvider'
    /** A hub connector's set-up on Admin › Integrations (QuickEmailVerification, …; INT-07); id = connector key. Keys never appear. */
    | 'Connector'
    /** Admin › Email › Outbound Email (how the CRM sends email); one entity, id `outbound-email`, action UPDATE. */
    | 'EmailSettings'
    /** A system email template of Admin › Email › Templates; id = template key (UPDATE, DELETE = reset to default). */
    | 'EmailTemplate'
    /** An employee's company calendar sync row (Calendar Phase 2 P2-2b): ENROL / STOP (P2-2's CONNECT / DISCONNECT remain in history). */
    | 'CalendarConnection'
    /** An admin's calendar choice for one person (Admin › Integrations › People): provider override, exclusion. */
    | 'CalendarSyncUser'
    /** A public booking page of one employee (Calendar Phase 4, booking-links); CREATE / UPDATE (turned off = UPDATE). */
    | 'BookingLink'
    /** A web-to-lead form (Admin › Web Forms, SAL-05): CREATE / UPDATE / DELETE; a submission retried is an UPDATE `{ retrySubmission }`. */
    | 'WebForm'
    /**
     * A background job queue on Admin › Jobs Monitor (SYS-02); id = the queue key (`import`, `mail`, …), `changes._meta.label`
     * its name. UPDATE only: `{ paused: { from, to } }`, `{ retryJob: { id, name } }` or `{ removeJob: { id, name, state } }`.
     */
    | 'JobQueue'
    /**
     * One employee's email logging (Calendar Phase 4, Admin › Integrations › People): the admin's switch (CREATE /
     * UPDATE `{ username, mode: { from, to } }`) and purges of their logged emails (PURGE `{ username, copies, emails }`).
     */
    | 'LoggedEmailMailbox'
    /**
     * A company setting of the settings registry (admin plan F-01, modules/settings); id = the setting key
     * (`security.passwordPolicy`), `changes._meta.label` its name. CREATE / UPDATE with the changed fields, DELETE = reset.
     */
    | 'Setting'
    /** An export of the audit log itself (Admin › Audit Log). */
    | 'AuditExport'
    /**
     * A mass update run (Admin › Data › Mass Update, DAT-03), id = the run id: one MASS_ACTION entry when it ends,
     * `{ entity, action, summary, outcome, total, succeeded, skipped, failed }`. Each record it changed has its own
     * UPDATE / DELETE entry with the run id as request id. A leaver record transfer (Admin › Users, SEC-11) has `entity:
     * 'leaver'` plus `{ leaver, leaverName, leaverUserId, scope, owners: { module: username }, modules: { module: {
     * succeeded, skipped, failed } } }`, and the same MASS_ACTION entry goes on the leaver's User trail (also one with
     * `outcome: 'queued'` when it is started).
     */
    | 'MassAction'
    /** The audit log's SQL Server ledger (integrity checks). */
    | 'AuditLedger'
    /**
     * A list screen's Export (CSV) of a CRM module (SEC-12), id = the module key: one EXPORT entry per export, `{ module,
     * rows, total, truncated, selection: 'ids' | 'view' }`. Filed under that module.
     */
    | 'ListExport'
    /**
     * A security alert (Admin › Audit Log › Alerts, SEC-12), id = the alert id: SECURITY_ALERT when a rule raised it
     * (`{ rule, title, subjectKey, eventCount }`), SECURITY_ALERT_ACK / SECURITY_ALERT_RESOLVE when an admin handled it.
     */
    | 'SecurityAlert'
    /**
     * The virus scanner found a virus (CRM-344), id = the upload kind (`opportunities`, `profile-photo`…) for a refused
     * upload, else `<Table>:<id>` of a stored file the rescan caught: VIRUS_FOUND `{ kind, fileName, signature,
     * sizeBytes, stored }`. Never the file itself.
     */
    | 'VirusScan'
    /**
     * A storage or backup warning the hourly check raised (Admin › System Health, DAT-07 / DAT-08), id = the
     * warning id: one CREATE by `system`, `{ kind, level, title, recipients, …the reading }`, WARNING (CRITICAL at 85%).
     */
    | 'SystemHealthWarning'
    /**
     * A restore drill an admin logged (Admin › System Health, DAT-08), id = the drill id: CREATE `{ performedOn,
     * result, backupFinishedAt, restoreMinutes, stepsDone, note }`.
     */
    | 'RestoreDrill'
    /**
     * A maintenance action on Admin › System Health › Diagnostics (SYS-03), id = the action: `clear-caches` (UPDATE
     * `{ clearCaches: { keys } }`, the Redis cache keys dropped) or `diagnostic-bundle` (EXPORT `{ fileName }`).
     * `changes._meta.label` names it.
     */
    | 'SystemMaintenance'
    /**
     * A "Not duplicates" mark of the duplicate finder (DAT-02), id = the DuplicateDismissal row (the first one written
     * for a pair dismissal of several records): DUPLICATE_DISMISS `{ module, kind: 'pair', ids, ruleId?, pairs }` or
     * `{ module, kind: 'value', ruleId, valueHash }` (an ignored value only as the first 12 hex characters of the sha256
     * of its key, never the phone or email), DUPLICATE_UNDISMISS the same for one row. Filed under `changes.module`.
     */
    | 'DuplicateDismissal'
    /**
     * Somebody looked at the activity of others in Pulse (CRM-711), id = the username whose day it was, `*` for a screen
     * about several people: one VIEW per visit, `{ screen: 'overview' | 'now' | 'team' | 'usage' | 'exports' | 'signed-in-as' | 'neglected' | 'location' | 'day' | 'places', people?, team?, from?, to?, day?, name? }`;
     * and one `{ screen: 'ping', name }` each time somebody asks where that person is now (CRM-728).
     */
    | 'PulseView'
    /**
     * A page of the CRM printed with the browser's own Print command (Pulse, CRM-731), id = the part of the CRM it was:
     * PRINT `{ module, recordId? }`. Filed under `changes.module`.
     */
    | 'PagePrint';

export type AuditAction =
    | 'CREATE'
    | 'UPDATE'
    | 'DELETE'
    /** A deleted record brought back. */
    | 'RESTORE'
    /** A change undone from the audit log (`revertsId` points at it). */
    | 'REVERT'
    | 'STATUS_CHANGE'
    | 'CONVERT'
    /** A lead or opportunity follow-up: the field diff plus a `followUp` block (lead.followUp.ts FollowUpSummary, opportunity.followUp.ts OpportunityFollowUpSummary). */
    | 'FOLLOW_UP'
    /** An email check changed an address's result on a record (email-verification/emailCheckAudit.ts). */
    | 'EMAIL_CHECK'
    /**
     * An invited colleague replied to an activity (diff of its attendees). Not an UPDATE: the update path can't set a
     * colleague's reply, so it isn't undoable.
     */
    | 'RSVP'
    /**
     * An activity's owner sent the calendar invitations that were held for them (Calendar Phase 2 P2-3c, D41):
     * `{ provider, privateCopy, guests }`, counts only. Not an UPDATE: the activity row doesn't change, and it can't
     * be undone (the invitations have been mailed).
     */
    | 'SEND_INVITES'
    | 'IMPORT'
    /**
     * "Undo this import" ended (DAT-04 PR D, entity `Import`, id = the import id): `{ entity, fileName, outcome, deleted,
     * reverted, partial, kept, already, failed, deleteChanged }`. The record changes are their own DELETE entries and
     * REVERT entries (pointing at the import's UPDATE entries), all under the undo's request id. NOTICE.
     */
    | 'IMPORT_UNDO'
    | 'LOGIN'
    | 'LOGIN_FAILED'
    | 'LOGOUT'
    /** A signed-in user was refused (403) by a role or record-access check. */
    | 'ACCESS_DENIED'
    | 'SET_DEFAULT'
    | 'DUPLICATE'
    /**
     * A PDF template's draft was published as its next version (CRM-366): `{ publishedVersionNo: { from, to },
     * document: { from, to } (digests), note? }`.
     */
    | 'PUBLISH'
    /** A PDF template's unpublished changes were thrown away (CRM-366): `{ draft: { from: digest, to: null } }`. */
    | 'DISCARD_DRAFT'
    | 'PDF_GENERATED'
    /** Entries of the audit log exported to a file. */
    | 'EXPORT'
    /** The ledger was checked for tampering ("Verify integrity"); CRITICAL when it failed. */
    | 'LEDGER_VERIFY'
    /** A user changed their own password (My Profile); `changes` holds only `passwordChangedAt`, never a password. */
    | 'PASSWORD_CHANGE'
    /**
     * Retired (temporary passwords are gone): an admin reset a user's password (Admin › Users); `changes` held only
     * `{ passwordChangeRequired: true, generated }`. Kept so older audit entries still type-check and read well.
     */
    | 'PASSWORD_RESET'
    /**
     * An admin emailed a user a one-time set-password link (Admin › Users: on add, "Resend invite", "Send password
     * reset link"): `{ purpose: 'invite' | 'reset', expiresAt, email: 'sent' | 'failed' | 'skipped' }`. Never the token.
     */
    | 'INVITE_SENT'
    /** A user set their password from an emailed link (`{ purpose, passwordChangedAt }`); never the password or token. */
    | 'PASSWORD_SET'
    /**
     * Too many wrong passwords locked the account (auth/accountLockout.ts): `{ ip, failedAttempts, lockMinutes,
     * lockedUntil }`. Recorded once per lock, by the wrong password that caused it.
     */
    | 'ACCOUNT_LOCKED'
    /** An admin ended a lock ("Unlock account", Admin › Users): `{ wasLocked, lockedUntil, failedAttempts }`. */
    | 'ACCOUNT_UNLOCKED'
    /** A user signed out one of their other sessions (`scope: 'one'`, `sessionId`) or all of them (`scope: 'others'`). */
    | 'SESSION_REVOKE'
    /** A person's company calendar started syncing (enrolled or re-enrolled by the admin-managed set-up, P2-2b). */
    | 'ENROL'
    /** A person's calendar sync stopped (excluded, left, email or provider changed, provider removed); events stay. */
    | 'STOP'
    /** P2-2 (retired): an employee connected their own calendar. Kept so older audit entries still type-check. */
    | 'CONNECT'
    /** P2-2 (retired): an employee's own calendar connection was ended. */
    | 'DISCONNECT'
    /**
     * An admin's "Test connection" acted as one person on their company calendar (P2-2b): `{ asUsername, ok, code,
     * userStep }`, never a token. SECURITY: the CRM signed in as someone else.
     */
    | 'TEST_AS_USER'
    /**
     * An admin signed in as a user (Admin › Users › Sign in as, SEC-11c) on `User:<that user>`, `changedBy` = the
     * admin: `{ asUsername, asUserId, sessionId, expiresAt }`. SECURITY, WARNING. What the admin then does is recorded
     * as the user (`changedBy`) with the admin in `impersonatorId` / `impersonatedBy`.
     */
    | 'IMPERSONATE_START'
    /**
     * The admin went back to their own account ("Return to your account", or Sign out while signed in as):
     * `{ asUsername, asUserId, sessionId, durationSeconds }`. SECURITY, NOTICE.
     */
    | 'IMPERSONATE_END'
    /** An admin deleted a person's logged emails (Calendar Phase 4 email logging): counts only. */
    | 'PURGE'
    /**
     * A mass update run ended (DAT-03, entity `MassAction`): what it did and its counts. The record changes are their
     * own UPDATE / DELETE entries (undoable / restorable one by one).
     */
    | 'MASS_ACTION'
    /**
     * A security alert rule fired (SEC-12, entity `SecurityAlert`): `{ rule, title, subjectKey, eventCount }`. SECURITY,
     * WARNING (CRITICAL for admin access granted); `changedBy` is the person whose action raised it, else `system`.
     */
    | 'SECURITY_ALERT'
    /** The virus scanner found a virus in an upload (refused) or a stored file (blocked), entity `VirusScan`. SECURITY, CRITICAL. */
    | 'VIRUS_FOUND'
    /** An admin acknowledged a security alert (`{ rule, title, status: { from, to } }`). SECURITY, NOTICE. */
    | 'SECURITY_ALERT_ACK'
    /** An admin resolved a security alert (`{ rule, title, status: { from, to }, note }`). SECURITY, NOTICE. */
    | 'SECURITY_ALERT_RESOLVE'
    /** Records marked "Not duplicates", or a value ignored, in the duplicate finder (DAT-02, entity `DuplicateDismissal`). NOTICE. */
    | 'DUPLICATE_DISMISS'
    /** A "Not duplicates" mark removed (DAT-02, entity `DuplicateDismissal`). NOTICE. */
    | 'DUPLICATE_UNDISMISS'
    /**
     * Another record of the module was merged into this one (DAT-02, record-merge/*; on the survivor): the survivor's
     * field diff plus `_merge: { mergeId, role: 'survivor', label, code, loser: { id, code, label }, counts, mode }`.
     * Undone by the merge's own undo (a REVERT with `revertsId` = this entry). NOTICE.
     */
    | 'MERGE'
    /**
     * This record was merged into another and hidden (DAT-02; on the loser): `_merge: { mergeId, role: 'loser', label,
     * code, survivor: { id, code, label } }`. Never restorable on its own (the merge's undo writes its RESTORE). NOTICE.
     */
    | 'MERGED_INTO'
    /** Something was looked at that may not go unnoticed: the activity of others in Pulse (entity `PulseView`). SECURITY, INFO. */
    | 'VIEW'
    /** The browser's Print window was opened on a page of the CRM (entity `PagePrint`). SECURITY, INFO. */
    | 'PRINT';

/** DATA = a CRM record changed; CONFIG = an admin setting changed; SECURITY = sign-ins and refused access. */
export type AuditCategory = 'DATA' | 'CONFIG' | 'SECURITY';
export type AuditSeverity = 'INFO' | 'NOTICE' | 'WARNING' | 'CRITICAL';

/** App area each entity belongs to: a CRM module key, or an admin area. */
const MODULE_BY_ENTITY: Record<AuditEntityType, string> = {
    Organization: 'organizations',
    Contact: 'contacts',
    Lead: 'leads',
    Opportunity: 'opportunities',
    SubOpportunity: 'opportunities',
    Quotation: 'quotations',
    Product: 'products',
    Ticket: 'tickets',
    Contract: 'contracts',
    DevelopmentProject: 'development-projects',
    Activity: 'activities',
    ActivitySeries: 'activities',
    RecordFile: 'files',
    Referral: 'referrals',
    User: 'users',
    Role: 'roles',
    SecurityGroup: 'security-groups',
    Import: 'imports',
    DropdownCategory: 'form-customization',
    DropdownOption: 'form-customization',
    FormField: 'form-customization',
    ModuleSetting: 'form-customization',
    Scorecard: 'list-scorecards',
    DrawerLayout: 'form-customization',
    DrawerPiece: 'form-customization',
    PdfTemplate: 'pdf-templates',
    PdfAsset: 'pdf-templates',
    PdfSavedItem: 'pdf-templates',
    DocumentSeries: 'document-series',
    CompanyFormats: 'company-formats',
    CompanySettings: 'company-settings',
    Company: 'company-settings',
    Holiday: 'holidays',
    ImportMapping: 'imports',
    ExportFieldSet: 'exports',
    AssignmentRule: 'auto-assignment',
    WorkflowRule: 'workflows',
    ApprovalProcess: 'approvals',
    ApprovalRequest: 'approvals',
    SlaPolicy: 'sla-policies',
    ReportSchedule: 'report-schedules',
    City: 'cities',
    IntegrationProvider: 'admin-integrations',
    Connector: 'admin-integrations',
    EmailSettings: 'admin-email',
    EmailTemplate: 'admin-email',
    CalendarConnection: 'calendar',
    CalendarSyncUser: 'admin-integrations',
    BookingLink: 'booking-links',
    WebForm: 'web-forms',
    JobQueue: 'jobs',
    LoggedEmailMailbox: 'admin-integrations',
    Setting: 'admin-settings',
    AuditExport: 'audit-log',
    AuditLedger: 'audit-log',
    MassAction: 'mass-update',
    // A list export is filed under the module it exported (`changes.module`, moduleFor); this is the fallback.
    ListExport: 'exports',
    SecurityAlert: 'audit-log',
    VirusScan: 'audit-log',
    SystemHealthWarning: 'system-health',
    RestoreDrill: 'system-health',
    SystemMaintenance: 'system-health',
    // Filed under the module its records belong to (`changes.module`, moduleFor); this is the fallback.
    DuplicateDismissal: 'duplicates',
    PulseView: 'pulse',
    // Filed under the module whose page it was (`changes.module`, moduleFor); this is the fallback.
    PagePrint: 'pulse',
};

const CONFIG_ENTITIES: ReadonlySet<AuditEntityType> = new Set([
    'Role',
    'SecurityGroup',
    'DropdownCategory',
    'DropdownOption',
    'FormField',
    'ModuleSetting',
    'Scorecard',
    'DrawerLayout',
    'DrawerPiece',
    'PdfTemplate',
    'PdfAsset',
    'PdfSavedItem',
    'DocumentSeries',
    'CompanyFormats',
    'CompanySettings',
    'Company',
    'Holiday',
    'ImportMapping',
    'ExportFieldSet',
    'AssignmentRule',
    'WorkflowRule',
    'ApprovalProcess',
    'ApprovalRequest',
    'SlaPolicy',
    'ReportSchedule',
    'City',
    'IntegrationProvider',
    'Connector',
    'WebForm',
    'EmailSettings',
    'EmailTemplate',
    'CalendarSyncUser',
    'LoggedEmailMailbox',
    'Setting',
    // Admin › System Health (DAT-07 / DAT-08): operations work, not CRM data.
    'SystemHealthWarning',
    'RestoreDrill',
    // Admin › System Health › Diagnostics (SYS-03): Clear caches, the diagnostic bundle.
    'SystemMaintenance',
    // Admin › Jobs Monitor (SYS-02): pausing a queue, retrying or removing a job.
    'JobQueue',
]);

const SECURITY_ACTIONS: ReadonlySet<AuditAction> = new Set([
    'LOGIN',
    'LOGIN_FAILED',
    'LOGOUT',
    'ACCESS_DENIED',
    'EXPORT',
    'LEDGER_VERIFY',
    'PASSWORD_CHANGE',
    'PASSWORD_RESET',
    'INVITE_SENT',
    'PASSWORD_SET',
    'ACCOUNT_LOCKED',
    'ACCOUNT_UNLOCKED',
    'SESSION_REVOKE',
    'ENROL',
    'STOP',
    'CONNECT',
    'DISCONNECT',
    'TEST_AS_USER',
    'IMPERSONATE_START',
    'IMPERSONATE_END',
    'SECURITY_ALERT',
    'SECURITY_ALERT_ACK',
    'SECURITY_ALERT_RESOLVE',
    'VIRUS_FOUND',
    'VIEW',
    'PRINT',
]);

/** Actions whose `changes` are a `{ field: { from, to } }` diff. */
const DIFF_ACTIONS: ReadonlySet<AuditAction> = new Set(['UPDATE', 'STATUS_CHANGE', 'FOLLOW_UP', 'CONVERT', 'REVERT', 'EMAIL_CHECK', 'RSVP', 'MERGE']);

/**
 * Keys inside a diff that describe the entry rather than a changed field (`_duplicatesAcknowledged`: the possible
 * duplicates a save went ahead with, DAT-01; `_merge`: the record merge a MERGE / MERGED_INTO / its undo belongs to, DAT-02).
 */
const NON_FIELD_KEYS = new Set(['_meta', 'followUp', '_duplicatesAcknowledged', '_merge']);

const asObject = (value: unknown): Record<string, unknown> | undefined =>
    value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;

export function moduleFor(entityType: AuditEntityType, changes?: unknown): string {
    // An import belongs to the module it filled (`leads`, `contacts` …), a mass update to the module it changed, a list
    // export to the module it exported, a printed page to the module it was of.
    if (entityType === 'ListExport' || entityType === 'DuplicateDismissal' || entityType === 'PagePrint') {
        const module = asObject(changes)?.module;
        if (typeof module === 'string' && module) return module;
    }
    if (entityType === 'Import' || entityType === 'RecordFile' || entityType === 'MassAction') {
        const entity = asObject(changes)?.entity;
        // A leaver record transfer (several modules) is Admin › Users work.
        if (entity === 'leaver') return MODULE_BY_ENTITY.User;
        if (typeof entity === 'string' && entity) return entity;
    }
    return MODULE_BY_ENTITY[entityType] ?? entityType.toLowerCase();
}

export function categoryFor(entityType: AuditEntityType, action: AuditAction): AuditCategory {
    if (SECURITY_ACTIONS.has(action)) return 'SECURITY';
    return CONFIG_ENTITIES.has(entityType) ? 'CONFIG' : 'DATA';
}

/**
 * INFO: everyday creates, edits, sign-ins. NOTICE: deletes, restores, undo, conversions, imports (and their undo), mass updates, "Not
 * duplicates" marks and record merges (DAT-02), any admin setting,
 * password changes, set-password links sent and used, and sessions signed out from My Profile.
 * WARNING: failed sign-ins, accounts locked by wrong passwords, refused access, an admin signing in as someone else, and a
 * security alert raised (SEC-12; the alert for admin access granted is written CRITICAL by its caller).
 * Unlocks, returning from "Sign in as" and handling a security alert are NOTICE. CRITICAL is reserved for integrity alarms
 * and admin access granted.
 */
export function severityFor(action: AuditAction, category: AuditCategory): AuditSeverity {
    if (action === 'VIRUS_FOUND') return 'CRITICAL';
    if (action === 'LOGIN_FAILED' || action === 'ACCESS_DENIED' || action === 'ACCOUNT_LOCKED' || action === 'IMPERSONATE_START' || action === 'SECURITY_ALERT') return 'WARNING';
    if (['DELETE', 'RESTORE', 'REVERT', 'CONVERT', 'IMPORT', 'IMPORT_UNDO', 'EXPORT', 'PASSWORD_CHANGE', 'PASSWORD_RESET', 'INVITE_SENT', 'PASSWORD_SET', 'ACCOUNT_UNLOCKED', 'SESSION_REVOKE', 'ENROL', 'STOP', 'CONNECT', 'DISCONNECT', 'TEST_AS_USER', 'IMPERSONATE_END', 'PURGE', 'MASS_ACTION', 'SECURITY_ALERT_ACK', 'SECURITY_ALERT_RESOLVE', 'DUPLICATE_DISMISS', 'DUPLICATE_UNDISMISS', 'MERGE', 'MERGED_INTO'].includes(action) || category === 'CONFIG') {
        return 'NOTICE';
    }
    return 'INFO';
}

/**
 * A `{ from, to }` pair. JSON drops an `undefined` side, so a value that was added (or removed) arrives as `{ to }`
 * (or `{ from }`): any object holding only these keys is one. Same rule as `isDiff` in modules/audit/audit.format.ts.
 */
const isDiffValue = (value: unknown): boolean => {
    const object = asObject(value);
    if (!object) return false;
    const keys = Object.keys(object);
    return keys.length > 0 && keys.length <= 2 && keys.every((key) => key === 'from' || key === 'to');
};

/** `|status|assignedTo|` for a diff (in the diff's own order), null for every other action. Max 1,000 chars. */
export function changedFieldsOf(action: AuditAction, changes: unknown): string | null {
    if (!DIFF_ACTIONS.has(action)) return null;
    const object = asObject(changes);
    if (!object) return null;
    const fields = Object.keys(object).filter((key) => !NON_FIELD_KEYS.has(key) && isDiffValue(object[key]));
    if (fields.length === 0) return null;
    let joined = '|';
    for (const field of fields) {
        if (joined.length + field.length + 1 > 1000) break;
        joined += `${field}|`;
    }
    return joined.length > 1 ? joined : null;
}

/**
 * Keys whose values are never written to the audit log, at any depth: a whole-key list (any case, snake_case token
 * keys included) plus a case-sensitive camelCase suffix rule, so `clientSecret`, `webhookSecret`, `accessTokenEnc`
 * and the like are caught without a substring rule (which would hide admin custom fields such as `hotProspect`,
 * "otp" inside) and without listing `code` (which would hide record codes such as LD-0012 in every diff).
 */
const SENSITIVE_KEY_EXACT =
    /^(password|passwordHash|newPassword|currentPassword|token|accessToken|refreshToken|idToken|secret|secrets|secretsEnc|clientSecret|webhookSecret|apiKey|otp|codeVerifier|syncCursor|access_token|refresh_token|id_token|client_secret|code_verifier|serviceAccountKey|privateKey|private_key|assertion)$/i;
const SENSITIVE_KEY_SUFFIX = /(Secret|Secrets|Token|Password)(Enc)?$/;
export const isSensitiveKey = (key: string): boolean => SENSITIVE_KEY_EXACT.test(key) || SENSITIVE_KEY_SUFFIX.test(key);
export const REDACTED = '[redacted]';

/** Copy of `value` with sensitive keys replaced by `[redacted]` (diff `{ from, to }` pairs included). */
export function redact<T>(value: T, depth = 0): T {
    if (depth > 8 || value === null || typeof value !== 'object') return value;
    if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1)) as T;
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
        out[key] = isSensitiveKey(key) ? REDACTED : redact(item, depth + 1);
    }
    return out as T;
}

/** Display name of a module key (`form-customization` → `Form Customization`), as used in entry labels. */
export function moduleTitle(key: string | undefined | null): string | undefined {
    if (!key) return undefined;
    if (key === 'shared') return 'Shared';
    return key
        .split('-')
        .filter(Boolean)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join(' ');
}

/** Names of the providers on Admin › Integrations (integration.constants.ts has the same list). */
const INTEGRATION_PROVIDER_LABELS: Record<string, string> = { google: 'Google Workspace', microsoft: 'Microsoft 365', zoom: 'Zoom' };
/** Hub connectors (modules/integrations/connector.catalog.ts HUB_CONNECTORS). */
const CONNECTOR_LABELS: Record<string, string> = { quickemailverification: 'QuickEmailVerification', indiamart: 'IndiaMART' };

const text = (value: unknown): string | undefined => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const joinLabel = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(' › ') || undefined;

/** A string field of the snapshot, or the new value of a `{ from, to }` diff of it. */
function snapshotValue(changes: Record<string, unknown>, key: string): string | undefined {
    const value = changes[key];
    if (value && typeof value === 'object' && 'to' in value) return text((value as { to: unknown }).to);
    return text(value);
}

/** Label from the entry itself: the record snapshot, `_meta` labels (Form Customization), or the id for settings. */
export function labelFromChanges(entityType: AuditEntityType, entityId: string, changes: unknown): string | undefined {
    const c = (changes && typeof changes === 'object' && !Array.isArray(changes) ? changes : {}) as Record<string, unknown>;
    const meta = (c._meta && typeof c._meta === 'object' ? c._meta : {}) as Record<string, unknown>;
    const pick = (...keys: string[]) => keys.map((key) => snapshotValue(c, key)).find(Boolean);
    // A record merge entry (DAT-02) carries the record's own label in `_merge` (its diff may not hold the name).
    const merge = (c._merge && typeof c._merge === 'object' ? c._merge : {}) as Record<string, unknown>;
    switch (entityType) {
        case 'Organization':
            return pick('organizationName') ?? text(merge.label);
        case 'Contact':
        case 'Lead':
            return pick('name') ?? text(merge.label);
        case 'Referral':
            return pick('name');
        case 'Opportunity':
            return pick('organizationName');
        case 'SubOpportunity':
            return pick('subOpportunityCode', 'invoiceNo');
        case 'Quotation':
            return pick('organizationName', 'contact');
        case 'Ticket':
            return pick('ticketSubject', 'organizationName');
        case 'Contract':
            return pick('contractTitle', 'organizationName');
        case 'DevelopmentProject':
            return pick('organizationName', 'contact');
        case 'Activity':
        case 'ActivitySeries':
            return pick('subject');
        case 'Product':
            return pick('productName');
        case 'City':
            return pick('cityName');
        case 'DropdownCategory':
            return text(meta.categoryLabel) ?? pick('label');
        case 'DropdownOption':
            return joinLabel(text(meta.categoryLabel), text(meta.optionLabel) ?? pick('label'));
        case 'FormField': {
            // A field ("Leads › Phone 3"), or the whole form for reorder / reset entries (entityId = module key).
            const module = moduleTitle(text(meta.module) ?? entityId);
            const field = text(meta.fieldLabel) ?? pick('label');
            return field ? joinLabel(module, field) : module && `${module} form`;
        }
        case 'Scorecard':
            return `${moduleTitle(entityId) ?? entityId} scorecard`;
        case 'DrawerLayout':
            return `${moduleTitle(entityId) ?? entityId} drawer layout`;
        case 'DrawerPiece':
            return joinLabel('Drawer pieces', pick('name'));
        case 'ModuleSetting':
            return entityId;
        case 'DocumentSeries':
            return 'Document Series';
        case 'CompanyFormats':
            return 'Company Formats';
        case 'Setting':
            return text(meta.label) ?? entityId;
        case 'CompanySettings':
            return 'Company Details';
        case 'Company':
            return pick('companyName') ?? 'Company';
        case 'Holiday':
            return pick('occasion');
        case 'ImportMapping':
        case 'ExportFieldSet':
        case 'AssignmentRule':
        case 'WorkflowRule':
        case 'ApprovalProcess':
        case 'SlaPolicy':
        case 'ReportSchedule':
            return pick('name');
        case 'ApprovalRequest':
            return pick('recordLabel');
        case 'IntegrationProvider':
            return INTEGRATION_PROVIDER_LABELS[entityId] ?? entityId;
        case 'Connector':
            return CONNECTOR_LABELS[entityId] ?? entityId;
        case 'EmailSettings':
            return 'Outbound Email';
        case 'EmailTemplate':
            return pick('name') ?? entityId;
        case 'CalendarConnection':
            return pick('accountEmail');
        case 'CalendarSyncUser':
        case 'LoggedEmailMailbox':
            return pick('username') ?? entityId;
        case 'BookingLink':
            return pick('title');
        case 'WebForm':
            return pick('name');
        case 'JobQueue':
        case 'SystemMaintenance':
            return text(meta.label) ?? entityId;
        case 'Import':
        case 'RecordFile':
        case 'PdfAsset':
        case 'AuditExport':
            return pick('fileName');
        case 'MassAction':
            return pick('summary');
        case 'ListExport':
            return `${moduleTitle(text(c.module) ?? entityId) ?? entityId} list export`;
        case 'SecurityAlert':
        case 'SystemHealthWarning':
            return pick('title');
        case 'VirusScan':
            return pick('fileName') ?? entityId;
        case 'PagePrint':
            return `${moduleTitle(text(c.module) ?? entityId) ?? entityId} page`;
        case 'PulseView':
            return pick('name') ?? 'Several people';
        case 'RestoreDrill': {
            const day = text(c.performedOn);
            const result = text(c.result);
            return day ? `Restore drill ${day}${result ? ` (${result})` : ''}` : 'Restore drill';
        }
        default:
            return pick('name', 'label');
    }
}
