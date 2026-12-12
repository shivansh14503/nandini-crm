import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ProviderAuthError, ProviderRateLimitedError, resetProviderPauses } from '../calendar-sync/providers/http.js';
import { createFakeMailAdapter, fakeMail } from '../email-log/providers/fakeMail.js';
import type { MailMessage } from '../email-log/providers/types.js';
import type { NotificationInput } from '../notifications/notification.producer.js';
import type { TicketInput } from '../tickets/ticket.validator.js';
import { ackSender } from './emailToTicket.ack.js';
import { MAILBOX_POLL_MS } from './emailToTicket.constants.js';
import {
    checkedMimeType,
    isHelpdeskMailTick,
    NO_PROVIDER_MESSAGE,
    planMessage,
    runHelpdeskMail,
    runTeamMailbox,
    toTicketInput,
    newTicketFields,
    type EngineDeps,
    type ScanResult,
} from './emailToTicket.engine.js';
import type { ContactFacts, IncomingAttachment, IncomingEmail, MailboxRow, MailboxRunUpdate, MailboxTarget, TicketFacts, TicketMailStore } from './emailToTicket.store.js';
import { internetIdHash } from './emailToTicket.text.js';

/**
 * Email to ticket engine (SVC-02) on an in-memory store and the fake mail provider: new tickets, replies, reopening,
 * follow-ups of closed tickets, loop protection, attachments, and how a run records success and failure.
 */

const MAILBOX = 'support@nandiniinfosys.com';
const START = new Date('2026-12-10T00:00:00Z');
const NOW = new Date('2026-12-12T06:00:00Z');

interface StoredTicket extends TicketFacts {
    input?: TicketInput;
    emails: { email: IncomingEmail; attachments: readonly IncomingAttachment[] }[];
}

function memoryStore() {
    const tickets: StoredTicket[] = [];
    const runs: MailboxRunUpdate[] = [];
    const acks: string[] = [];
    let leaseFree = true;
    const store: TicketMailStore & { tickets: StoredTicket[]; runs: MailboxRunUpdate[]; acks: string[]; hold(): void; openedCount: number; contacts: Map<string, ContactFacts> } = {
        tickets,
        runs,
        acks,
        openedCount: 0,
        contacts: new Map(),
        hold: () => {
            leaseFree = false;
        },
        async dueMailboxes() {
            return [target()];
        },
        async claimLease() {
            return leaseFree;
        },
        async finishRun(_teamId, _leaseId, update) {
            runs.push(update);
        },
        async teamAddresses() {
            return new Set(['billing@nandiniinfosys.com']);
        },
        async isStored(midHash, providerKey) {
            return tickets.some((t) => t.emails.some((e) => (midHash && e.email.messageIdHash === midHash) || e.email.providerKey === providerKey));
        },
        async ticketByNumbers(numbers) {
            return tickets.find((t) => numbers.some((n) => n.toLowerCase() === t.ticketNumber.toLowerCase())) ?? null;
        },
        async ticketByThread(teamId, threadId) {
            return tickets.find((t) => t.emails.some((e) => e.email.teamId === teamId && e.email.providerThreadId === threadId)) ?? null;
        },
        async ticketByReferences(hashes) {
            return tickets.find((t) => t.emails.some((e) => e.email.internetIdHash && hashes.includes(e.email.internetIdHash))) ?? null;
        },
        async openedSince() {
            return store.openedCount;
        },
        async contactFor(email) {
            return store.contacts.get(email) ?? null;
        },
        async saveOpened(input, email, attachments) {
            const n = tickets.length + 1;
            const ticket: StoredTicket = {
                id: `t${n}`,
                ticketNumber: `TKT-${String(n).padStart(4, '0')}`,
                ticketStatus: 'New',
                assignedTo: input.assignedTo ?? '',
                teamId: input.teamId ?? null,
                ticketSubject: input.ticketSubject ?? null,
                input,
                emails: [{ email, attachments }],
            };
            tickets.push(ticket);
            return { id: ticket.id, ticketNumber: ticket.ticketNumber, assignedTo: ticket.assignedTo, emailId: `${ticket.id}-e1` };
        },
        async saveReply(ticketId, email, attachments) {
            const ticket = tickets.find((t) => t.id === ticketId);
            if (!ticket || ticket.ticketStatus === 'Closed') return null;
            const reopened = ticket.ticketStatus === 'Resolved';
            if (reopened) ticket.ticketStatus = 'New';
            ticket.emails.push({ email, attachments });
            return { emailId: `${ticket.id}-e${ticket.emails.length}`, reopened, assignedTo: ticket.assignedTo };
        },
        async saveAcknowledgement() {},
        async teamPeople() {
            return ['lead.user', 'member.one'];
        },
    };
    return store;
}

