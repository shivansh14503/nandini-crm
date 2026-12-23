import { createHash, randomUUID } from 'node:crypto';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { fileAad, fileCipher } from '../../services/fileCipher.js';
import type { AuthUser } from '../../types/user.types.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { applyTicketSla } from '../sla/sla.engine.js';
import { lockRecords, runInTransaction } from '../shared/transactions.js';
import { TICKET_INCLUDE, toTicketDto } from '../tickets/ticket.mapper.js';
import { createTicketRecord } from '../tickets/ticket.service.js';
import { TICKET_CLOSED_STATUSES, type TicketInput } from '../tickets/ticket.validator.js';
import { inSaveRule } from '../workflows/workflow.inSave.js';
import { FINAL_STATUS, freshMailboxRow, REOPEN_STATUS, type AttachmentSkipReason, type HelpdeskMailboxStatus, type TicketEmailKind } from './emailToTicket.constants.js';

/**
 * The database side of email to ticket (SVC-02): mailbox rows and their lease, the lookups a message needs, and the
 * writes of a new email ticket, a reply and an acknowledgement (each one transaction; one that opens or reopens a ticket
 * drops the tickets' caches, as a save in the CRM does). Behind an interface so the engine's tests run on an in-memory
 * double (emailToTicket.engine.test.ts).
 */

/** A team whose support mailbox is read, with where its reading stands. */
export interface MailboxTarget {
    teamId: number;
    teamName: string;
    /** The team's email (lower-cased). */
    mailbox: string;
    acknowledge: boolean;
    row: MailboxRow;
}

export interface MailboxRow {
    provider: string | null;
    mailbox: string;
    startedAt: Date;
    cursorJson: string | null;
    status: string;
    consecutiveFailures: number;
    lastRunAt: Date | null;
    lastSuccessAt: Date | null;
}

export interface MailboxRunUpdate {
    provider?: string;
    cursorJson?: string | null;
    status?: HelpdeskMailboxStatus;
    lastErrorCode?: string | null;
    lastErrorMessage?: string | null;
    consecutiveFailures?: number;
    lastRunAt: Date;
    lastSuccessAt?: Date;
    nextRunAt?: Date;
    opened?: number;
    replies?: number;
    skipped?: number;
}

/** A live ticket a message names (the engine decides whether it joins it: a Closed one gets a new ticket instead). */
export interface TicketFacts {
    id: string;
    ticketNumber: string;
    ticketStatus: string;
    assignedTo: string;
    teamId: number | null;
    ticketSubject: string | null;
}

export interface ContactFacts {
    id: string;
    name: string;
    organizationName: string;
    mobile: string;
}

/** One received email as it is stored. */
export interface IncomingEmail {
    teamId: number;
    fromEmail: string;
    fromName: string | null;
    toJson: string;
    ccJson: string;
    subject: string;
    body: string;
    sentAt: Date;
    messageIdHash: string | null;
    internetIdHash: string | null;
    providerKey: string;
    providerThreadId: string | null;
}

/** A file of the email, sealed and scanned (`kept`), or why it wasn't kept. */
export type IncomingAttachment =
    | {
          kept: true;
          fileName: string;
          mimeType: string;
          data: Buffer;
          scanStatus: string;
      }
    | {
          kept: false;
          fileName: string;
          mimeType: string;
          sizeBytes: number;
          reason: AttachmentSkipReason;
      };

export interface OpenedTicket {
    id: string;
    ticketNumber: string;
    assignedTo: string;
    emailId: string;
}

