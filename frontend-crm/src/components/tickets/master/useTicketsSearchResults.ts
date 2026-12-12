import { useMemo } from 'react';
import { useShowRecordNumber } from '@/hooks/queries/useDocumentSeries';
import { findCrmUser } from '@/services/masterData.store';
import { TICKET_PRIORITIES, TICKET_STATUSES, isTicketOpen, type Ticket } from '@/types/ticket.types';
import type { TicketFilterTab, TicketSortField } from './types';

const NO_ROWS: Ticket[] = [];
const RECENTLY_ADDED_DAYS = 7;
const DAY_MS = 86400000;

const isHighPriority = (t: Ticket) => t.ticketPriority === 'High' || t.ticketPriority === 'Urgent';
const assigneeName = (username: string) => findCrmUser(username)?.name || username;

/** A clock of the ticket's SLA timer missed its target (as the server's `sla_breached` tab). */
function slaBreached(t: Ticket, now: number): boolean {
    if (t.sla?.state === 'breached') return true;
    if (!t.sla || t.sla.paused) return false;
    return [t.sla.response, t.sla.resolve].some((c) => c && !c.doneAt && c.dueAt && new Date(c.dueAt).getTime() < now);
}

/** The SLA column's order: the due time of the clock still running; nothing running last. */
function slaDue(t: Ticket): number {
    const sla = t.sla;
    if (!sla || sla.paused) return Number.MAX_SAFE_INTEGER;
    const running = [sla.response, sla.resolve].find((c) => c && !c.doneAt && c.dueAt);
    return running?.dueAt ? new Date(running.dueAt).getTime() : Number.MAX_SAFE_INTEGER;
}

/**
 * Whether a ticket is in a quick view tab (the search results only; the list asks the server, ticket.listQuery.ts).
 */
export function ticketInTab(t: Ticket, tab: TicketFilterTab, currentUsername: string, now: number, myTeams: readonly number[] = []): boolean {
    switch (tab) {
        case 'my':
            return t.assignedTo === currentUsername;
        case 'team_queue':
            return !t.assignedTo && typeof t.teamId === 'number' && myTeams.includes(t.teamId);
        case 'open':
            return isTicketOpen(t);
        case 'high_priority':
            return isHighPriority(t);
        case 'recently_added':
            return now - new Date(t.createdAt).getTime() <= RECENTLY_ADDED_DAYS * DAY_MS;
        case 'sla_breached':
            return isTicketOpen(t) && slaBreached(t, now);
        default:
            return true;
    }
}

/** Sort keys that aren't plain alphabetical: priority/status by workflow order, due date chronologically. */
const sortValue = (t: Ticket, field: string): string | number => {
    switch (field as TicketSortField) {
        case 'ticketPriority':
            return TICKET_PRIORITIES.indexOf(t.ticketPriority);
        case 'ticketStatus':
            return TICKET_STATUSES.indexOf(t.ticketStatus);
        case 'dueDate':
            return t.dueDate ? new Date(t.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
        case 'sla':
            return slaDue(t);
        case 'ticketNumber':
            return parseInt(t.ticketNumber.replace(/\D/g, ''), 10) || 0;
        case 'assignedTo':
            return assigneeName(t.assignedTo).toLowerCase();
        default:
            return ((t as unknown as Record<string, unknown>)[field] || '').toString().toLowerCase();
    }
};

/**
 * The Tickets table inside the global search results: the matched records (a handful, already loaded, narrowed by
 * the tab and card) searched, sorted and paged in the browser. The Tickets list itself does all of this on the
 * server (POST /api/tickets/query).
 */
export function useTicketsSearchResults({
    rows,
    enabled,
    searchQuery,
    sortField,
    sortOrder,
    page,
    rowsPerPage,
}: {
    /** The matched records left by the Filter dialog, the tab and the card. */
    rows: Ticket[];
    enabled: boolean;
    searchQuery: string;
    sortField: string;
    sortOrder: 'asc' | 'desc';
    /** Zero-based. */
    page: number;
    rowsPerPage: number;
}) {
    const showNumber = useShowRecordNumber();
    const sortedRows = useMemo(() => {
        if (!enabled) return NO_ROWS;
        const q = searchQuery.toLowerCase().trim();
        const matched = q
            ? rows.filter((t) =>
                  [
                      showNumber('ticket') ? t.ticketNumber : '',
                      t.ticketSubject,
                      t.organizationName,
                      t.contact,
                      t.contactNumber,
                      t.natureOfCall,
                      t.ticketStatus,
                      t.assignedTo,
                      assigneeName(t.assignedTo),
                  ].some((v) => (v || '').toLowerCase().includes(q))
              )
            : rows;
        const dir = sortOrder === 'asc' ? 1 : -1;
        return [...matched].sort((a, b) => {
            const va = sortValue(a, sortField);
            const vb = sortValue(b, sortField);
            if (va < vb) return -dir;
            if (va > vb) return dir;
            return 0;
        });
    }, [enabled, rows, searchQuery, showNumber, sortField, sortOrder]);

    const pageRows = useMemo(() => sortedRows.slice(page * rowsPerPage, page * rowsPerPage + rowsPerPage), [sortedRows, page, rowsPerPage]);
    return { sortedRows, pageRows, total: sortedRows.length };
}
