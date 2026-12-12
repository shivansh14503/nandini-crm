import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { sendMail, type MailResult } from '../../services/mail.service.js';
import { getMailConfig, readinessOf } from '../email/email.settings.js';
import { renderTemplate } from '../email/email.templateStore.js';
import { domainOf } from '../email-log/emailLog.match.js';
import type { MailAddress } from '../email-log/providers/types.js';
import { prismaTicketMailStore, type MailboxTarget } from './emailToTicket.store.js';
import { cleanSubject, recipientsJson, senderName, withTicketNumber } from './emailToTicket.text.js';

/** EmailLog kind and template of the acknowledgement. */
export const ACK_TEMPLATE = 'ticket_acknowledgement';

export interface AckResult {
    status: MailResult['status'];
    emailLogId: string | null;
}

/**
 * The sender a support email's acknowledgement goes out as: the team's own mailbox when the CRM sends through Gmail on
 * the same domain (the service account may send as it, and the email sits in the mailbox's Sent), else the company
 * sender with Reply-To the team's address. Either way the customer's reply reaches the support mailbox. Pure.
 */
export function ackSender(readiness: { provider: string; fromEmail: string }, teamMailbox: string): { fromEmail: string | null; replyTo: string | null } {
    const own = readiness.provider === 'gmail' && domainOf(teamMailbox) === domainOf(readiness.fromEmail.toLowerCase());
    return own ? { fromEmail: teamMailbox, replyTo: null } : { fromEmail: null, replyTo: teamMailbox };
}

/**
 * Sends the "we have your request" email of a new email ticket (template `ticket_acknowledgement`, Admin › Email ›
 * Templates) and keeps it on the ticket's emails. The subject always carries the ticket number in brackets. Nothing is
 * sent while outgoing email is off. Never throws: a failed send is in the email log and retried there.
 */
export async function sendTicketAcknowledgement(input: { target: MailboxTarget; ticketId: string; ticketNumber: string; to: MailAddress; subject: string }): Promise<AckResult | null> {
    const { target, ticketId, ticketNumber, to } = input;
    try {
        const readiness = readinessOf(await getMailConfig());
        if (!readiness.ready) return null;
        const company = await prisma.company.findFirst({
            where: { kind: 'principal' },
            select: { companyName: true },
        });
        const fullName = senderName(to);
        const rendered = await renderTemplate(ACK_TEMPLATE, {
            firstName: fullName.split(' ')[0] ?? fullName,
            fullName,
            ticketNumber,
            subject: input.subject,
            teamName: target.teamName,
            companyName: company?.companyName ?? null,
        });
        const subject = withTicketNumber(rendered.subject, ticketNumber);
        const sender = ackSender(readiness, target.mailbox);
        const result = await sendMail({
            to: to.email,
            subject,
            html: rendered.html,
            text: rendered.text,
            kind: ACK_TEMPLATE,
            templateKey: ACK_TEMPLATE,
            dedupeKey: `${ACK_TEMPLATE}:${ticketId}`,
            extras: {
                replyTo: sender.replyTo,
                fromEmail: sender.fromEmail,
                fromName: target.teamName,
            },
        });
        if (result.status === 'duplicate') return { status: result.status, emailLogId: null };
        await prismaTicketMailStore.saveAcknowledgement(
            ticketId,
            {
                teamId: target.teamId,
                fromEmail: sender.fromEmail ?? readiness.fromEmail.toLowerCase(),
                fromName: target.teamName,
                toJson: recipientsJson([to]),
                ccJson: '[]',
                subject: cleanSubject(subject),
                body: rendered.text,
                sentAt: new Date(),
            },
            result.logId ?? null,
        );
        return { status: result.status, emailLogId: result.logId ?? null };
    } catch (err) {
        logger.warn({ ticketId, err: (err as Error).message }, 'Email to ticket: the acknowledgement was not sent');
        return null;
    }
}
