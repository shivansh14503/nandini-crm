import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import {
    optionalLongText,
    requiredLongText,
    booleanQuery,
    createdWithinDaysQuery,
    csvQuery,
    customFieldsSchema,
    enumWithDefault,
    optionalEmail,
    optionalPhone,
    optionalText,
    requiredPersonName,
    requiredText,
    requiredUpperText,
    requiredWallClock,
    textWithDefault,
} from '../../validators/common.js';

// Option lists from frontend-crm/src/types/ticket.types.ts.
export const TICKET_PRIORITIES = ['Low', 'Normal', 'High', 'Urgent'] as const;
export const TICKET_STATUSES = ['New', 'Assigned', 'In Progress', 'Pending Customer', 'Escalated', 'Resolved', 'Closed'] as const;
export const TICKET_CLOSED_STATUSES: readonly string[] = ['Resolved', 'Closed'];
/** The built-in status of a ticket that waits for the customer. Not a system option: an admin may rename or remove it. */
export const TICKET_WAITING_STATUS = 'Pending Customer';
export const TICKET_SOURCES = ['Call', 'Email', 'Web Portal', 'Chat', 'In-Person', 'WhatsApp'] as const;
export const SUPPORT_TYPES = ['Free', 'Paid', 'AMC', 'Warranty'] as const;
export const SUPPORT_MODES = ['Offsite Support', 'Onsite Support', 'Remote Support (AnyDesk/TeamViewer)', 'Phone Consultation'] as const;

/** `TicketFormData` rules from frontend-crm/src/validations/ticket.schema.ts (Nature of Call is checked against the master). */
export const ticketInputSchema = z.object({
    amcFlag: z.boolean().default(false),
    ticketSubject: optionalText('Ticket Subject', L.title),
    organizationName: requiredUpperText('Organization Name', L.organizationName),
    contact: requiredPersonName('Contact', L.personName),
    contactNumber: optionalPhone('Contact Number'),
    // Option lists below are admin-customizable (ticket_* dropdown categories); system options keep their meaning.
    // Priority, Nature Of Call and Support Mode are admin-relaxable (the form configuration enforces them).
    ticketPriority: optionalText('Ticket Priority', 20),
    source: textWithDefault('Source', 20, 'Call'),
    supportType: textWithDefault('Support Type', 20, 'Free'),
    problemReported: requiredLongText('Problem Reported'),
    resolution: optionalLongText(),
    reasonForEscalatedCalls: optionalLongText(),
    /** May stay empty while the ticket sits with a helpdesk team (SVC-01); required otherwise (ticket.service). */
    assignedTo: optionalText('Assigned to', L.username),
    /** The helpdesk team the ticket is with (Admin › Service setup › Helpdesk Teams); `team` is its name, set by the server. */
    teamId: z.number({ error: 'Pick a Helpdesk Team from the list.' }).int().positive().nullish(),

    cloudFlag: z.boolean().default(false),
    natureOfCall: optionalText('Nature Of Call', L.option),
    accountAddress: optionalText('Account Address', L.address),
    contactEmail: optionalEmail,
    leftJob: enumWithDefault('Left Job', ['No', 'Yes'], 'No'),
    ticketStatus: textWithDefault('Ticket Status', 30, 'New'),
    dueDate: requiredWallClock('Due Date'),
    supportMode: optionalText('Support Mode', 50),
    problemObserved: optionalLongText(),
    rca: optionalLongText(),
    addDescription: optionalLongText(),

    customFields: customFieldsSchema,
});

export type TicketInput = z.infer<typeof ticketInputSchema>;

export const ticketListQuerySchema = z.object({
    ticketStatus: csvQuery,
    /** e.g. `excludeStatus=Resolved,Closed` for the Open tab. */
    excludeStatus: csvQuery,
    ticketPriority: csvQuery,
    supportType: csvQuery,
    supportMode: csvQuery,
    organizationId: z.string().trim().max(50).optional(),
    /** Tickets raised by one contact. */
    contactId: z.string().trim().max(50).optional(),
    assignedTo: z.string().trim().max(L.username).optional(),
    teamId: z.coerce.number().int().positive().optional(),
    /** Only tickets with one of the signed-in user's helpdesk teams that nobody has taken yet. */
    teamQueue: booleanQuery,
    /** Only tickets assigned to the signed-in user. */
    mine: booleanQuery,
    /** Open tickets whose due date (business timezone) has passed. */
    overdue: booleanQuery,
    createdWithinDays: createdWithinDaysQuery,
});

export const TICKET_SORT_FIELDS = [
    'createdAt',
    'updatedAt',
    'ticketNumber',
    'ticketPriority',
    'ticketStatus',
    'dueDate',
    'assignedTo',
    'organizationName',
] as const;
