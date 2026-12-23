import { assertApproved } from '../approvals/approval.engine.js';
import { randomUUID } from 'node:crypto';
import { StatusCodes } from 'http-status-codes';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { cacheService } from '../../services/cache.service.js';
import { MAIL_DISABLED_MESSAGE, sendMail, type MailAttachment, type MailResult } from '../../services/mail.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { getMailConfig, readinessOf } from '../email/email.settings.js';
import { domainOf } from '../email-log/emailLog.match.js';
import { MERGE_MODULES, renderMergeText } from '../merge-fields/core/mergeFields.js';
import { loadRecord, mergeFieldsService } from '../merge-fields/mergeFields.service.js';
import { pdfRenderService } from '../pdf/pdfRender.service.js';
import { pdfTemplateService } from '../pdf/pdfTemplate.service.js';
import { ATTACHMENT_NAME_MAX, CUSTOMER_EMAIL_KIND, MAX_ATTACHMENT_BYTES, type CustomerEmailModule } from './customerEmail.constants.js';
import { loadCustomerEmailSettings } from './customerEmail.setting.js';
import { emailableAddresses, optedOutAddresses, safeFileName, textToEmailHtml, uniqueAddresses, type SuggestedAddress } from './customerEmail.text.js';
import { draftBodySchema, recordParamSchema, sendBodySchema } from './customerEmail.validator.js';
import { withTicketNumber } from '../email-to-ticket/emailToTicket.text.js';
import { customerEmailTemplateService } from './customerEmailTemplate.service.js';
import { userMailboxStore } from '../user-mailbox/userMailbox.store.js';
import { assertRecordEditable, type EditableRow } from '../shared/recordEditAccess.js';
import { scanUpload } from '../files/uploadScan.js';

/**
 * Sending a customer email from a record (COM-01; the Email button of leads, opportunities, quotations, contacts,
 * tickets and referrals (CRM-666), `/api/record-emails`). The draft fills a template's merge fields from the record (with the sender's
 * access) and adds the sender's signature; the sender edits it and sends. The email goes through the mail layer
 * (EmailLog kind `customer_email`, retried like every email) and is kept as a RecordEmail row for the record's Emails
 * tab. Anyone who can open the record may email from it.
 */

export type RecordEmailStatus = 'queued' | 'sending' | 'sent' | 'failed' | 'skipped';

export interface RecordEmailDto {
    id: string;
    sentBy: string;
    sentByName: string;
    fromEmail: string;
    fromName: string | null;
    to: string[];
    cc: string[];
    subject: string;
    body: string;
    attachments: { fileName: string; size: number }[];
    templateId: string | null;
    createdAt: string;
    /** From the email log; null once the log row is gone (kept 180 days). */
    status: RecordEmailStatus | null;
    /** A failed send the queue will try again. */
    retrying: boolean;
}

export interface EmailDraftDto {
    /** The record's first address that may be emailed (none when it has none). */
    to: string[];
    /** Every address of the record (or its contact) that may be emailed. */
    suggestions: SuggestedAddress[];
    subject: string;
    /** The template's body with its merge fields filled in ('' without a template); the signature is separate. */
    body: string;
    /** The sender's signature, merge fields filled in ('' when none). */
    signature: string;
    /** Merge fields that had no value on this record. */
    empty: string[];
    /** Quotations: the PDF that attaches itself. */
    pdf: { fileName: string } | null;
    /** `ready`: the email can be sent; `ownGmail`: it goes out from the sender's own Gmail (My Profile, CRM-615). */
    mail: { ready: boolean; ownGmail: string | null };
}

/** Where a record's email addresses are: the lead / contact / referral itself, else the record's contact. */
const ADDRESS_SOURCE: Readonly<Record<CustomerEmailModule, string>> = {
    leads: 'lead',
    contacts: 'contact',
    opportunities: 'contact',
    quotations: 'contact',
    tickets: 'contact',
    referrals: 'referral',
};

const asObject = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {});

/** The record's (or its contact's) address entries and name, from the merge data. Pure. */
export function addressSourceOf(module: CustomerEmailModule, data: Record<string, unknown>): { addresses: unknown; name: string } {
    const source = asObject(data[ADDRESS_SOURCE[module]]);
    return { addresses: source.emailAddress, name: typeof source.name === 'string' ? source.name : '' };
}

