import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../config/fieldLimits';
import { configurableOption, customFieldsSchema, optionalLongText, optionalString, optionalText, requiredLongText, requiredString, requiredText, zodEmailOptional, zodPhoneOptional } from './common';
import { getNatureOfCalls } from '../services/masterData.store';

const ticketFormObject = z.object({
    // Overview — left column
    amcFlag: z.boolean().default(false),
    ticketSubject: optionalText('Ticket Subject', L.title),
    organizationName: requiredText('Organization Name', L.organizationName),
    contact: requiredText('Contact', L.personName),
    contactNumber: zodPhoneOptional,
    // Priority / source / support type / status / mode options are admin-customizable (ticket_* dropdowns).
    // Priority, Nature Of Call and Support Mode are required by the form configuration (admin-relaxable).
    ticketPriority: optionalString,
    source: configurableOption('Source', 'Call'),
    supportType: configurableOption('Support Type', 'Free'),
    problemReported: requiredLongText('Problem Reported'),
    resolution: optionalLongText,
    reasonForEscalatedCalls: optionalLongText,
    // May stay empty while a helpdesk team holds the ticket (see the refinement below).
    assignedTo: optionalString,
    team: optionalString,
    teamId: z.number().int().positive().nullish(),

    // Overview — right column
    cloudFlag: z.boolean().default(false),
    natureOfCall: optionalString.refine(
        (v) => !v || getNatureOfCalls().some((n) => n.name.toLowerCase() === v.toLowerCase()),
        { message: 'Select a Nature Of Call from the list.' }
    ),
    accountAddress: optionalText('Account Address', L.address),
    contactEmail: zodEmailOptional,
    leftJob: z.enum(['No', 'Yes']).default('No'),
    ticketStatus: configurableOption('Ticket Status', 'New'),
    dueDate: requiredString('Due Date').refine((v) => !Number.isNaN(new Date(v).getTime()), {
        message: 'Due Date must be a valid date and time.',
    }),
    supportMode: optionalString,
    problemObserved: optionalLongText,
    rca: optionalLongText,
    addDescription: optionalLongText,

    /** Admin-defined custom field values (validated against the form configuration by useRhfForm). */
    customFields: customFieldsSchema,
});

/** A ticket needs a person or a helpdesk team: Assigned to may stay empty only while a team holds the ticket (SVC-01). */
export const ticketFormSchema = ticketFormObject.refine((v) => Boolean(v.teamId) || Boolean(v.assignedTo?.trim()), {
    path: ['assignedTo'],
    message: 'Assigned to is required, unless a Helpdesk Team is picked.',
});

/**
 * New tickets while ticket auto-assignment is on (AUT-02): Assigned to may be left blank, and the rules pick the person
 * or the team (backend `withAutoAssignMarker`). Everything else as {@link ticketFormSchema}.
 */
export const ticketAutoAssignFormSchema = ticketFormObject;

export type TicketFormSchemaType = z.infer<typeof ticketFormSchema>;
