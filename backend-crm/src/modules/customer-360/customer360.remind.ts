import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { companyFormatsService } from '../company-formats/companyFormats.service.js';
import { loadConfigs } from '../dashboards/screens/screen.context.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import { formatDay } from '../notifications/notification.format.js';
import { remindersOf, sendReminder, type RemindDto } from '../pulse/pulse.remind.js';
import { canAccessRecord } from '../shared/accessControl.js';
import { loadContracts } from './customer360.contracts.js';
import { actionOf, findPending, openTickets, type FoundOurs } from './customer360.pending.js';
import { openCustomer } from './customer360.scope.js';

/**
 * The Remind button of a 360: a notification to whoever has to do one of the things we owe the customer. Only for what the
 * viewer sees pending there, and at most once in two hours for each thing, whoever asks (as in Pulse, whose reminder it is).
 */

const remindSchema = z.object({
    module: z.enum(['opportunities', 'quotations', 'contracts', 'tickets', 'activities', 'development-projects']),
    id: z.string().trim().min(1).max(50),
});

/** What each thing is called in a reminder. */
const NOUNS: Readonly<Record<FoundOurs['kind'], string>> = {
    renewal: 'Renewal quotation',
    ticket: 'Ticket',
    activity: 'Follow-up',
    followup: 'Follow-up',
    project: 'Development project',
    testing: 'Testing of a development project',
    visits: 'Visits left',
    quote: 'Quotation not sent yet',
};

/** `Ticket for Suvarna Polymers: E-invoice error, due Thu, 24 Dec.` Pure but for the date format. */
export function reminderBody({ kind, title, day }: Pick<FoundOurs, 'kind' | 'title' | 'day'>, customer: string | null, dayText: (day: string) => string): string {
    return `${NOUNS[kind]}${customer ? ` for ${customer}` : ''}${title ? `: ${title}` : ''}${day ? `, due ${dayText(day)}` : ''}.`;
}

/** POST /api/customer-360/:organizationId/remind. */
export async function remindOwner(organizationId: string, body: unknown, viewer: AuthUser, now = new Date()): Promise<RemindDto> {
    const { module, id } = remindSchema.parse(body ?? {});
    const customer = await openCustomer(organizationId, viewer, now);
    const configs = await loadConfigs();
    const [contracts, tickets] = await Promise.all([loadContracts(customer.clock, configs, customer.id), openTickets(customer)]);
    const { ours } = await findPending(
        customer,
        configs,
        (contracts.get(customer.id) ?? []).filter((contract) => canAccessRecord(viewer, contract, 'contracts')),
        tickets,
    );
    // A contract can have two: its renewal to quote, and visits left.
    const items = ours.filter((one) => one.module === module && one.id === id && actionOf(customer, one) === 'remind');
    if (items.length === 0) throw HttpError.badRequest('This is done or moved by now. Refresh the page.');
    const before = (await remindersOf([{ module, id }], now)).get(`${module}:${id}`);
    if (before) return { remindedAt: before.toISOString() };

    const [owner] = splitOwners(items[0].ownerText);
    const person = await prisma.user.findFirst({ where: { username: owner, isActive: true }, select: { username: true } });
    if (!person) throw HttpError.badRequest('This person is no longer active in the CRM. Give the record to somebody else.');
    const formats = await companyFormatsService.load();
    const text = items.map((item) => reminderBody(item, customer.name, (day) => formatDay(day, formats))).join(' ');
    return sendReminder({ username: person.username, body: text, entityModule: module, entityId: id }, viewer, now);
}