const row = (over: Partial<MailboxRow> = {}): MailboxRow => ({
    provider: null,
    mailbox: MAILBOX,
    startedAt: START,
    cursorJson: null,
    status: 'idle',
    consecutiveFailures: 0,
    lastRunAt: null,
    lastSuccessAt: null,
    ...over,
});

const target = (over: Partial<MailboxTarget> = {}): MailboxTarget => ({ teamId: 7, teamName: 'Tally support', mailbox: MAILBOX, acknowledge: true, row: row(), ...over });

let seq = 0;
const message = (over: Partial<MailMessage> = {}): MailMessage => {
    seq += 1;
    return {
        providerMessageId: `m${seq}`,
        providerThreadId: `thread-${seq}`,
        internetMessageId: `<m${seq}@customer.in>`,
        subject: 'Printer not working',
        from: { email: 'ravi@customer.in', name: 'Ravi Kumar' },
        to: [{ email: MAILBOX }],
        cc: [],
        sentAt: new Date('2026-12-12T05:00:00Z'),
        snippet: 'The printer shows an error',
        hasAttachments: false,
        sentByMailbox: false,
        isDraft: false,
        excluded: false,
        privateMarked: false,
        automated: false,
        webLink: null,
        ...over,
    };
};

function harness(over: Partial<EngineDeps> = {}) {
    const store = memoryStore();
    const notices: NotificationInput[] = [];
    const tokens: string[] = [];
    const scans: string[] = [];
    const adapter = createFakeMailAdapter();
    const deps: EngineDeps = {
        store,
        now: () => NOW,
        providerFor: async () => 'fake',
        token: async () => {
            tokens.push('token');
            return `at-${tokens.length}`;
        },
        invalidateToken: () => {
            tokens.push('invalidated');
        },
        adapter: () => adapter,
        scan: async (_data, fileName): Promise<ScanResult> => {
            scans.push(fileName);
            return fileName.startsWith('virus') ? 'infected' : 'clean';
        },
        dueDate: async () => '2026-12-14T11:30',
        ownSender: async () => 'crm@nandiniinfosys.com',
        notify: async (rows) => {
            notices.push(...rows);
        },
        acknowledge: async (input) => {
            store.acks.push(`${input.ticketNumber} → ${input.to.email}`);
            return null;
        },
        problemRecipients: async () => ['service.admin', 'lead.user'],
        ...over,
    };
    return { store, deps, notices, tokens, scans };
}

beforeEach(() => {
    fakeMail.reset();
    resetProviderPauses();
});