export interface TicketMailStore {
    /** Teams whose switch is on with an address, whose mailbox is due and free, longest-waiting first. */
    dueMailboxes(now: Date, limit: number): Promise<MailboxTarget[]>;
    /** Takes the mailbox for one run; false when another run holds it. */
    claimLease(teamId: number, leaseId: string, now: Date, until: Date): Promise<boolean>;
    finishRun(teamId: number, leaseId: string, update: MailboxRunUpdate): Promise<void>;
    /** Every helpdesk team address (mail from them never opens a ticket). */
    teamAddresses(): Promise<Set<string>>;
    /** Already stored: the same Message-ID (any team) or the same mailbox message. */
    isStored(messageIdHash: string | null, providerKey: string): Promise<boolean>;
    ticketByNumbers(numbers: readonly string[]): Promise<TicketFacts | null>;
    ticketByThread(teamId: number, providerThreadId: string): Promise<TicketFacts | null>;
    ticketByReferences(hashes: readonly string[]): Promise<TicketFacts | null>;
    /** Tickets this address opened by email since `since` (every team). */
    openedSince(fromEmail: string, since: Date): Promise<number>;
    /** The live contact holding this address (the most recently updated). */
    contactFor(email: string): Promise<ContactFacts | null>;
    /** Opens the ticket with its first email. Null when another run stored the same message first. */
    saveOpened(input: TicketInput, email: IncomingEmail, attachments: readonly IncomingAttachment[], actor: AuthUser): Promise<OpenedTicket | null>;
    /** Adds a reply; a Resolved ticket goes back to New. Null when the ticket was deleted or closed meanwhile. */
    saveReply(ticketId: string, email: IncomingEmail, attachments: readonly IncomingAttachment[], actor: AuthUser): Promise<{ emailId: string; reopened: boolean; assignedTo: string } | null>;
    saveAcknowledgement(ticketId: string, email: Omit<IncomingEmail, 'messageIdHash' | 'internetIdHash' | 'providerKey' | 'providerThreadId'>, emailLogId: string | null): Promise<void>;
    /** Who hears about a team's new email ticket: its lead and its active members. */
    teamPeople(teamId: number): Promise<string[]>;
}

/** `<teamId>:<sha256 of the provider's message id>` (fits the column whatever the provider's id length). Pure. */
export const providerKeyOf = (teamId: number, providerMessageId: string): string => `${teamId}:${createHash('sha256').update(providerMessageId).digest('hex').slice(0, 64)}`;

const TICKET_FACTS = {
    id: true,
    ticketNumber: true,
    ticketStatus: true,
    assignedTo: true,
    teamId: true,
    ticketSubject: true,
} as const;
const MAILBOX_ROW = {
    provider: true,
    mailbox: true,
    startedAt: true,
    cursorJson: true,
    status: true,
    consecutiveFailures: true,
    lastRunAt: true,
    lastSuccessAt: true,
    leaseUntil: true,
    nextRunAt: true,
} as const;

/** Writes one received email and its files (inside the caller's transaction). */
async function insertEmail(tx: TransactionClient, ticketId: string, kind: TicketEmailKind, email: IncomingEmail, attachments: readonly IncomingAttachment[], actor: AuthUser): Promise<string> {
    const row = await tx.ticketEmail.create({
        data: { ticketId, direction: 'in', kind, ...email },
        select: { id: true },
    });
    for (const file of attachments) {
        let fileId: string | null = null;
        if (file.kept) {
            fileId = randomUUID();
            const sealed = fileCipher.seal(file.data, fileAad('RecordFile', fileId));
            await tx.recordFile.create({
                data: {
                    id: fileId,
                    module: 'tickets',
                    fileName: file.fileName,
                    mimeType: file.mimeType,
                    sizeBytes: file.data.length,
                    data: new Uint8Array(sealed.data),
                    encKeyId: sealed.keyId,
                    scanStatus: file.scanStatus,
                    createdBy: actor.username,
                },
            });
        }
        await tx.ticketEmailAttachment.create({
            data: {
                emailId: row.id,
                fileId,
                fileName: file.fileName,
                mimeType: file.mimeType,
                sizeBytes: file.kept ? file.data.length : file.sizeBytes,
                skipped: file.kept ? null : file.reason,
            },
        });
    }
    return row.id;
}

