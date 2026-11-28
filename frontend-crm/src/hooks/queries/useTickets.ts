import { ticketService, type TicketListQuery, type TicketListSummaryQuery } from '@/services/ticket.service';
import { createEntityHooks } from './createEntityHooks';
import { queryKeys } from './queryKeys';
import { useServerListPage, useServerListSummary } from './useServerList';

const ticketHooks = createEntityHooks(queryKeys.tickets, ticketService);

export const useTickets = ticketHooks.useList;
export const usePaginatedTickets = ticketHooks.usePaginatedList;
export const useTicket = ticketHooks.useDetail;
export const useCreateTicket = ticketHooks.useCreate;
export const useUpdateTicket = ticketHooks.useUpdate;
export const useDeleteTicket = ticketHooks.useDelete;
export const useBulkDeleteTickets = ticketHooks.useBulkDelete;

/**
 * One page of the Tickets list from the server (filters, tab, card, search and sort run in SQL). Keeps the previous
 * page on screen while the next one loads. Under `tickets › list`, so every ticket write refreshes it.
 */
export function useTicketListPage(body: TicketListQuery, options: { enabled?: boolean } = {}) {
    return useServerListPage(queryKeys.tickets.lists(), ticketService, body, options);
}

/** Tab and card counts of the Tickets list. */
export function useTicketListSummary(body: TicketListSummaryQuery, options: { enabled?: boolean } = {}) {
    return useServerListSummary(queryKeys.tickets.lists(), ticketService, body, options);
}
