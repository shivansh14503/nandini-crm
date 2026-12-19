import { randomUUID } from 'node:crypto';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { instantToZonedWallClock } from '../../utils/zonedTime.js';
import { EMAIL_TICKET_USER } from '../audit/auditUsers.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { addBusinessMinutes } from '../business-hours/businessTime.js';
import { ProviderError, ProviderNotFoundError } from '../calendar-sync/providers/http.js';
import { isInsideSyncHours } from '../calendar-sync/syncHours.js';
import { tokenSource } from '../calendar-sync/tokenSource.js';
import { getMailConfig, readinessOf } from '../email/email.settings.js';
import { classifyMailError, mailAdminMessage } from '../email-log/emailLog.errors.js';
import { cursorOf, errorBackoffMs, MAIL_SCOPES } from '../email-log/emailLog.ingest.js';
import { messageIdHash } from '../email-log/emailLog.match.js';
import { getMailAdapter } from '../email-log/providers/registry.js';
import type { MailAdapter, MailAddress, MailContent, MailCtx, MailMessage, MailProviderKey } from '../email-log/providers/types.js';
import { matchesFamily } from '../files/recordFile.service.js';
import { scanUpload } from '../files/uploadScan.js';
import { notify, type NotificationInput } from '../notifications/notification.producer.js';
import { adminRoleNames, ensureFresh } from '../roles/roleRegistry.js';
import { SUPER_ADMIN_ROLE } from '../roles/roleDefaults.js';
import { ticketInputSchema, type TicketInput } from '../tickets/ticket.validator.js';
import { loadBuiltInRule, storedRecord } from '../workflows/workflow.inSave.js';
import { sendTicketAcknowledgement, type AckResult } from './emailToTicket.ack.js';
import { mailProviderFor } from './emailToTicket.provider.js';
import {
    DUE_BUSINESS_MINUTES,
    EMAIL_TICKET_SOURCE,
    FINAL_STATUS,
    HELPDESK_TEAMS_ENTITY_MODULE,
    MAILBOX_LEASE_MS,
    MAILBOX_POLL_MS,
    MAILBOXES_PER_JOB,
    MAX_ATTACHMENT_BYTES,
    MAX_EMAIL_ATTACHMENT_BYTES,
    MESSAGES_PER_RUN,
    MIME_TYPE_MAX,
    NEW_TICKETS_PER_SENDER_PER_HOUR,
    NIGHT_POLL_MINUTES,
    THREAD_ID_MAX,
    type MessageSkipReason,
} from './emailToTicket.constants.js';
import {
    prismaTicketMailStore,
    providerKeyOf,
    type ContactFacts,
    type IncomingAttachment,
    type IncomingEmail,
    type MailboxTarget,
    type MailboxRunUpdate,
    type TicketFacts,
    type TicketMailStore,
} from './emailToTicket.store.js';
import {
    attachmentPlan,
    bodyTextOf,
    cleanSubject,
    internetIdHash,
    isMachineMail,
    organizationNameFor,
    recipientsJson,
    referencedIds,
    safeAttachmentName,
    senderName,
    subjectTokens,
} from './emailToTicket.text.js';

/**
 * Email to ticket (SVC-02, Jira CRM-439; docs/system-design.md §8.47). Every 2 minutes (every 30 outside the calendar
 * sync hours) the `helpdesk-mail` job reads
 * the support mailbox of each helpdesk team whose Email to ticket switch is on, through the company's Google Workspace
 * or Microsoft 365 connection that serves the address's domain (the email logging adapters and mail token, Calendar
 * Phase 4), and for each new message received:
 *
 *   1. skips what it sent, drafts, spam, mail from before the switch turned on, mail from a team address or the CRM's
 *      own sender, mail already stored (same Message-ID in any team, or the same mailbox message), and machine mail
 *      (auto-replies, bounces, lists: Auto-Submitted, Precedence, List-*, X-Autoreply, multipart/report, mailer-daemon);
 *   2. finds the ticket it answers: a ticket number in brackets in its subject, else the provider's conversation in
 *      this mailbox, else In-Reply-To / References naming a stored email;
 *   3. a reply joins that ticket (a Resolved ticket goes back to New; the assignee, or the team when nobody has it,
 *      is told). A reply to a Closed ticket, or mail answering nothing, opens a new ticket in the team's queue, at most
 *      5 per sender address an hour: the contact is matched by email, Source Email, Due Date one working day on, and
 *      the sender gets an acknowledgement with the ticket number when the team's switch for it is on;
 *   4. keeps the attachments (not inline pictures or programs, ≤ 10 files, ≤ 10 MB each, 25 MB together), virus
 *      scanned and encrypted like every stored file.
 * A run holds its mailbox (lease), reads at most 50 messages and saves the cursor only after storing them, so a crash
 * reads them again (stored ones are skipped). Provider failures are classified like email logging; the team's lead
 * and the Service setup admins hear about a mailbox that stops working.
 */

