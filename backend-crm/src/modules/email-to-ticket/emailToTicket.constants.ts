/**
 * Fixed vocabulary and limits of email to ticket (SVC-02, Jira CRM-439; docs/system-design.md §8.47). Pure. Mirrored by
 * frontend-crm/src/types/ticketEmail.types.ts.
 */

/** Job (and scheduler) on the calendar sync queue that reads every due support mailbox. */
export const HELPDESK_MAIL_JOB = 'helpdesk-mail';
/** Ticks every 2 minutes, day and night; outside the calendar sync hours only the half-hour ticks read (NIGHT_POLL_MINUTES). */
export const HELPDESK_MAIL_PATTERN = '*/2 * * * *';
/** A mailbox is read again this long after its last run finished (at once when the run stopped at its limit). */
export const MAILBOX_POLL_MS = 2 * 60_000;
/** Outside the calendar sync hours the job reads the mailboxes only every 30 minutes (the database may rest overnight). */
export const NIGHT_POLL_MINUTES = 30;
/** Messages handled by one run of one mailbox; the cursor is saved where it stopped. */
export const MESSAGES_PER_RUN = 50;
/** Mailboxes one job reads (one after another). */
export const MAILBOXES_PER_JOB = 10;
/** A run holds its mailbox this long. */
export const MAILBOX_LEASE_MS = 10 * 60_000;

/** `HelpdeskMailbox.status`. */
export const MAILBOX_STATUSES = ['idle', 'ok', 'error'] as const;
export type HelpdeskMailboxStatus = (typeof MAILBOX_STATUSES)[number];

/** `TicketEmail.direction`. */
export const TICKET_EMAIL_DIRECTIONS = ['in', 'out'] as const;
export type TicketEmailDirection = (typeof TICKET_EMAIL_DIRECTIONS)[number];

/** `TicketEmail.kind`: opened the ticket, a reply, a reply that reopened a resolved ticket, the acknowledgement sent back. */
export const TICKET_EMAIL_KINDS = ['opened', 'reply', 'reopened', 'acknowledgement'] as const;
export type TicketEmailKind = (typeof TICKET_EMAIL_KINDS)[number];

/** `TicketEmailAttachment.skipped`: why a file of an email wasn't kept. */
export const ATTACHMENT_SKIP_REASONS = ['too_large', 'too_many', 'blocked_type', 'infected', 'not_scanned', 'unreadable'] as const;
export type AttachmentSkipReason = (typeof ATTACHMENT_SKIP_REASONS)[number];

/**
 * Why a message of the mailbox opened no ticket and joined none (run counts and logs; never stored). `failed`: the
 * ticket couldn't be saved (e.g. the team was archived meanwhile); the message is logged and left.
 */
export const MESSAGE_SKIP_REASONS = ['sent', 'draft', 'spam', 'before_start', 'no_sender', 'own_address', 'automated', 'duplicate', 'rate_limited', 'deleted', 'failed'] as const;
export type MessageSkipReason = (typeof MESSAGE_SKIP_REASONS)[number];

/** Attachments kept per email (the rest are listed as `too_many`). */
export const MAX_ATTACHMENTS = 10;
/** One attachment's size. */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
/** All kept attachments of one email together. */
export const MAX_EMAIL_ATTACHMENT_BYTES = 25 * 1024 * 1024;
/** File types never kept (programs and scripts a click would run). Lower-case extensions. */
export const BLOCKED_EXTENSIONS: ReadonlySet<string> = new Set([
    'exe',
    'com',
    'bat',
    'cmd',
    'msi',
    'msp',
    'scr',
    'pif',
    'cpl',
    'dll',
    'sys',
    'jar',
    'js',
    'jse',
    'vbs',
    'vbe',
    'wsf',
    'wsh',
    'ps1',
    'psm1',
    'hta',
    'lnk',
    'reg',
    'iso',
    'img',
    'vhd',
    'vhdx',
    'appx',
    'msix',
    'sh',
    'apk',
]);

/**
 * New tickets one sender address may open in an hour, across every team. More mail from it is skipped: an
 * auto-responder that ignores the standard headers can't flood the queues (or ping-pong with the acknowledgement).
 */
export const NEW_TICKETS_PER_SENDER_PER_HOUR = 5;

/** A new email ticket's Due Date: this many business minutes (one working day) after the email arrived. */
export const DUE_BUSINESS_MINUTES = 8 * 60;
/** Ticket Source of email tickets. */
export const EMAIL_TICKET_SOURCE = 'Email';
/** The status a customer's reply moves a Resolved ticket back to (a system option of Ticket Status). */
export const REOPEN_STATUS = 'New';
/** A reply to a ticket in this status opens a new ticket instead (a system option of Ticket Status). */
export const FINAL_STATUS = 'Closed';

/** Column limits. */
export const SUBJECT_MAX = 300;
export const NAME_MAX = 200;
export const RECIPIENTS_KEPT = 25;
export const RECIPIENTS_JSON_MAX = 4000;
export const THREAD_ID_MAX = 200;
export const FILE_NAME_MAX = 200;
export const MIME_TYPE_MAX = 100;

/** Run limits of the ticket email list (`GET /api/tickets/:id/emails`). */
export const TICKET_EMAILS_MAX = 200;

/**
 * A support mailbox row as it starts (the switch turned on, or the address changed): mail from `now` on, no cursor,
 * counts at zero. Pure.
 */
export function freshMailboxRow(mailbox: string, now: Date) {
    return {
        mailbox,
        startedAt: now,
        provider: null,
        cursorJson: null,
        status: 'idle',
        lastErrorCode: null,
        lastErrorMessage: null,
        consecutiveFailures: 0,
        lastRunAt: null,
        lastSuccessAt: null,
        nextRunAt: null,
        leaseId: null,
        leaseUntil: null,
        ticketsOpened: 0,
        repliesAdded: 0,
        skipped: 0,
    };
}
/** Notification entity module of a mailbox problem: opens Admin › Service setup › Helpdesk Teams. */
export const HELPDESK_TEAMS_ENTITY_MODULE = 'helpdesk-teams';
export const HELPDESK_TEAMS_PAGE = '/admin/helpdesk-teams';