describe('a new email', () => {
    it('opens a ticket in the team queue, tells the team and acknowledges the sender', async () => {
        const { store, deps, notices } = harness();
        fakeMail.add(MAILBOX, message());
        const run = await runTeamMailbox(target(), deps);
        assert.equal(run.status, 'done');
        assert.equal(run.opened, 1);
        const [ticket] = store.tickets;
        assert.equal(ticket.ticketNumber, 'TKT-0001');
        assert.equal(ticket.input?.assignedTo ?? '', '');
        assert.equal(ticket.input?.teamId, 7);
        assert.equal(ticket.input?.source, 'Email');
        assert.equal(ticket.input?.contact, 'Ravi Kumar');
        assert.equal(ticket.input?.organizationName, 'CUSTOMER.IN');
        assert.equal(ticket.input?.contactEmail, 'ravi@customer.in');
        assert.equal(ticket.input?.problemReported, 'The printer shows an error');
        assert.equal(ticket.input?.dueDate, '2026-12-14T11:30');
        assert.deepEqual(store.acks, ['TKT-0001 → ravi@customer.in']);
        assert.deepEqual(
            notices.map((n) => [n.username, n.kind, n.entityId]),
            [
                ['lead.user', 'ticket_email', 't1'],
                ['member.one', 'ticket_email', 't1'],
            ],
        );
        const [saved] = store.runs;
        assert.equal(saved.status, 'ok');
        assert.equal(saved.provider, 'fake');
        assert.equal(saved.cursorJson, JSON.stringify({ kind: 'fake', position: 1 }));
        assert.equal(saved.opened, 1);
        assert.equal(saved.nextRunAt?.getTime(), NOW.getTime() + MAILBOX_POLL_MS);
    });

    it('uses the matched contact; no acknowledgement when the team switched it off', async () => {
        const { store, deps } = harness();
        store.contacts.set('ravi@customer.in', { id: 'c1', name: 'Ravi K', organizationName: 'ACME TRADERS', mobile: '9876543210' });
        fakeMail.add(MAILBOX, message());
        await runTeamMailbox(target({ acknowledge: false }), deps);
        assert.equal(store.tickets[0].input?.contact, 'Ravi K');
        assert.equal(store.tickets[0].input?.organizationName, 'ACME TRADERS');
        assert.equal(store.tickets[0].input?.contactNumber, '+919876543210');
        assert.deepEqual(store.acks, []);
    });

    it('the body is the new part of the text, not the quoted history', async () => {
        const { store, deps } = harness();
        const msg = message();
        fakeMail.add(MAILBOX, msg);
        fakeMail.setContent(msg.providerMessageId, { text: 'Please help\n\nOn Mon, Ravi <ravi@customer.in> wrote:\n> old', html: null, headers: {}, attachments: [] });
        await runTeamMailbox(target(), deps);
        assert.equal(store.tickets[0].input?.problemReported, 'Please help');
    });
});

describe('replies', () => {
    it('a ticket number in the subject threads the reply in and tells the assignee', async () => {
        const { store, deps, notices } = harness();
        fakeMail.add(MAILBOX, message());
        await runTeamMailbox(target(), deps);
        store.tickets[0].assignedTo = 'asha';
        notices.length = 0;
        fakeMail.add(MAILBOX, message({ subject: 'Re: [TKT-0001] Printer not working', providerThreadId: 'other' }));
        const run = await runTeamMailbox(target({ row: row({ provider: 'fake', cursorJson: store.runs[0].cursorJson ?? null }) }), deps);
        assert.equal(run.replies, 1);
        assert.equal(store.tickets.length, 1);
        assert.equal(store.tickets[0].emails.length, 2);
        assert.deepEqual(
            notices.map((n) => [n.username, n.title]),
            [['asha', 'Customer replied: TKT-0001']],
        );
    });

    it('the same conversation, or In-Reply-To a stored email, also threads in', async () => {
        const { store, deps } = harness();
        const first = message({ providerThreadId: 'conv-1' });
        fakeMail.add(MAILBOX, first, message({ subject: 'Re: Printer', providerThreadId: 'conv-1' }), message({ subject: 'Re: Printer', providerThreadId: 'x' }));
        fakeMail.setContent(`m${seq}`, { text: 'more', html: null, headers: { 'in-reply-to': first.internetMessageId as string }, attachments: [] });
        await runTeamMailbox(target(), deps);
        assert.equal(store.tickets.length, 1);
        assert.equal(store.tickets[0].emails.length, 3);
        assert.equal(store.tickets[0].emails[0].email.internetIdHash, internetIdHash(first.internetMessageId));
    });

    it('a reply to a Resolved ticket reopens it; to a Closed one opens a follow-up ticket', async () => {
        const { store, deps, notices } = harness();
        fakeMail.add(MAILBOX, message());
        await runTeamMailbox(target(), deps);
        store.tickets[0].ticketStatus = 'Resolved';
        fakeMail.add(MAILBOX, message({ subject: 'Re: [TKT-0001] Printer' }));
        const cursor = () => store.runs[store.runs.length - 1].cursorJson ?? null;
        await runTeamMailbox(target({ row: row({ provider: 'fake', cursorJson: cursor() }) }), deps);
        assert.equal(store.tickets[0].ticketStatus, 'New');
        assert.ok(notices.some((n) => n.title === 'Customer replied, ticket reopened: TKT-0001'));

        store.tickets[0].ticketStatus = 'Closed';
        fakeMail.add(MAILBOX, message({ subject: 'Re: [TKT-0001] Printer again' }));
        await runTeamMailbox(target({ row: row({ provider: 'fake', cursorJson: cursor() }) }), deps);
        assert.equal(store.tickets.length, 2);
        assert.match(store.tickets[1].input?.problemReported ?? '', /^Follow-up to TKT-0001, which is closed\.\n\n/);
    });
});