export const EMAIL_TICKET_ACTOR: AuthUser = {
    id: 0,
    username: EMAIL_TICKET_USER,
    role: SUPER_ADMIN_ROLE,
};

/** What one mailbox run did. */
export interface MailboxRunResult {
    status: 'done' | 'busy' | 'no_provider' | 'error' | 'transient';
    opened: number;
    replies: number;
    skipped: Partial<Record<MessageSkipReason, number>>;
    complete?: boolean;
}

/** A scanned attachment: kept (`clean`, or `unscanned` with scanning off), or not (`infected`, scanner down). */
export type ScanResult = 'clean' | 'unscanned' | 'infected' | 'not_scanned';

export interface EngineDeps {
    store: TicketMailStore;
    now(): Date;
    /** The provider serving this address's domain, when it is switched on with credentials. */
    providerFor(mailbox: string): Promise<MailProviderKey | null>;
    token(provider: MailProviderKey, mailbox: string): Promise<string>;
    invalidateToken(provider: MailProviderKey, mailbox: string): void;
    adapter(provider: MailProviderKey): MailAdapter;
    scan(data: Buffer, fileName: string): Promise<ScanResult>;
    /** A new ticket's Due Date (`YYYY-MM-DDTHH:mm`, business timezone). */
    dueDate(now: Date): Promise<string>;
    /** The CRM's outgoing sender address (its mail never opens a ticket). */
    ownSender(): Promise<string | null>;
    notify(rows: NotificationInput[]): Promise<void>;
    acknowledge(input: { target: MailboxTarget; ticketId: string; ticketNumber: string; to: MailAddress; subject: string }): Promise<AckResult | null>;
    /** People told when a mailbox stops working: the team's lead and the Service setup admins. */
    problemRecipients(teamId: number): Promise<string[]>;
}

/** The plan for one message once its facts are known. Pure. */
export type MessagePlan = { action: 'skip'; reason: MessageSkipReason } | { action: 'reply'; ticket: TicketFacts } | { action: 'open'; followUpOf: string | null };

/** Skips decided from the listing alone (before any lookup). Pure. */
export function preSkip(msg: MailMessage, startedAt: Date, ownAddresses: ReadonlySet<string>): MessageSkipReason | null {
    if (msg.sentByMailbox) return 'sent';
    if (msg.isDraft) return 'draft';
    if (msg.excluded) return 'spam';
    if (!msg.from?.email) return 'no_sender';
    if (ownAddresses.has(msg.from.email)) return 'own_address';
    if (msg.sentAt.getTime() < startedAt.getTime()) return 'before_start';
    return null;
}

/** Reply, new ticket or skip, from the ticket the message names and the sender's recent tickets. Pure. */
export function planMessage(ticket: TicketFacts | null, openedLastHour: number): MessagePlan {
    if (ticket && ticket.ticketStatus !== FINAL_STATUS) return { action: 'reply', ticket };
    if (openedLastHour >= NEW_TICKETS_PER_SENDER_PER_HOUR) return { action: 'skip', reason: 'rate_limited' };
    return { action: 'open', followUpOf: ticket?.ticketNumber ?? null };
}

/** The fields of a new email ticket (validated by the ticket schema afterwards). Pure. */
export function newTicketFields(args: {
    from: MailAddress;
    subject: string;
    body: string;
    contact: ContactFacts | null;
    teamId: number;
    dueDate: string;
    followUpOf: string | null;
}): Record<string, unknown> {
    const name = args.contact?.name ?? senderName(args.from);
    const text = args.body || args.subject;
    return {
        ticketSubject: args.subject.slice(0, 200),
        organizationName: args.contact?.organizationName || organizationNameFor(args.from, name),
        contact: name,
        ...(args.contact?.mobile ? { contactNumber: args.contact.mobile } : {}),
        contactEmail: args.from.email,
        source: EMAIL_TICKET_SOURCE,
        problemReported: args.followUpOf ? `Follow-up to ${args.followUpOf}, which is closed.\n\n${text}` : text,
        assignedTo: '',
        teamId: args.teamId,
        dueDate: args.dueDate,
        customFields: {},
    };
}

