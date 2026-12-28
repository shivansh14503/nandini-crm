import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { parseStringArray } from '../../utils/mappers.js';
import { PLANNED_STATUS } from '../activities/activity.schedule.js';
import { recordServiceFor } from '../audit/auditActions.service.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import { runWithChangedCustomFieldsRequired } from '../form-configs/customFieldValidator.js';
import { withLeadStatus } from '../mass-actions/massUpdatePatch.js';
import { runWithQuietNotifications } from '../notifications/notification.quiet.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { lower } from './employee360.people.js';
import type { HandedModule } from './employee360.types.js';

/** The records that change hands while somebody is away (CRM-747): whose each is now, and giving it to somebody else. */

export const HANDED_MODULES = ['leads', 'opportunities', 'contracts', 'tickets', 'activities', 'development-projects'] as const satisfies readonly HandedModule[];

const ENTITIES: Readonly<Record<HandedModule, string>> = { leads: 'Lead', opportunities: 'Opportunity', contracts: 'Contract', tickets: 'Ticket', activities: 'Activity', 'development-projects': 'DevelopmentProject' };

export interface HeldRecord {
    id: string;
    assignedTo: string | null;
    createdBy: string | null;
    /** The helpdesk team of a ticket. */
    teamId: number | null;
    deleted: boolean;
    /** An activity that is done or cancelled, a ticket that is closed: it stays with who did it. */
    done: boolean;
    /** What it is about: its product categories, or a ticket's Nature of Call. */
    about: string[];
}

/** Whether the record is this person's, and nobody else's besides. */
export const isOnly = (assignedTo: string | null, username: string): boolean => {
    const owners = splitOwners(assignedTo);
    return owners.length === 1 && owners[0] === lower(username);
};

export const recordKey = (module: string, id: string) => `${module}:${id.toLowerCase()}`;

async function heldOf(module: HandedModule, ids: string[]): Promise<HeldRecord[]> {
    const where = { id: { in: ids } };
    const whose = { id: true, assignedTo: true, createdBy: true, isDeleted: true } as const;
    const held = ({ isDeleted, ...row }: { id: string; assignedTo: string | null; createdBy: string | null; isDeleted: boolean }, own: Partial<HeldRecord> = {}): HeldRecord => ({ ...row, teamId: null, deleted: isDeleted, done: false, about: [], ...own });
    switch (module) {
        case 'leads':
            return (await prisma.lead.findMany({ where, select: { ...whose, productCategoryJson: true } })).map(({ productCategoryJson, ...row }) => held(row, { about: parseStringArray(productCategoryJson) }));
        case 'opportunities':
            return (await prisma.opportunity.findMany({ where, select: { ...whose, productCategoryJson: true } })).map(({ productCategoryJson, ...row }) => held(row, { about: parseStringArray(productCategoryJson) }));
        case 'contracts':
            return (await prisma.contract.findMany({ where, select: whose })).map((row) => held(row));
        case 'tickets':
            return (await prisma.ticket.findMany({ where, select: { ...whose, teamId: true, ticketStatus: true, natureOfCall: true } })).map(({ teamId, ticketStatus, natureOfCall, ...row }) =>
                held(row, { teamId, done: (TICKET_CLOSED_STATUSES as readonly string[]).includes(ticketStatus), about: natureOfCall?.trim() ? [natureOfCall.trim()] : [] }),
            );
        case 'activities':
            return (await prisma.activity.findMany({ where, select: { ...whose, status: true } })).map(({ status, ...row }) => held(row, { done: status !== PLANNED_STATUS }));
        case 'development-projects':
            return (await prisma.developmentProject.findMany({ where, select: whose })).map((row) => held(row));
    }
}

/** The records as they are now, by `recordKey`. One that is gone for good is missing. */
export async function heldRecords(records: readonly { module: HandedModule; id: string }[]): Promise<Map<string, HeldRecord>> {
    const byModule = [...Map.groupBy(records, ({ module }) => module)];
    const found = await Promise.all(byModule.map(async ([module, its]) => (await heldOf(module, [...new Set(its.map(({ id }) => id))])).map((record) => [recordKey(module, record.id), record] as const)));
    return new Map(found.flat());
}

/**
 * Makes `username` the record's Assigned To, as `user` would on its form: the module's own service decides whether they may,
 * and does what follows from it. Nobody is told of each record: who hands them over tells of all at once.
 */
export async function assignRecord(module: HandedModule, id: string, username: string, user: AuthUser): Promise<void> {
    const service = recordServiceFor(ENTITIES[module])!;
    // Read here and not by the service, which would note the record as one that `user` opened.
    const lead = module === 'leads' ? await prisma.lead.findUnique({ where: { id }, select: { status: true } }) : null;
    const patch = withLeadStatus(module, lead ?? {}, { assignedTo: username });
    // Only what changes is checked: a duplicate or an empty required field the record has had for long keeps it from nobody.
    await runWithQuietNotifications(() => runWithChangedCustomFieldsRequired(() => runWithDuplicatePolicy({ updateMode: 'changedOnly' }, () => service.update(id, patch, user))));
}