describe('loop protection and skips', () => {
    it('skips sent, draft, spam, old, own addresses, machine mail and stored messages', async () => {
        const { store, deps } = harness();
        const auto = message();
        const dup = message();
        fakeMail.add(
            MAILBOX,
            message({ sentByMailbox: true }),
            message({ isDraft: true }),
            message({ excluded: true }),
            message({ sentAt: new Date('2026-12-01T00:00:00Z') }),
            message({ from: { email: 'billing@nandiniinfosys.com' } }),
            message({ from: { email: 'crm@nandiniinfosys.com' } }),
            message({ from: null }),
            auto,
            dup,
            { ...dup, providerMessageId: 'copy' },
        );
        fakeMail.setContent(auto.providerMessageId, { text: 'Out of office', html: null, headers: { 'auto-submitted': 'auto-replied' }, attachments: [] });
        // A saved cursor: the listing itself no longer leaves out mail from before the switch turned on.
        const run = await runTeamMailbox(target({ row: row({ provider: 'fake', cursorJson: JSON.stringify({ kind: 'fake', position: 0 }) }) }), deps);
        assert.equal(run.opened, 1);
        assert.deepEqual(run.skipped, { sent: 1, draft: 1, spam: 1, before_start: 1, own_address: 2, no_sender: 1, automated: 1, duplicate: 1 });
        assert.equal(store.runs[0].skipped, 9);
        assert.deepEqual(store.acks.length, 1);
    });

    it('at most 5 new tickets per sender an hour', async () => {
        const { store, deps } = harness();
        store.openedCount = 5;
        fakeMail.add(MAILBOX, message());
        const run = await runTeamMailbox(target(), deps);
        assert.deepEqual(run.skipped, { rate_limited: 1 });
        assert.equal(store.tickets.length, 0);
    });

    it('plan: an open ticket takes the reply whatever the count; a closed one counts as new', () => {
        const open: TicketFacts = { id: 't', ticketNumber: 'TKT-1', ticketStatus: 'Pending Customer', assignedTo: '', teamId: 7, ticketSubject: null };
        assert.equal(planMessage(open, 99).action, 'reply');
        assert.deepEqual(planMessage({ ...open, ticketStatus: 'Closed' }, 0), { action: 'open', followUpOf: 'TKT-1' });
        assert.deepEqual(planMessage(null, 5), { action: 'skip', reason: 'rate_limited' });
    });
});