export const prismaTicketMailStore: TicketMailStore = {
    async dueMailboxes(now, limit) {
        const teams = await prisma.securityGroup.findMany({
            where: {
                isHelpdeskTeam: true,
                isActive: true,
                emailToTicket: true,
                teamEmail: { not: null },
            },
            select: {
                id: true,
                name: true,
                teamEmail: true,
                emailAcknowledge: true,
                helpdeskMailbox: { select: MAILBOX_ROW },
            },
        });
        const out: (MailboxTarget & { waited: number })[] = [];
        for (const team of teams) {
            const mailbox = (team.teamEmail ?? '').trim().toLowerCase();
            let row = team.helpdeskMailbox;
            // Switched on before a row was made, or the address changed: start reading from now.
            if (!row || row.mailbox !== mailbox) {
                const fresh = freshMailboxRow(mailbox, now);
                row = await prisma.helpdeskMailbox.upsert({
                    where: { teamId: team.id },
                    create: { teamId: team.id, ...fresh },
                    update: fresh,
                    select: MAILBOX_ROW,
                });
            }
            if (row.nextRunAt && row.nextRunAt > now) continue;
            if (row.leaseUntil && row.leaseUntil > now) continue;
            out.push({
                teamId: team.id,
                teamName: team.name,
                mailbox,
                acknowledge: team.emailAcknowledge,
                row,
                waited: row.lastRunAt?.getTime() ?? 0,
            });
        }
        return out
            .sort((a, b) => a.waited - b.waited)
            .slice(0, limit)
            .map(({ waited: _waited, ...target }) => target);
    },

    async claimLease(teamId, leaseId, now, until) {
        const claimed = await prisma.helpdeskMailbox.updateMany({
            where: {
                teamId,
                OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
            },
            data: { leaseId, leaseUntil: until },
        });
        return claimed.count === 1;
    },

    async finishRun(teamId, leaseId, update) {
        const { opened, replies, skipped, ...rest } = update;
        await prisma.helpdeskMailbox.updateMany({
            where: { teamId, leaseId },
            data: {
                ...rest,
                leaseId: null,
                leaseUntil: null,
                ...(opened ? { ticketsOpened: { increment: opened } } : {}),
                ...(replies ? { repliesAdded: { increment: replies } } : {}),
                ...(skipped ? { skipped: { increment: skipped } } : {}),
            },
        });
    },

    async teamAddresses() {
        const rows = await prisma.securityGroup.findMany({
            where: { isHelpdeskTeam: true, teamEmail: { not: null } },
            select: { teamEmail: true },
        });
        return new Set(rows.map((r) => (r.teamEmail ?? '').toLowerCase()).filter(Boolean));
    },

    async isStored(messageIdHash, providerKey) {
        const row = await prisma.ticketEmail.findFirst({
            where: {
                OR: [{ providerKey }, ...(messageIdHash ? [{ messageIdHash }] : [])],
            },
            select: { id: true },
        });
        return row !== null;
    },

    async ticketByNumbers(numbers) {
        if (numbers.length === 0) return null;
        const row = await prisma.ticket.findFirst({
            where: { ticketNumber: { in: [...numbers] }, isDeleted: false },
            select: TICKET_FACTS,
        });
        return row;
    },

    async ticketByThread(teamId, providerThreadId) {
        const row = await prisma.ticketEmail.findFirst({
            where: {
                teamId,
                providerThreadId,
                direction: 'in',
                ticket: { isDeleted: false },
            },
            orderBy: { sentAt: 'desc' },
            select: { ticket: { select: TICKET_FACTS } },
        });
        return row?.ticket ?? null;
    },

    async ticketByReferences(hashes) {
        if (hashes.length === 0) return null;
        const row = await prisma.ticketEmail.findFirst({
            where: {
                internetIdHash: { in: [...hashes] },
                ticket: { isDeleted: false },
            },
            orderBy: { sentAt: 'desc' },
            select: { ticket: { select: TICKET_FACTS } },
        });
        return row?.ticket ?? null;
    },

    openedSince(fromEmail, since) {
        return prisma.ticketEmail.count({
            where: { fromEmail, kind: 'opened', createdAt: { gte: since } },
        });
    },

    async contactFor(email) {
        const row = await prisma.entityEmail.findFirst({
            where: { email, contact: { isDeleted: false } },
            orderBy: { contact: { updatedAt: 'desc' } },
            select: {
                contact: {
                    select: {
                        id: true,
                        name: true,
                        organizationName: true,
                        mobile: true,
                    },
                },
            },
        });
        return row?.contact ?? null;
    },

    async saveOpened(input, email, attachments, actor) {
        try {
            const opened = await runInTransaction(async (tx) => {
                const ticket = await createTicketRecord(tx, input, actor);
                const emailId = await insertEmail(tx, ticket.id, 'opened', email, attachments, actor);
                return {
                    id: ticket.id,
                    ticketNumber: ticket.ticketNumber,
                    assignedTo: ticket.assignedTo,
                    emailId,
                };
            });
            await cacheService.invalidateEntityCaches('tickets');
            return opened;
        } catch (err) {
            if (isUniqueViolation(err)) return null;
            throw err;
        }
    },

    async saveReply(ticketId, email, attachments, actor) {
        try {
            const saved = await runInTransaction(async (tx) => {
                await lockRecords(tx, 'ticket', [ticketId]);
                const ticket = await tx.ticket.findFirst({
                    where: { id: ticketId, isDeleted: false },
                    include: TICKET_INCLUDE,
                });
                if (!ticket || ticket.ticketStatus === FINAL_STATUS) return null;
                // A reply on finished work reopens the ticket: the built-in workflow rule `ticket.reopenOnReply` (CRM-643),
                // which an admin may turn off, narrow with conditions or point at another open status.
                const rule = TICKET_CLOSED_STATUSES.includes(ticket.ticketStatus) ? await inSaveRule(tx, 'ticket.reopenOnReply', { record: () => ({ ...toTicketDto(ticket) }) }) : null;
                const status = typeof rule?.settings.status === 'string' ? rule.settings.status : REOPEN_STATUS;
                const reopened =
                    rule !== null &&
                    (status === REOPEN_STATUS ||
                        (await tx.dropdownOption.findFirst({ where: { value: status, isActive: true, category: { key: 'ticket_status', deletedAt: null } }, select: { id: true } })) !== null);
                if (rule && reopened) {
                    const row = await tx.ticket.update({
                        where: { id: ticketId },
                        data: { ticketStatus: status, updatedBy: actor.username },
                        include: TICKET_INCLUDE,
                    });
                    await auditService.record(tx, {
                        entityType: 'Ticket',
                        entityId: ticketId,
                        action: 'UPDATE',
                        changedBy: actor.username,
                        changes: {
                            ticketStatus: { from: ticket.ticketStatus, to: status },
                        },
                    });
                    // The SLA clock continues (AUT-04 reopen rule).
                    await applyTicketSla(tx, toTicketDto(row));
                    await rule.log(tx, row, `Ticket Status set to ${status}`, actor);
                }
                const emailId = await insertEmail(tx, ticketId, reopened ? 'reopened' : 'reply', email, attachments, actor);
                return { emailId, reopened, assignedTo: ticket.assignedTo };
            });
            if (saved?.reopened) await cacheService.invalidateEntityCaches('tickets');
            return saved;
        } catch (err) {
            // Another run stored the same message first.
            if (isUniqueViolation(err)) return null;
            throw err;
        }
    },

    async saveAcknowledgement(ticketId, email, emailLogId) {
        await prisma.ticketEmail.create({
            data: {
                ticketId,
                direction: 'out',
                kind: 'acknowledgement',
                ...email,
                emailLogId,
            },
        });
    },

    async teamPeople(teamId) {
        const team = await prisma.securityGroup.findUnique({
            where: { id: teamId },
            select: {
                teamLeadId: true,
                members: {
                    select: {
                        user: {
                            select: { username: true, isActive: true, isGroupUser: true },
                        },
                    },
                },
            },
        });
        if (!team) return [];
        const people = team.members.filter((m) => m.user.isActive && !m.user.isGroupUser).map((m) => m.user.username);
        if (team.teamLeadId !== null) {
            const lead = await prisma.user.findFirst({
                where: { id: team.teamLeadId, isActive: true },
                select: { username: true },
            });
            if (lead) people.push(lead.username);
        }
        return [...new Set(people)];
    },
};
