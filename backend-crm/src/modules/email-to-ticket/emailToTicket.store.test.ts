import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { cacheService } from '../../services/cache.service.js';
import { EMAIL_TICKET_ACTOR } from './emailToTicket.engine.js';
import { prismaTicketMailStore, type IncomingEmail } from './emailToTicket.store.js';
import type { TicketInput } from '../tickets/ticket.validator.js';

/** What a ticket that came by email leaves behind it: the lists and dashboards show it as soon as it is saved, like one opened in the CRM. */

const transaction = prisma.$transaction;
const EMAIL = {} as IncomingEmail;

/** The write itself answers `saved`; answers what is dropped after it. */
function answering(saved: unknown): string[] {
    const dropped: string[] = [];
    Object.defineProperty(prisma, '$transaction', { value: async () => (dropped.push('commit'), saved), configurable: true, writable: true });
    mock.method(cacheService, 'invalidateEntityCaches', async (entity: string) => void dropped.push(entity));
    return dropped;
}

describe('email to ticket and what is cached', () => {
    afterEach(() => {
        Object.defineProperty(prisma, '$transaction', { value: transaction, configurable: true, writable: true });
        mock.restoreAll();
    });

    it('shows a ticket opened by an email at once', async () => {
        const opened = { id: 't1', ticketNumber: 'TKT-1', assignedTo: '', emailId: 'e1' };
        const dropped = answering(opened);
        assert.deepEqual(await prismaTicketMailStore.saveOpened({} as TicketInput, EMAIL, [], EMAIL_TICKET_ACTOR), opened);
        assert.deepEqual(dropped, ['commit', 'tickets']);
    });

    it('shows one that a reply reopened at once, and keeps the caches when a reply changes nothing about its ticket', async () => {
        const reply = (reopened: boolean) => ({ emailId: 'e2', reopened, assignedTo: 'asha' });
        const reopened = answering(reply(true));
        assert.deepEqual(await prismaTicketMailStore.saveReply('t1', EMAIL, [], EMAIL_TICKET_ACTOR), reply(true));
        assert.deepEqual(reopened, ['commit', 'tickets']);
        mock.restoreAll();
        const joined = answering(reply(false));
        await prismaTicketMailStore.saveReply('t1', EMAIL, [], EMAIL_TICKET_ACTOR);
        assert.deepEqual(joined, ['commit']);
        mock.restoreAll();
        // The ticket was closed or deleted meanwhile.
        const refused = answering(null);
        assert.equal(await prismaTicketMailStore.saveReply('t1', EMAIL, [], EMAIL_TICKET_ACTOR), null);
        assert.deepEqual(refused, ['commit']);
    });
});
