import type { Queue } from 'bullmq';
import {
    auditExportQueue,
    auditLedgerQueue,
    auditQueue,
    calendarSyncQueue,
    importQueue,
    importUndoQueue,
    leadRatingQueue,
    mailQueue,
    massActionQueue,
    QUEUE_NAMES,
    recordEventsQueue,
    recordMergeQueue,
    remindersQueue,
    scheduledReportsQueue,
} from '../../jobs/queues.js';

/** A queue key of src/jobs/queues.ts (`import`, `mail`, …): the id Admin › Jobs Monitor uses in its URLs. */
export type JobQueueKey = keyof typeof QUEUE_NAMES;

export interface JobQueueEntry {
    label: string;
    description: string;
    queue: () => Queue;
}

/**
 * Every background queue as Admin › Jobs Monitor shows it (SYS-02), in page order. Typed by QUEUE_NAMES, so a new
 * queue doesn't compile until it has an entry here.
 */
export const JOB_QUEUES: Readonly<Record<JobQueueKey, JobQueueEntry>> = {
    recordEvents: {
        label: 'Record events',
        description: 'Hands record changes to the workflow rules every 10 seconds, runs the date rules every 15 minutes, and deletes old events each night.',
        queue: recordEventsQueue,
    },
    reminders: {
        label: 'Reminders & notifications',
        description: 'Activity reminders, the business-hours sweep and the nightly clean-up of the bell.',
        queue: remindersQueue,
    },
    mail: {
        label: 'Email',
        description: 'Queued emails (sent every minute) and the morning summary.',
        queue: mailQueue,
    },
    scheduledReports: {
        label: 'Scheduled reports',
        description: 'Every 15 minutes, emails the reports and dashboards whose send time has come.',
        queue: scheduledReportsQueue,
    },
    calendarSync: {
        label: 'Calendar sync',
        description: 'Pushes and pulls of company calendars, their checks, email logging, and the helpdesk support mailboxes (email to ticket).',
        queue: calendarSyncQueue,
    },
    import: {
        label: 'Imports',
        description: 'Spreadsheet imports from Admin › Data › Import. Run once each: a retry would create rows twice.',
        queue: importQueue,
    },
    importUndo: {
        label: 'Import undo',
        description: '"Undo this import" runs, one at a time.',
        queue: importUndoQueue,
    },
    massAction: {
        label: 'Mass updates',
        description: 'Admin › Data › Mass Update runs and leaver record transfers.',
        queue: massActionQueue,
    },
    recordMerge: {
        label: 'Record merges',
        description: 'Merges too large to finish inside the request, and their undo.',
        queue: recordMergeQueue,
    },
    leadRating: {
        label: 'Lead Rating ageing',
        description: 'Lowers the rating of leads left untouched, every night.',
        queue: leadRatingQueue,
    },
    audit: {
        label: 'Audit log writes',
        description: 'Writes audit log entries outside the request.',
        queue: auditQueue,
    },
    auditExport: {
        label: 'Audit log exports',
        description: 'Exports started on Admin › Audit Log.',
        queue: auditExportQueue,
    },
    auditLedger: {
        label: 'Audit ledger',
        description: 'The nightly digest of the audit log and "Verify integrity" runs.',
        queue: auditLedgerQueue,
    },
};

export const JOB_QUEUE_KEYS = Object.keys(JOB_QUEUES) as JobQueueKey[];

export const isJobQueueKey = (value: string): value is JobQueueKey => Object.hasOwn(JOB_QUEUES, value);