/** Recipients the record has marked opted out. Pure. */
export function blockedRecipients(module: CustomerEmailModule, data: Record<string, unknown>, recipients: readonly string[]): string[] {
    const opted = new Set(optedOutAddresses(addressSourceOf(module, data).addresses));
    return recipients.filter((r) => opted.has(r));
}

/** Decodes an uploaded file (base64, a data: URI prefix allowed). Pure. */
export function decodeFile(file: { fileName: string; contentType?: string; data: string }): MailAttachment {
    const base64 = file.data.replace(/^data:[^,]*,/, '').replace(/\s+/g, '');
    const content = Buffer.from(base64, 'base64');
    if (content.length === 0) throw HttpError.badRequest(`"${file.fileName}" is empty or could not be read.`);
    return { fileName: safeFileName(file.fileName, ATTACHMENT_NAME_MAX), contentType: file.contentType?.trim() || 'application/octet-stream', content };
}

const parseList = (json: string | null): string[] => {
    try {
        const value = JSON.parse(json ?? '[]') as unknown;
        return Array.isArray(value) ? value.map(String) : [];
    } catch {
        return [];
    }
};

const parseAttachments = (json: string | null): { fileName: string; size: number }[] => {
    try {
        const value = JSON.parse(json ?? '[]') as unknown;
        return Array.isArray(value) ? value.map((a) => ({ fileName: String((a as { fileName?: unknown }).fileName ?? ''), size: Number((a as { size?: unknown }).size) || 0 })) : [];
    } catch {
        return [];
    }
};

type RecordEmailRow = {
    id: string;
    emailLogId: string | null;
    sentBy: string;
    fromEmail: string;
    fromName: string | null;
    toJson: string;
    ccJson: string;
    subject: string;
    body: string;
    attachmentsJson: string | null;
    templateId: string | null;
    createdAt: Date;
};

async function toDtos(rows: RecordEmailRow[]): Promise<RecordEmailDto[]> {
    const logIds = rows.map((r) => r.emailLogId).filter((id): id is string => Boolean(id));
    const senders = [...new Set(rows.map((r) => r.sentBy))];
    const [logs, users] = await Promise.all([
        logIds.length ? prisma.emailLog.findMany({ where: { id: { in: logIds } }, select: { id: true, status: true, nextAttemptAt: true } }) : [],
        senders.length ? prisma.user.findMany({ where: { username: { in: senders } }, select: { username: true, fullName: true } }) : [],
    ]);
    const logById = new Map(logs.map((l) => [l.id, l]));
    const names = new Map(users.map((u) => [u.username.toLowerCase(), u.fullName.trim() || u.username]));
    return rows.map((row) => {
        const log = row.emailLogId ? logById.get(row.emailLogId) : undefined;
        return {
            id: row.id,
            sentBy: row.sentBy,
            sentByName: names.get(row.sentBy.toLowerCase()) ?? row.sentBy,
            fromEmail: row.fromEmail,
            fromName: row.fromName,
            to: parseList(row.toJson),
            cc: parseList(row.ccJson),
            subject: row.subject,
            body: row.body,
            attachments: parseAttachments(row.attachmentsJson),
            templateId: row.templateId,
            createdAt: row.createdAt.toISOString(),
            status: (log?.status as RecordEmailStatus | undefined) ?? null,
            retrying: log?.status === 'failed' && log.nextAttemptAt !== null,
        };
    });
}

/** Emailing a customer from a record is an action on it: only someone who may edit the record sends (CRM-489). */
function assertEditableRecord(module: CustomerEmailModule, data: Record<string, unknown>, user: AuthUser): void {
    assertRecordEditable(user, module, asObject(data[MERGE_MODULES[module].key]) as EditableRow);
}

async function signatureOf(username: string): Promise<string> {
    const pref = await prisma.userPreference.findFirst({ where: { user: { username } }, select: { emailSignature: true } });
    return pref?.emailSignature?.trim() ?? '';
}

const outcomeMessage = (result: MailResult): string => {
    switch (result.status) {
        case 'sent':
            return 'Email sent';
        case 'queued':
            return 'Email queued: it goes out shortly (or tomorrow when today’s send limit is reached)';
        case 'failed':
            return 'The email could not be sent yet. The CRM tries again automatically; an admin sees why on Admin › Email › Email Queue.';
        default:
            return 'The email was not sent.';
    }
};

