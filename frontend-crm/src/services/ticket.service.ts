import type { Ticket, TicketFormData } from '../types/ticket.types';
import { createCrudService } from './base.service';
import { createListQueryApi, type ListQuery, type ListSummary, type ListSummaryQuery } from './listQuery.service';

/** Quick view tab of the Tickets list (`'all'` = All Tickets). */
export type TicketListPill = 'my' | 'team_queue' | 'open' | 'high_priority' | 'recently_added' | 'sla_breached';
/** Tickets have no built-in cards (only an admin's scorecard): no bucket besides `'all'`. */
export type TicketListBucket = never;
export type TicketListQuery = ListQuery<TicketListPill, TicketListBucket>;
export type TicketListSummaryQuery = ListSummaryQuery<TicketListPill>;
export type TicketListSummary = ListSummary<TicketListPill>;

const baseTicketService = createCrudService<Ticket, TicketFormData, Partial<TicketFormData>>('/api/tickets');

export const ticketService = {
    ...baseTicketService,
    /** Server-side list: page, counts, export rows, ids, count and rows by id (POST /query, /summary, /export, /ids, /count, /rows). */
    ...createListQueryApi<Ticket, TicketListPill, TicketListBucket>('/api/tickets'),
};
