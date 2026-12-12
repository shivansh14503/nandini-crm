import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { toRecordFileDto } from '../files/recordFile.dto.js';
import { assertTicketAccess } from '../helpdesk-teams/helpdeskTeam.access.js';
import { TICKET_EMAILS_MAX, type TicketEmailDirection, type TicketEmailKind } from './emailToTicket.constants.js';

/** A ticket's emails as `GET /api/tickets/:id/emails` returns them (SVC-02). */

export interface TicketEmailAddressDto {
    email: string;
    name?: string;
}

export interface TicketEmailAttachmentDto {
    id: string;
    fileName: string;
    mimeType: string;
    sizeBytes: number;
    /** `/api/files/<id>` of a kept file; null when it wasn't kept (`skipped` says why). */
    url: string | null;
    skipped: string | null;
}

export interface TicketEmailDto {
    id: string;
    direction: TicketEmailDirection;
    kind: TicketEmailKind;
    fromEmail: string;
    fromName: string | null;
    to: TicketEmailAddressDto[];
    cc: TicketEmailAddressDto[];
    subject: string;
    body: string;
    sentAt: string;
    attachments: TicketEmailAttachmentDto[];
    /** The acknowledgement's send status from the email log (null for received emails, or once the log row is gone). */
    status: string | null;
}

const parseAddresses = (json: string): TicketEmailAddressDto[] => {
    try {
        const list = JSON.parse(json) as unknown;
        return Array.isArray(list) ? list.filter((a): a is TicketEmailAddressDto => typeof a === 'object' && a !== null && typeof (a as { email?: unknown }).email === 'string') : [];
    } catch {
        return [];
    }
};

export const ticketEmailService = {
    /** The ticket's emails, oldest first (at most 200), for anyone who may open the ticket. */
    async list(ticketId: string, user: AuthUser): Promise<TicketEmailDto[]> {
        const ticket = await prisma.ticket.findFirst({ where: { id: ticketId, isDeleted: false }, select: { assignedTo: true, createdBy: true, teamId: true } });
        if (!ticket) throw HttpError.notFound('Ticket not found');
        assertTicketAccess(user, ticket, 'view');
        const rows = await prisma.ticketEmail.findMany({
            where: { ticketId },
            orderBy: [{ sentAt: 'asc' }, { createdAt: 'asc' }],
            take: TICKET_EMAILS_MAX,
            include: { attachments: { orderBy: { fileName: 'asc' } } },
        });
        const logIds = rows.flatMap((r) => (r.emailLogId ? [r.emailLogId] : []));
        const logs = logIds.length ? await prisma.emailLog.findMany({ where: { id: { in: logIds } }, select: { id: true, status: true } }) : [];
        const status = new Map(logs.map((l) => [l.id, l.status]));
        return rows.map((row) => ({
            id: row.id,
            direction: row.direction as TicketEmailDirection,
            kind: row.kind as TicketEmailKind,
            fromEmail: row.fromEmail,
            fromName: row.fromName,
            to: parseAddresses(row.toJson),
            cc: parseAddresses(row.ccJson),
            subject: row.subject,
            body: row.body,
            sentAt: row.sentAt.toISOString(),
            attachments: row.attachments.map((a) => ({
                id: a.id,
                fileName: a.fileName,
                mimeType: a.mimeType,
                sizeBytes: a.sizeBytes,
                url: a.fileId ? toRecordFileDto({ id: a.fileId, fileName: a.fileName, mimeType: a.mimeType, sizeBytes: a.sizeBytes }).url : null,
                skipped: a.skipped,
            })),
            status: row.emailLogId ? (status.get(row.emailLogId) ?? null) : null,
        }));
    },
};