/** The ticket's number and its team's support address, while that team opens tickets from its mail (SVC-02). */
async function ticketSupportMailbox(ticketId: string): Promise<{ ticketNumber: string; mailbox: string } | null> {
    const ticket = await prisma.ticket.findUnique({ where: { id: ticketId }, select: { ticketNumber: true, team: { select: { emailToTicket: true, teamEmail: true, isActive: true } } } });
    const team = ticket?.team;
    return ticket && team?.emailToTicket && team.isActive && team.teamEmail ? { ticketNumber: ticket.ticketNumber, mailbox: team.teamEmail } : null;
}

export const customerEmailService = {
    /** GET /api/record-emails/:module/:recordId: the emails sent from the record, newest first (404 / 403 like opening it). */
    async list(params: unknown, user: AuthUser): Promise<RecordEmailDto[]> {
        const { module, recordId } = recordParamSchema.parse(params);
        await loadRecord(module, recordId, user);
        const rows = await prisma.recordEmail.findMany({ where: { module, recordId }, orderBy: { createdAt: 'desc' }, take: 200 });
        return toDtos(rows);
    },

    /** POST …/draft { templateId? }: the recipients, subject and body to start from. */
    async draft(params: unknown, body: unknown, user: AuthUser): Promise<EmailDraftDto> {
        const { module, recordId } = recordParamSchema.parse(params);
        const { templateId } = draftBodySchema.parse(body ?? {});
        const template = templateId ? await customerEmailTemplateService.get(templateId, user) : null;
        if (template && template.module !== 'general' && template.module !== module) throw HttpError.badRequest('This template is for another module. Pick one for this record.');
        const [data, catalog, ctx, signature, mailConfig, ownGmail, canAttachPdf] = await Promise.all([
            mergeFieldsService.dataFor(module, recordId, user),
            mergeFieldsService.catalog(module),
            mergeFieldsService.context(),
            signatureOf(user.username),
            getMailConfig(),
            userMailboxStore.emailOf(user.id),
            // A quotation's PDF is offered only while the module has an active template (CRM-451).
            module === 'quotations' ? pdfTemplateService.hasActiveTemplate('QUOTATION') : Promise.resolve(false),
        ]);
        assertEditableRecord(module, data, user);
        const { addresses, name } = addressSourceOf(module, data);
        const suggestions = emailableAddresses(addresses, name);
        const subject = template ? renderMergeText(template.subject, data, catalog, ctx) : null;
        const text = template ? renderMergeText(template.body, data, catalog, ctx) : null;
        const sign = signature ? renderMergeText(signature, data, catalog, ctx) : null;
        // The name the attached PDF will have (Admin › Document Series › File names, CRM-572).
        const pdfFileName = canAttachPdf
            ? await pdfRenderService.recordPdfFileName({ module: 'QUOTATION', recordId, user }).catch((err: unknown) => {
                  logger.warn({ err: (err as Error).message, recordId }, 'Quotation PDF file name could not be worked out for the email draft');
                  return 'Quotation.pdf';
              })
            : null;
        return {
            to: suggestions[0] ? [suggestions[0].email] : [],
            suggestions,
            subject: subject?.text.replace(/\s+/g, ' ').trim() ?? '',
            body: text?.text ?? '',
            signature: sign?.text ?? '',
            empty: [...new Set([...(subject?.empty ?? []), ...(text?.empty ?? []), ...(sign?.empty ?? [])])],
            pdf: pdfFileName ? { fileName: safeFileName(pdfFileName, ATTACHMENT_NAME_MAX) } : null,
            mail: { ready: readinessOf(mailConfig).ready || ownGmail !== null, ownGmail },
        };
    },

    /** POST …/send: sends the email now (queued past the daily limit) and keeps it on the record. */
    async send(params: unknown, body: unknown, user: AuthUser): Promise<{ email: RecordEmailDto; message: string }> {
        const { module, recordId } = recordParamSchema.parse(params);
        const input = sendBodySchema.parse(body);
        const to = uniqueAddresses(input.to);
        const toSet = new Set(to);
        const cc = uniqueAddresses(input.cc).filter((a) => !toSet.has(a));

        const data = await mergeFieldsService.dataFor(module, recordId, user);
        assertEditableRecord(module, data, user);
        // A record that isn't approved isn't emailed to the customer, when its approval process holds emails (AUT-03, CRM-653).
        await assertApproved(module, recordId, 'email');
        const blocked = blockedRecipients(module, data, [...to, ...cc]);
        if (blocked.length > 0) throw HttpError.badRequest(`${blocked.join(', ')} ${blocked.length > 1 ? 'have' : 'has'} opted out of emails. Remove ${blocked.length > 1 ? 'them' : 'it'} to send.`, [{ path: ['to'], message: 'Opted out of emails.' }]);

        const mailConfig = await getMailConfig();
        const readiness = readinessOf(mailConfig);
        // The sender's own Gmail (My Profile › Gmail sending, CRM-615) sends even while the company sender is off.
        const ownGmail = await userMailboxStore.emailOf(user.id);
        if (!readiness.ready && !ownGmail) throw new HttpError(MAIL_DISABLED_MESSAGE, StatusCodes.SERVICE_UNAVAILABLE, { code: 'MAIL_DISABLED' });

        const uploaded = input.files.map(decodeFile);
        const attachments = [...uploaded];
        if (input.attachPdf && module === 'quotations') {
            const pdf = await pdfRenderService.renderRecordPdf({ module: 'QUOTATION', recordId, user });
            attachments.unshift({ fileName: safeFileName(pdf.fileName, ATTACHMENT_NAME_MAX), contentType: 'application/pdf', content: pdf.buffer });
        }
        const total = attachments.reduce((sum, a) => sum + a.content.length, 0);
        if (total > MAX_ATTACHMENT_BYTES) throw HttpError.badRequest(`Attachments can be at most ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB together.`, [{ path: ['files'], message: 'Too large.' }]);
        // Files the user attached are virus scanned like every upload (code review S15), so nobody can send customers an
        // infected file from the company's address: 422 VIRUS_FOUND / 503 VIRUS_SCANNER_UNAVAILABLE as for uploads.
        for (const file of uploaded) await scanUpload(file.content, { kind: 'customer-email', fileName: file.fileName, username: user.username });

        let templateId: string | null = null;
        if (input.templateId) templateId = await customerEmailTemplateService.get(input.templateId, user).then((t) => t.id, () => null);

        const [sender, settings] = await Promise.all([
            prisma.user.findUnique({ where: { username: user.username }, select: { email: true, fullName: true } }),
            loadCustomerEmailSettings(),
        ]);
        const senderEmail = sender?.email?.trim().toLowerCase() || null;
        const fromName = sender?.fullName.trim() || user.username;
        // Without their own Gmail: the company's Gmail API may send as their work mailbox (`email.customerEmails`).
        const companyAsUser =
            !ownGmail && readiness.ready && settings.sendAsUser && readiness.provider === 'gmail' && senderEmail && domainOf(senderEmail) === domainOf(readiness.fromEmail.toLowerCase())
                ? senderEmail
                : null;
        const ownMailbox = ownGmail ?? companyAsUser;
        const [first, ...moreTo] = to;
        // A ticket whose team reads its support mailbox (SVC-02): the subject carries the ticket number and replies go
        // to the support address, so the customer's answer joins the ticket.
        const support = module === 'tickets' ? await ticketSupportMailbox(recordId) : null;
        const subject = support ? withTicketNumber(input.subject, support.ticketNumber) : input.subject;
        const replyTo = support ? support.mailbox : ownMailbox ? null : senderEmail;
        const result = await sendMail({
            to: first,
            subject,
            html: textToEmailHtml(input.body),
            text: input.body,
            kind: CUSTOMER_EMAIL_KIND,
            dedupeKey: `${CUSTOMER_EMAIL_KIND}:${randomUUID()}`,
            extras: {
                ...(moreTo.length ? { to: moreTo } : {}),
                ...(cc.length ? { cc } : {}),
                replyTo,
                fromEmail: companyAsUser,
                fromName,
                ...(ownGmail ? { senderUserId: user.id } : {}),
                ...(attachments.length ? { attachments } : {}),
            },
        });
        const row = await prisma.recordEmail.create({
            data: {
                module,
                recordId,
                emailLogId: result.logId ?? null,
                sentBy: user.username,
                fromEmail: ownMailbox ?? (readiness.ready ? readiness.fromEmail : ''),
                fromName,
                toJson: JSON.stringify(to),
                ccJson: JSON.stringify(cc),
                subject,
                body: input.body,
                attachmentsJson: attachments.length ? JSON.stringify(attachments.map((a) => ({ fileName: a.fileName, size: a.content.length }))) : null,
                templateId,
            },
        });
        // Somebody wrote to the customer: the dashboards stop calling the deal quiet.
        await cacheService.invalidateAreas('dashboard');
        logger.info({ module, recordId, status: result.status, recipients: to.length + cc.length, attachments: attachments.length }, 'Customer email sent from a record');
        const [dto] = await toDtos([row]);
        return { email: dto, message: outcomeMessage(result) };
    },
};