describe('attachments', () => {
    it('kept when clean; programs, infected files and inline pictures are not', async () => {
        const { store, deps, scans } = harness();
        const msg = message({ hasAttachments: true });
        fakeMail.add(MAILBOX, msg);
        const pdf = Buffer.from('%PDF-1.7\nhello');
        fakeMail.setContent(
            msg.providerMessageId,
            {
                text: 'See attached',
                html: null,
                headers: {},
                attachments: [
                    { attachmentId: 'a1', fileName: 'invoice.pdf', mimeType: 'application/pdf', size: pdf.length, inline: false, file: true },
                    { attachmentId: 'a2', fileName: 'fake.pdf', mimeType: 'application/pdf', size: 4, inline: false, file: true },
                    { attachmentId: 'a3', fileName: 'virus.docx', mimeType: 'application/msword', size: 3, inline: false, file: true },
                    { attachmentId: 'a4', fileName: 'run.bat', mimeType: 'application/octet-stream', size: 3, inline: false, file: true },
                    { attachmentId: 'a5', fileName: 'logo.png', mimeType: 'image/png', size: 3, inline: true, file: true },
                    { attachmentId: 'a6', fileName: 'empty.txt', mimeType: 'text/plain', size: 3, inline: false, file: true },
                ],
            },
            { a1: pdf, a2: Buffer.from('nope'), a3: Buffer.from('bad'), a4: Buffer.from('bat'), a5: Buffer.from('png') },
        );
        await runTeamMailbox(target(), deps);
        const files = store.tickets[0].emails[0].attachments;
        assert.deepEqual(
            files.map((f) => [f.fileName, f.kept ? f.mimeType : f.reason]),
            [
                ['invoice.pdf', 'application/pdf'],
                ['fake.pdf', 'application/octet-stream'],
                ['virus.docx', 'infected'],
                ['run.bat', 'blocked_type'],
                ['empty.txt', 'unreadable'],
            ],
        );
        assert.deepEqual(scans, ['invoice.pdf', 'fake.pdf', 'virus.docx']);
    });

    it('checked type: a PDF or picture only when its bytes are one', () => {
        assert.equal(checkedMimeType('application/pdf', Buffer.from('%PDF-1.4')), 'application/pdf');
        assert.equal(checkedMimeType('image/png', Buffer.from('<html>')), 'application/octet-stream');
        assert.equal(checkedMimeType('text/csv', Buffer.from('a,b')), 'text/csv');
    });
});

describe('a run', () => {
    it('does nothing while another run holds the mailbox', async () => {
        const { store, deps } = harness();
        store.hold();
        assert.equal((await runTeamMailbox(target(), deps)).status, 'busy');
        assert.equal(store.runs.length, 0);
    });

    it('no provider for the domain: an error on the row, the lead and admins told once', async () => {
        const { store, deps, notices } = harness({ providerFor: async () => null });
        assert.equal((await runTeamMailbox(target(), deps)).status, 'no_provider');
        assert.equal(store.runs[0].lastErrorCode, 'no_provider');
        assert.equal(store.runs[0].lastErrorMessage, NO_PROVIDER_MESSAGE);
        assert.equal(store.runs[0].consecutiveFailures, 1);
        assert.deepEqual(
            notices.map((n) => [n.username, n.kind, n.entityModule]),
            [
                ['service.admin', 'helpdesk_mailbox_issue', 'helpdesk-teams'],
                ['lead.user', 'helpdesk_mailbox_issue', 'helpdesk-teams'],
            ],
        );
        await runTeamMailbox(target({ row: row({ consecutiveFailures: 1 }) }), deps);
        assert.equal(notices.length, 2);
    });

    it('a rate limit waits at least 5 minutes and keeps the cursor', async () => {
        const { store, deps, notices } = harness();
        fakeMail.fail(MAILBOX, new ProviderRateLimitedError({ provider: 'fake', operation: 'mail-list', status: 429, code: 'rateLimitExceeded', retryAfterMs: 1000 }));
        assert.equal((await runTeamMailbox(target(), deps)).status, 'transient');
        assert.equal(store.runs[0].cursorJson, undefined);
        assert.equal(store.runs[0].status, undefined);
        assert.equal(store.runs[0].nextRunAt?.getTime(), NOW.getTime() + 5 * 60_000);
        assert.equal(notices.length, 0);
    });

    it('a missing mail scope is an error on the row with the admin message', async () => {
        const { store, deps } = harness();
        fakeMail.fail(MAILBOX, new ProviderAuthError({ provider: 'fake', operation: 'mail-list', status: 403, code: 'insufficientPermissions' }));
        assert.equal((await runTeamMailbox(target(), deps)).status, 'error');
        assert.equal(store.runs[0].status, 'error');
        assert.equal(store.runs[0].lastErrorCode, 'mail_scope_missing');
        assert.ok(store.runs[0].lastErrorMessage);
    });

    it('a 401 drops the token and tries once more', async () => {
        const { deps, tokens } = harness();
        let calls = 0;
        const adapter = createFakeMailAdapter();
        deps.adapter = () => ({
            ...adapter,
            listNew: async (ctx, cursor, options) => {
                calls += 1;
                if (calls === 1) throw new ProviderAuthError({ provider: 'fake', operation: 'mail-list', status: 401, code: 'unauthorized' });
                return adapter.listNew(ctx, cursor, options);
            },
        });
        assert.equal((await runTeamMailbox(target(), deps)).status, 'done');
        assert.deepEqual(tokens, ['token', 'invalidated', 'token']);
    });

    it('the job runs each due mailbox', async () => {
        const { deps } = harness();
        fakeMail.add(MAILBOX, message(), message({ from: { email: 'meera@other.in' } }));
        assert.deepEqual(await runHelpdeskMail(deps), { mailboxes: 1, opened: 2, replies: 0 });
    });
});