/** The ticket input; optional values the schema refuses (an odd stored mobile number) are dropped. */
export function toTicketInput(fields: Record<string, unknown>): TicketInput {
    const first = ticketInputSchema.safeParse(fields);
    if (first.success) return first.data;
    const { contactNumber: _n, contactEmail: _e, ...rest } = fields;
    return ticketInputSchema.parse(rest);
}

/** Notices of a new email ticket (the team) or a reply (the assignee, else the team). Pure. */
export function ticketEmailNotices(args: {
    kind: 'opened' | 'reply' | 'reopened';
    ticketId: string;
    ticketNumber: string;
    emailId: string;
    subject: string;
    from: MailAddress;
    teamName: string;
    recipients: readonly string[];
}): NotificationInput[] {
    const who = args.from.name ? `${args.from.name} <${args.from.email}>` : args.from.email;
    const title =
        args.kind === 'opened'
            ? `New email ticket ${args.ticketNumber}: ${args.subject}`
            : args.kind === 'reopened'
              ? `Customer replied, ticket reopened: ${args.ticketNumber}`
              : `Customer replied: ${args.ticketNumber}`;
    const body = args.kind === 'opened' ? `From ${who}, waiting in the ${args.teamName} queue.` : `${who}: ${args.subject}`;
    return [...new Set(args.recipients.map((u) => u.toLowerCase()))].map((username) => ({
        username,
        kind: 'ticket_email',
        title: title.slice(0, 200),
        body,
        entityModule: 'tickets',
        entityId: args.ticketId,
        actor: EMAIL_TICKET_USER,
        dedupeKey: `ticket_email:${args.emailId}:${username}`,
    }));
}

const RUN_RESULT = (): MailboxRunResult => ({
    status: 'done',
    opened: 0,
    replies: 0,
    skipped: {},
});

/** Runs `fn` with a mail token; on a 401 drops the cached token and retries once. */
async function withToken<T>(deps: EngineDeps, provider: MailProviderKey, mailbox: string, fn: (ctx: MailCtx) => Promise<T>): Promise<T> {
    try {
        return await fn({
            accessToken: await deps.token(provider, mailbox),
            mailbox,
        });
    } catch (err) {
        if (!(err instanceof ProviderError && err.status === 401)) throw err;
        deps.invalidateToken(provider, mailbox);
        return fn({ accessToken: await deps.token(provider, mailbox), mailbox });
    }
}

/**
 * The type a kept attachment is stored (and served) as: a PDF or picture only when its bytes are one (those open in the
 * browser), anything else as declared (always downloaded). Pure.
 */
export function checkedMimeType(declared: string, data: Buffer): string {
    if (declared === 'application/pdf') return matchesFamily(data, 'pdf', declared) ? declared : 'application/octet-stream';
    if (declared.startsWith('image/')) return matchesFamily(data, 'image', declared) ? declared : 'application/octet-stream';
    return declared;
}

/** Downloads, checks and scans the kept attachments; lists the others with their reason. */
async function readAttachments(deps: EngineDeps, provider: MailProviderKey, mailbox: string, msg: MailMessage, content: MailContent): Promise<IncomingAttachment[]> {
    const out: IncomingAttachment[] = [];
    for (const decision of attachmentPlan(content.attachments)) {
        const meta = decision.item;
        const fileName = safeAttachmentName(meta.fileName);
        const mimeType = meta.mimeType.slice(0, MIME_TYPE_MAX) || 'application/octet-stream';
        if (!decision.keep) {
            out.push({
                kept: false,
                fileName,
                mimeType,
                sizeBytes: meta.size,
                reason: decision.reason,
            });
            continue;
        }
        const data =
            meta.data ?? (meta.attachmentId ? await withToken(deps, provider, mailbox, (ctx) => deps.adapter(provider).readAttachment(ctx, msg.providerMessageId, meta.attachmentId as string)) : null);
        if (!data || data.length === 0) {
            out.push({
                kept: false,
                fileName,
                mimeType,
                sizeBytes: meta.size,
                reason: 'unreadable',
            });
            continue;
        }
        const status = await deps.scan(data, fileName);
        if (status === 'infected' || status === 'not_scanned') {
            out.push({
                kept: false,
                fileName,
                mimeType,
                sizeBytes: data.length,
                reason: status,
            });
            continue;
        }
        out.push({ kept: true, fileName, mimeType: checkedMimeType(mimeType, data), data, scanStatus: status });
    }
    // A file the provider under-reported can't push the email past its limits.
    let total = 0;
    return out.map((file) => {
        if (!file.kept) return file;
        total += file.data.length;
        return file.data.length > MAX_ATTACHMENT_BYTES || total > MAX_EMAIL_ATTACHMENT_BYTES
            ? {
                  kept: false,
                  fileName: file.fileName,
                  mimeType: file.mimeType,
                  sizeBytes: file.data.length,
                  reason: 'too_large',
              }
            : file;
    });
}

