import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { activityScopeWhere } from '../activities/activity.access.js';
import { clockAt, optionsOf, type Clock, type Configs } from '../dashboards/screens/screen.context.js';
import { FOLLOWUP_TYPE_CATEGORY_KEY } from '../form-configs/formConfig.defaults.js';
import { ticketScopeWhere } from '../helpdesk-teams/helpdeskTeam.access.js';
import type { PermissionModule } from '../roles/permissions.js';
import { accessLevel, assertRecordAccess, buildAccessScopeWhere, canDo } from '../shared/accessControl.js';

/**
 * Whose 360 it is, who asks, and which of the customer's records they see: each module's own rule for opening a record.
 * A record belongs to the customer when it is linked to the organization; an activity of any of its records is.
 */

export interface Customer {
    id: string;
    name: string;
    natureOfBusiness: string | null;
    assignedTo: string | null;
    createdBy: string;
    createdAt: Date;
    user: AuthUser;
    clock: Clock;
}

/** The organization, as opening its page finds it: 404 when it is gone, 403 when the viewer may not open it. */
export async function openCustomer(organizationId: string, user: AuthUser, now: Date): Promise<Customer> {
    const row = await prisma.organization.findFirst({
        where: { id: organizationId, isDeleted: false },
        select: { id: true, organizationName: true, natureOfBusiness: true, assignedTo: true, createdBy: true, createdAt: true },
    });
    if (!row) throw HttpError.notFound('Organization not found');
    assertRecordAccess(user, row, 'organizations');
    const clock = clockAt(now);
    return { id: row.id, name: row.organizationName, natureOfBusiness: row.natureOfBusiness, assignedTo: row.assignedTo, createdBy: row.createdBy, createdAt: row.createdAt, user, clock };
}

export const opens = ({ user }: Pick<Customer, 'user'>, module: PermissionModule): boolean => canDo(user, module, 'view');

/** The modules the numbers and lists are made of. */
const COUNTED = ['opportunities', 'quotations', 'contracts', 'tickets', 'activities', 'development-projects', 'contacts'] as const satisfies readonly PermissionModule[];

/** Whether the role opens only some of the records of a module it opens. */
export const isPartial = ({ user }: Pick<Customer, 'user'>): boolean => COUNTED.some((module) => canDo(user, module, 'view') && accessLevel(user, module, 'view') !== 'all');

/** All of the customer's records of a module, whoever may open them: for facts about the customer. */
export const ofCustomer = ({ id }: Pick<Customer, 'id'>) => ({ organizationId: id, isDeleted: false });

type OwnedModule = 'opportunities' | 'quotations' | 'contracts' | 'development-projects' | 'contacts';

/** The customer's records of a module that the viewer may open. */
export const recordsOf = (customer: Customer, module: OwnedModule) => ({ ...ofCustomer(customer), AND: [buildAccessScopeWhere(customer.user, 'assignedTo', module)] });

export const ticketsOf = (customer: Customer): Prisma.TicketWhereInput => ({ ...ofCustomer(customer), AND: [ticketScopeWhere(customer.user)] });

export const activitiesOf = (customer: Customer): Prisma.ActivityWhereInput => ({ ...ofCustomer(customer), AND: [activityScopeWhere(customer.user)] });

/** What a Followup Type is, by the icon the admin gave it: that stays when the option is renamed. */
export interface FollowupTypes {
    iconOf: (type: string | null | undefined) => string | null;
    /** The types that are a talk with the customer: a call, a meeting, a visit, a chat. Not a task, a note or an email. */
    talks: string[];
    visits: string[];
    tasks: string[];
}

const NO_TALK = new Set(['task', 'note', 'email']);

export function followupTypes(configs: Configs): FollowupTypes {
    const options = configs.categories.find(({ key }) => key === FOLLOWUP_TYPE_CATEGORY_KEY)?.options ?? [];
    const icons = new Map(options.map(({ value, meta }) => [value.trim().toLowerCase(), typeof meta?.icon === 'string' ? meta.icon : null]));
    const withIcon = (test: (icon: string | null) => boolean) => options.filter(({ meta }) => test(typeof meta?.icon === 'string' ? meta.icon : null)).map(({ value }) => value);
    return {
        iconOf: (type) => icons.get((type ?? '').trim().toLowerCase()) ?? null,
        talks: withIcon((icon) => !icon || !NO_TALK.has(icon)),
        visits: withIcon((icon) => icon === 'visit'),
        tasks: withIcon((icon) => icon === 'task'),
    };
}

/** Customer Responses that say nobody was reached: the ones the lead Rating Rules count as unanswered calls. */
export const unreachedResponses = (configs: Configs): string[] =>
    optionsOf(configs, 'leads', 'customerResponse')
        .filter(({ meta }) => (meta?.ratingRule as { rule?: unknown } | undefined)?.rule === 'unansweredCalls')
        .map(({ value }) => value);