describe('ticket fields and acknowledgement sender', () => {
    it('a stored mobile the ticket refuses is dropped rather than losing the email', () => {
        const fields = newTicketFields({
            from: { email: 'ravi@customer.in' },
            subject: 'Help',
            body: '',
            contact: { id: 'c', name: 'Ravi', organizationName: 'ACME', mobile: '12' },
            teamId: 7,
            dueDate: '2026-12-14T11:30',
            followUpOf: null,
        });
        const input = toTicketInput(fields);
        assert.equal(input.contactNumber, undefined);
        assert.equal(input.problemReported, 'Help');
    });

    it('Gmail on the same domain sends from the team address; otherwise Reply-To it', () => {
        assert.deepEqual(ackSender({ provider: 'gmail', fromEmail: 'crm@nandiniinfosys.com' }, MAILBOX), { fromEmail: MAILBOX, replyTo: null });
        assert.deepEqual(ackSender({ provider: 'smtp', fromEmail: 'crm@nandiniinfosys.com' }, MAILBOX), { fromEmail: null, replyTo: MAILBOX });
        assert.deepEqual(ackSender({ provider: 'gmail', fromEmail: 'crm@other.com' }, MAILBOX), { fromEmail: null, replyTo: MAILBOX });
    });
});

describe('job ticks', () => {
    it('every tick inside the sync hours; the half-hour ticks outside them', () => {
        const at = (iso: string) => new Date(iso);
        assert.equal(isHelpdeskMailTick(at('2026-12-12T20:44:00Z'), true, 'UTC'), true);
        assert.equal(isHelpdeskMailTick(at('2026-12-12T20:44:00Z'), false, 'UTC'), false);
        assert.equal(isHelpdeskMailTick(at('2026-12-12T20:30:20Z'), false, 'UTC'), true);
        assert.equal(isHelpdeskMailTick(at('2026-12-12T21:01:00Z'), false, 'UTC'), true);
        // Asia/Kolkata is UTC+5:30: 20:30 UTC is 02:00 there.
        assert.equal(isHelpdeskMailTick(at('2026-12-12T20:30:00Z'), false, 'Asia/Kolkata'), true);
        assert.equal(isHelpdeskMailTick(at('2026-12-12T20:45:00Z'), false, 'Asia/Kolkata'), false);
    });
});
