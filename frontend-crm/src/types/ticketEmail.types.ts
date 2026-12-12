/**
 * A ticket's emails (SVC-02 email to ticket): what its team's support mailbox received and the acknowledgements sent.
 * Mirrors backend-crm/src/modules/email-to-ticket/emailToTicket.service.ts and emailToTicket.constants.ts.
 */
import type { RecordEmailStatus } from './customerEmail.types';

export type TicketEmailDirection = 'in' | 'out';
export type TicketEmailKind = 'opened' | 'reply' | 'reopened' | 'acknowledgement';
export type TicketAttachmentSkipReason = 'too_large' | 'too_many' | 'blocked_type' | 'infected' | 'not_scanned' | 'unreadable';

export interface TicketEmailAddress {
    email: string;
    name?: string;
}

export interface TicketEmailAttachment {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    /** `/api/files/<id>` of a kept file; null when it wasn't kept (`skipped` says why). */
    url: string | null;
    skipped: TicketAttachmentSkipReason | null;
}

export interface TicketEmail {
    id: string;
    direction: TicketEmailDirection;
    kind: TicketEmailKind;
    fromEmail: string;
    fromName: string | null;
    to: TicketEmailAddress[];
    cc: TicketEmailAddress[];
    subject: string;
    /** Plain text: the new part of the message (quoted history left out). */
    body: string;
    sentAt: string;
    attachments: TicketEmailAttachment[];
    /** A sent acknowledgement's status (null for received emails). */
    status: RecordEmailStatus | null;
}
