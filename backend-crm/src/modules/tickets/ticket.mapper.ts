import type { Prisma, Ticket, TicketSla } from '../../generated/prisma/client.js';
import { toTicketSlaDto, type TicketSlaDto } from '../sla/sla.dto.js';

/** A ticket row with its helpdesk team's name (and, on reads, its SLA timer). */
export type TicketRow = Ticket & { team?: { name: string } | null; sla?: TicketSla | null };

/** What every ticket write and audit reads: the SLA timer is left out, so it never shows up as a change of the ticket. */
export const TICKET_INCLUDE = { team: { select: { name: true } } } as const;
/** What the list, the drawer and the record page read: also the SLA timer (AUT-04). */
export const TICKET_READ_INCLUDE = { ...TICKET_INCLUDE, sla: true } as const;
import { fromWallClock, nullable, parseCustomFields, serializeCustomFields, text, toIso, toWallClock } from '../../utils/mappers.js';
import type { TicketInput } from './ticket.validator.js';

/** `Ticket` from frontend-crm/src/types/ticket.types.ts, plus the resolved organization / contact links. */
export interface TicketDto {
    id: string;
    ticketNumber: string;
    amcFlag: boolean;
    ticketSubject: string;
    organizationName: string;
    organizationId?: string;
    contact: string;
    contactId?: string;
    contactNumber: string;
    ticketPriority: string;
    source: string;
    supportType: string;
    problemReported: string;
    resolution: string;
    reasonForEscalatedCalls: string;
    /** Empty while the ticket sits with its helpdesk team and nobody has taken it. */
    assignedTo: string;
    /** The helpdesk team's name; empty when the ticket is with none. */
    team: string;
    teamId?: number;
    cloudFlag: boolean;
    natureOfCall: string;
    accountAddress: string;
    contactEmail: string;
    leftJob: string;
    ticketStatus: string;
    /** Wall-clock `YYYY-MM-DDTHH:mm`, exactly as entered. */
    dueDate: string;
    supportMode: string;
    problemObserved: string;
    rca: string;
    addDescription: string;
    createdAt: string;
    updatedAt: string;
    createdBy: string;
    /** Username of the last editor; empty until the record is first modified. */
    updatedBy: string;
    /** Admin-defined custom field values keyed by FormFieldDefinition.fieldKey. */
    customFields: Record<string, unknown>;
    /** The SLA timer (AUT-04), on reads only; null when no SLA policy covers the ticket. */
    sla?: TicketSlaDto | null;
}

export function toTicketDto(row: TicketRow): TicketDto {
    return {
        id: row.id,
        ticketNumber: row.ticketNumber,
        amcFlag: row.amcFlag,
        ticketSubject: text(row.ticketSubject),
        organizationName: row.organizationName,
        organizationId: row.organizationId ?? undefined,
        contact: row.contact,
        contactId: row.contactId ?? undefined,
        contactNumber: text(row.contactNumber),
        ticketPriority: text(row.ticketPriority),
        source: row.source,
        supportType: row.supportType,
        problemReported: row.problemReported,
        resolution: text(row.resolution),
        reasonForEscalatedCalls: text(row.reasonForEscalatedCalls),
        assignedTo: row.assignedTo,
        team: row.team?.name ?? '',
        teamId: row.teamId ?? undefined,
        cloudFlag: row.cloudFlag,
        natureOfCall: text(row.natureOfCall),
        accountAddress: text(row.accountAddress),
        contactEmail: text(row.contactEmail),
        leftJob: row.leftJob,
        ticketStatus: row.ticketStatus,
        dueDate: toWallClock(row.dueDate),
        supportMode: text(row.supportMode),
        problemObserved: text(row.problemObserved),
        rca: text(row.rca),
        addDescription: text(row.addDescription),
        createdAt: toIso(row.createdAt),
        updatedAt: toIso(row.updatedAt),
        createdBy: row.createdBy,
        updatedBy: row.updatedBy ?? '',
        customFields: parseCustomFields(row.customDataJson),
        ...(row.sla !== undefined ? { sla: row.sla ? toTicketSlaDto(row.sla) : null } : {}),
    };
}

export function toTicketData(
    input: TicketInput,
    resolved: { natureOfCall: string | null; organizationId: string | null; contactId: string | null },
): Omit<Prisma.TicketUncheckedCreateInput, 'ticketNumber' | 'createdBy'> {
    return {
        customDataJson: serializeCustomFields(input.customFields),
        amcFlag: input.amcFlag,
        cloudFlag: input.cloudFlag,
        ticketSubject: nullable(input.ticketSubject),
        organizationName: input.organizationName,
        organizationId: resolved.organizationId,
        contact: input.contact,
        contactId: resolved.contactId,
        contactNumber: input.contactNumber ?? null,
        contactEmail: input.contactEmail ?? null,
        ticketPriority: nullable(input.ticketPriority),
        source: input.source,
        supportType: input.supportType,
        supportMode: nullable(input.supportMode),
        natureOfCall: resolved.natureOfCall,
        ticketStatus: input.ticketStatus,
        dueDate: fromWallClock(input.dueDate),
        problemReported: input.problemReported,
        problemObserved: nullable(input.problemObserved),
        resolution: nullable(input.resolution),
        reasonForEscalatedCalls: nullable(input.reasonForEscalatedCalls),
        rca: nullable(input.rca),
        addDescription: nullable(input.addDescription),
        accountAddress: nullable(input.accountAddress),
        leftJob: input.leftJob,
        assignedTo: input.assignedTo ?? '',
        teamId: input.teamId ?? null,
    };
}