/** One message of the mailbox: skip, reply or new ticket. Returns what happened. */
async function handleMessage(
    deps: EngineDeps,
    target: MailboxTarget,
    provider: MailProviderKey,
    msg: MailMessage,
    ownAddresses: ReadonlySet<string>,
): Promise<{ outcome: 'opened' } | { outcome: 'reply' } | { outcome: 'skip'; reason: MessageSkipReason }> {
    const skip = (reason: MessageSkipReason) => ({
        outcome: 'skip' as const,
        reason,
    });
    const early = preSkip(msg, target.row.startedAt, ownAddresses);
    if (early) return skip(early);
    const from = msg.from as MailAddress;
    const providerKey = providerKeyOf(target.teamId, msg.providerMessageId);
    const midHash = messageIdHash(msg.internetMessageId, from.email);
    if (await deps.store.isStored(midHash, providerKey)) return skip('duplicate');

    let content: MailContent;
    try {
        content = await withToken(deps, provider, target.mailbox, (ctx) => deps.adapter(provider).readMessage(ctx, msg.providerMessageId));
    } catch (err) {
        if (err instanceof ProviderNotFoundError) return skip('deleted');
        throw err;
    }
    if (msg.automated === true || isMachineMail(content.headers, from.email)) return skip('automated');

    const subject = cleanSubject(msg.subject);
    const threadId = msg.providerThreadId?.slice(0, THREAD_ID_MAX) ?? null;
    const named =
        (await deps.store.ticketByNumbers(subjectTokens(subject))) ??
        (threadId ? await deps.store.ticketByThread(target.teamId, threadId) : null) ??
        (await deps.store.ticketByReferences(referencedIds(content.headers).flatMap((id) => internetIdHash(id) ?? [])));
    const now = deps.now();
    const openedLastHour = named && named.ticketStatus !== FINAL_STATUS ? 0 : await deps.store.openedSince(from.email, new Date(now.getTime() - 60 * 60_000));
    const plan = planMessage(named, openedLastHour);
    if (plan.action === 'skip') return skip(plan.reason);

    const email: IncomingEmail = {
        teamId: target.teamId,
        fromEmail: from.email,
        fromName: from.name ?? null,
        toJson: recipientsJson(msg.to),
        ccJson: recipientsJson(msg.cc),
        subject,
        body: bodyTextOf(content, msg.snippet),
        sentAt: msg.sentAt,
        messageIdHash: midHash,
        internetIdHash: internetIdHash(msg.internetMessageId),
        providerKey,
        providerThreadId: threadId,
    };
    const attachments = await readAttachments(deps, provider, target.mailbox, msg, content);

    try {
        if (plan.action === 'reply') {
            const saved = await deps.store.saveReply(plan.ticket.id, email, attachments, EMAIL_TICKET_ACTOR);
            if (!saved) return skip('duplicate');
            const recipients = saved.assignedTo ? [saved.assignedTo] : await deps.store.teamPeople(plan.ticket.teamId ?? target.teamId);
            await deps.notify(
                ticketEmailNotices({
                    kind: saved.reopened ? 'reopened' : 'reply',
                    ticketId: plan.ticket.id,
                    ticketNumber: plan.ticket.ticketNumber,
                    emailId: saved.emailId,
                    subject,
                    from,
                    teamName: target.teamName,
                    recipients,
                }),
            );
            return { outcome: 'reply' };
        }
        const contact = await deps.store.contactFor(from.email);
        const input = toTicketInput(
            newTicketFields({
                from,
                subject,
                body: email.body,
                contact,
                teamId: target.teamId,
                dueDate: await deps.dueDate(now),
                followUpOf: plan.followUpOf,
            }),
        );
        const ticket = await deps.store.saveOpened(input, email, attachments, EMAIL_TICKET_ACTOR);
        if (!ticket) return skip('duplicate');
        await deps.notify(
            ticketEmailNotices({
                kind: 'opened',
                ticketId: ticket.id,
                ticketNumber: ticket.ticketNumber,
                emailId: ticket.emailId,
                subject,
                from,
                teamName: target.teamName,
                recipients: await deps.store.teamPeople(target.teamId),
            }),
        );
        if (target.acknowledge)
            await deps.acknowledge({
                target,
                ticketId: ticket.id,
                ticketNumber: ticket.ticketNumber,
                to: from,
                subject,
            });
        return { outcome: 'opened' };
    } catch (err) {
        // A ticket the CRM refuses (e.g. the team was archived meanwhile): logged and left; anything else stops the run.
        if (!(err instanceof HttpError)) throw err;
        logger.warn({ teamId: target.teamId, err: err.message }, 'Email to ticket: a message could not become a ticket');
        return skip('failed');
    }
}

