export type TicketFilterTab = 'all' | 'my' | 'team_queue' | 'open' | 'high_priority' | 'recently_added';

export type TicketSortField =
    | 'ticketNumber'
    | 'organizationName'
    | 'contact'
    | 'ticketPriority'
    | 'ticketStatus'
    | 'natureOfCall'
    | 'dueDate'
    | 'team'
    | 'assignedTo';
