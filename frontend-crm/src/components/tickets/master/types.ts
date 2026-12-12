export type TicketFilterTab = 'all' | 'my' | 'team_queue' | 'open' | 'high_priority' | 'recently_added' | 'sla_breached';

export type TicketSortField =
    | 'ticketNumber'
    | 'organizationName'
    | 'contact'
    | 'ticketPriority'
    | 'ticketStatus'
    | 'natureOfCall'
    | 'dueDate'
    | 'sla'
    | 'team'
    | 'assignedTo';