/** One run of one team's support mailbox (see the file header). Never throws for provider failures. */
export async function runTeamMailbox(target: MailboxTarget, deps: EngineDeps = defaultEngineDeps()): Promise<MailboxRunResult> {
    const result = RUN_RESULT();
    const now = deps.now();
    const leaseId = randomUUID();
    if (!(await deps.store.claimLease(target.teamId, leaseId, now, new Date(now.getTime() + MAILBOX_LEASE_MS)))) return { ...result, status: 'busy' };

    let update: MailboxRunUpdate = { lastRunAt: now };
    const provider = await deps.providerFor(target.mailbox).catch(() => null);
    try {
        if (!provider) {
            update = noProviderUpdate(target, now);
            await maybeTellProblem(deps, target, update);
            return { ...result, status: 'no_provider' };
        }
        const cursor = cursorOf(
            {
                provider: target.row.provider,
                accountEmail: target.row.mailbox,
                cursorJson: target.row.cursorJson,
            },
            provider,
            target.mailbox,
        );
        const page = await withToken(deps, provider, target.mailbox, (ctx) =>
            deps.adapter(provider).listNew(ctx, cursor, {
                since: target.row.startedAt,
                limit: MESSAGES_PER_RUN,
            }),
        );
        const own = await deps.store.teamAddresses();
        const sender = await deps.ownSender();
        if (sender) own.add(sender.toLowerCase());
        own.add(target.mailbox);

        for (const msg of page.messages) {
            const handled = await handleMessage(deps, target, provider, msg, own);
            if (handled.outcome === 'skip') result.skipped[handled.reason] = (result.skipped[handled.reason] ?? 0) + 1;
            else if (handled.outcome === 'opened') result.opened += 1;
            else result.replies += 1;
        }

        const done = deps.now();
        const skipped = Object.values(result.skipped).reduce((sum, n) => sum + (n ?? 0), 0);
        update = {
            provider,
            cursorJson: JSON.stringify(page.cursor),
            status: 'ok',
            lastErrorCode: null,
            lastErrorMessage: null,
            consecutiveFailures: 0,
            lastRunAt: done,
            lastSuccessAt: done,
            nextRunAt: page.complete ? new Date(done.getTime() + MAILBOX_POLL_MS) : done,
            opened: result.opened,
            replies: result.replies,
            skipped,
        };
        result.complete = page.complete;
        if (result.opened + result.replies > 0)
            logger.info(
                {
                    teamId: target.teamId,
                    opened: result.opened,
                    replies: result.replies,
                    skipped,
                },
                'Email to ticket run',
            );
        return result;
    } catch (err) {
        const failure = provider
            ? classifyMailError(provider, err, {
                  anyMailboxOk: target.row.lastSuccessAt !== null,
              })
            : null;
        const at = deps.now();
        if (!failure) {
            // The database (or something unexpected): the cursor stays, the next run reads the same messages again.
            logger.error({ teamId: target.teamId, err: (err as Error).message }, 'Email to ticket run failed');
            update = {
                lastRunAt: at,
                nextRunAt: new Date(at.getTime() + MAILBOX_POLL_MS),
            };
            return { ...result, status: 'error' };
        }
        if (failure.level === 'transient') {
            update = {
                lastRunAt: at,
                nextRunAt: new Date(at.getTime() + Math.max(failure.retryAfterMs ?? 0, 5 * 60_000)),
            };
            return { ...result, status: 'transient' };
        }
        const failures = target.row.consecutiveFailures + 1;
        update = {
            provider: provider ?? undefined,
            status: 'error',
            lastErrorCode: failure.code,
            lastErrorMessage: mailAdminMessage(failure.code, failure.providerText),
            consecutiveFailures: failures,
            lastRunAt: at,
            nextRunAt: new Date(at.getTime() + errorBackoffMs(failures)),
        };
        logger.info(
            {
                teamId: target.teamId,
                provider,
                level: failure.level,
                code: failure.code,
            },
            'Email to ticket mailbox problem',
        );
        await maybeTellProblem(deps, target, update);
        return { ...result, status: 'error' };
    } finally {
        await deps.store.finishRun(target.teamId, leaseId, update).catch((e: Error) => logger.warn({ teamId: target.teamId, err: e.message }, 'Could not save the email to ticket run'));
    }
}

/** The sentence of a mailbox no provider serves. */
export const NO_PROVIDER_MESSAGE = "No mail connection serves this address's domain: set up Google Workspace or Microsoft 365 for it on Admin › Integrations › Calendar & email, with mail access.";

function noProviderUpdate(target: MailboxTarget, now: Date): MailboxRunUpdate {
    const failures = target.row.consecutiveFailures + 1;
    return {
        status: 'error',
        lastErrorCode: 'no_provider',
        lastErrorMessage: NO_PROVIDER_MESSAGE,
        consecutiveFailures: failures,
        lastRunAt: now,
        nextRunAt: new Date(now.getTime() + errorBackoffMs(failures)),
    };
}

/** The first failure of a streak tells the team's lead and the Service setup admins (once a day per mailbox and problem). */
async function maybeTellProblem(deps: EngineDeps, target: MailboxTarget, update: MailboxRunUpdate): Promise<void> {
    if (target.row.consecutiveFailures > 0 || !update.lastErrorMessage) return;
    try {
        const day = instantToZonedWallClock(update.lastRunAt, ENV.BUSINESS_TIMEZONE).slice(0, 10);
        const people = await deps.problemRecipients(target.teamId);
        await deps.notify(
            people.map((username) => ({
                username,
                kind: 'helpdesk_mailbox_issue',
                title: `Email to ticket stopped: ${target.teamName}`,
                body: `${target.mailbox}: ${update.lastErrorMessage}`,
                entityModule: HELPDESK_TEAMS_ENTITY_MODULE,
                entityId: String(target.teamId),
                actor: EMAIL_TICKET_USER,
                dedupeKey: `helpdesk_mailbox_issue:${target.teamId}:${update.lastErrorCode}:${day}:${username.toLowerCase()}`,
            })),
        );
    } catch (err) {
        logger.warn({ teamId: target.teamId, err: (err as Error).message }, 'Could not tell anyone about a support mailbox problem');
    }
}

/**
 * Whether this tick of the `helpdesk-mail` job reads the mailboxes: always inside the calendar sync hours, else only
 * on the first two minutes of each half hour (business timezone), so a quiet night wakes the database twice an hour. Pure.
 */
export function isHelpdeskMailTick(now: Date, insideSyncHours: boolean, timeZone: string = ENV.BUSINESS_TIMEZONE): boolean {
    if (insideSyncHours) return true;
    const minute = Number(instantToZonedWallClock(now, timeZone).slice(14, 16));
    return minute % NIGHT_POLL_MINUTES < 2;
}

/** The job's entry point: the mailboxes when this tick reads them (see isHelpdeskMailTick). */
export async function runHelpdeskMailTick(): Promise<{ mailboxes: number; opened: number; replies: number } | null> {
    const now = new Date();
    return isHelpdeskMailTick(now, isInsideSyncHours(now)) ? runHelpdeskMail() : null;
}

/** The `helpdesk-mail` job: every due support mailbox, one after another (at most 10). */
export async function runHelpdeskMail(deps: EngineDeps = defaultEngineDeps()): Promise<{ mailboxes: number; opened: number; replies: number }> {
    const totals = { mailboxes: 0, opened: 0, replies: 0 };
    for (const target of await deps.store.dueMailboxes(deps.now(), MAILBOXES_PER_JOB)) {
        const run = await runTeamMailbox(target, deps);
        if (run.status === 'busy') continue;
        totals.mailboxes += 1;
        totals.opened += run.opened;
        totals.replies += run.replies;
    }
    return totals;
}

// ── Default dependencies ──────────────────────────────────────────────────────────────────────────────────────

async function scan(data: Buffer, fileName: string): Promise<ScanResult> {
    try {
        return await scanUpload(data, {
            kind: 'tickets',
            fileName,
            username: EMAIL_TICKET_USER,
        });
    } catch (err) {
        if (err instanceof HttpError && err.code === 'VIRUS_FOUND') return 'infected';
        if (err instanceof HttpError && err.code === 'VIRUS_SCANNER_UNAVAILABLE') return 'not_scanned';
        throw err;
    }
}

async function dueDate(now: Date): Promise<string> {
    const calendar = await businessCalendar(now);
    const due = addBusinessMinutes(calendar, now, DUE_BUSINESS_MINUTES) ?? new Date(now.getTime() + 24 * 60 * 60_000);
    return instantToZonedWallClock(due, ENV.BUSINESS_TIMEZONE).slice(0, 16);
}

async function ownSender(): Promise<string | null> {
    const readiness = readinessOf(await getMailConfig());
    return readiness.ready ? readiness.fromEmail.toLowerCase() : null;
}

async function problemRecipients(teamId: number): Promise<string[]> {
    await ensureFresh();
    const [admins, team] = await Promise.all([
        prisma.user.findMany({
            where: {
                isActive: true,
                isGroupUser: false,
                role: { in: adminRoleNames('service') },
            },
            select: { username: true },
        }),
        prisma.securityGroup.findUnique({
            where: { id: teamId },
            select: { teamLeadId: true },
        }),
    ]);
    const lead =
        team?.teamLeadId != null
            ? await prisma.user.findFirst({
                  where: { id: team.teamLeadId, isActive: true },
                  select: { username: true },
              })
            : null;
    return [...new Set([...admins.map((a) => a.username), ...(lead ? [lead.username] : [])])];
}

/**
 * The `ticket_email` notices the built-in workflow rule `ticket.notifyOnEmail` lets through (CRM-643): none while an
 * admin has it off, and only those of tickets that meet the conditions they added. Other notices pass as they are.
 */
async function allowedTicketNotices(rows: NotificationInput[]): Promise<NotificationInput[]> {
    const isTicketNotice = (row: NotificationInput) => row.kind === 'ticket_email' && Boolean(row.entityId);
    if (!rows.some(isTicketNotice)) return rows;
    const rule = await loadBuiltInRule(prisma, 'ticket.notifyOnEmail');
    const allowed = new Set<string>();
    for (const ticketId of new Set(rows.filter(isTicketNotice).map((row) => row.entityId as string))) {
        const ticket = rule ? await storedRecord(prisma, 'Ticket', ticketId) : null;
        const run = ticket ? await rule?.applies({ record: () => ticket }) : null;
        if (!run) continue;
        allowed.add(ticketId);
        const people = rows.filter((row) => isTicketNotice(row) && row.entityId === ticketId).length;
        await run.log(prisma, { ...ticket, id: ticketId }, `${people} ${people === 1 ? 'person' : 'people'} notified`, EMAIL_TICKET_ACTOR);
    }
    return rows.filter((row) => !isTicketNotice(row) || allowed.has(row.entityId as string));
}

export const defaultEngineDeps = (): EngineDeps => ({
    store: prismaTicketMailStore,
    now: () => new Date(),
    providerFor: mailProviderFor,
    token: async (provider, mailbox) => (await tokenSource.getAccessToken(provider, mailbox, MAIL_SCOPES[provider])).accessToken,
    invalidateToken: (provider, mailbox) => tokenSource.invalidate(provider, provider === 'microsoft' ? undefined : mailbox),
    adapter: getMailAdapter,
    scan,
    dueDate,
    ownSender,
    notify: async (rows) => {
        await notify(await allowedTicketNotices(rows));
    },
    acknowledge: sendTicketAcknowledgement,
    problemRecipients,
});
