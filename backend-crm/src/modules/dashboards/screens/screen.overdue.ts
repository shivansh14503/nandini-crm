import { prisma } from '../../../config/prisma.js';
import type { Prisma } from '../../../generated/prisma/client.js';
import { fromDateOnly, toDateOnly } from '../../../utils/mappers.js';
import { zonedDayOf, zonedStartOfDay } from '../../../utils/zonedTime.js';
import { activityScopeWhere } from '../../activities/activity.access.js';
import { leadFollowupWhere, opportunityFollowupWhere } from '../../activities/activity.calendar.js';
import { loadRatingConfig } from '../../leads/lead.followUp.js';
import { overdueActivitiesWhere } from '../../notifications/morningSummary.service.js';
import { canAccessRecord } from '../../shared/accessControl.js';
import { lockedParentIds } from '../../sub-opportunities/subOpportunity.core.js';
import { splitOwners } from '../dashboard.filters.js';
import { assignedToOf } from '../dashboard.run.js';
import { countedOf, type Asked } from './screen.context.js';
import { presentRows, withState } from './screen.rows.js';
import type { RecordSet } from './screen.sets.js';
import type { RecordRowDto } from './screen.types.js';

/**
 * Overdue work, as the morning email lists it: planned activities that were over before today, and the open leads and
 * opportunities whose follow-up was due before today (a follow-up counts once, on its record, not on the activity it
 * put on the calendar). Today, Team and the records panel all count it here.
 */

const OVERDUE_MODULES = ['activities', 'leads', 'opportunities'] as const;
export type OverdueModule = (typeof OVERDUE_MODULES)[number];

export interface OverdueItem {
    module: OverdueModule;
    id: string;
    /** Assigned To as stored. */
    owner: string;
    createdBy: string;
    /** When it should have happened; null for a whole day. */
    at: Date | null;
    /** The business day it was due. */
    day: string;
    /** Its Followup Type. */
    type: string | null;
}

/** Items read of each kind, the oldest first; the total still counts them all. */
const OVERDUE_SCAN = 1000;

interface Wheres {
    activities: Prisma.ActivityWhereInput;
    leads: Prisma.LeadWhereInput;
    opportunities: Prisma.OpportunityWhereInput;
}

async function overdueWheres({ user, owners, clock }: Asked): Promise<Wheres> {
    const before = { lt: fromDateOnly(clock.day) };
    const { closingStatuses } = await loadRatingConfig(prisma);
    return {
        activities: { AND: [overdueActivitiesWhere(owners, zonedStartOfDay(clock.day, clock.timeZone)), activityScopeWhere(user, 'list')] },
        leads: leadFollowupWhere(user, { users: owners }, closingStatuses, before),
        opportunities: opportunityFollowupWhere(user, { users: owners }, before),
    };
}

/**
 * How much overdue work there is, and how much each person has, by username in lower case: a shared record counts for
 * each of its owners, and once in the total.
 */
export async function overdueCounts(asked: Asked): Promise<{ total: number; byOwner: Map<string, number> }> {
    const where = await overdueWheres(asked);
    const by = { by: ['assignedTo'] as ['assignedTo'], _count: { _all: true } as const };
    const groups = (
        await Promise.all([
            prisma.activity.groupBy({ ...by, where: where.activities }),
            prisma.lead.groupBy({ ...by, where: where.leads }),
            prisma.opportunity.groupBy({ ...by, where: where.opportunities }),
        ])
    ).flat();
    const counts = new Map<string, number>();
    for (const group of groups) for (const owner of splitOwners(group.assignedTo)) counts.set(owner, (counts.get(owner) ?? 0) + group._count._all);
    return { total: groups.reduce((sum, group) => sum + group._count._all, 0), byOwner: counts };
}

interface Read<Row> {
    total: number;
    /** The first `OVERDUE_SCAN` of them. */
    rows: Row[];
}

/**
 * The overdue work of one module. What was asked of its records is no part of the `where` it is read with, so then all of it
 * is read, and only what counts is kept.
 */
async function readOverdue<Row extends { id: string }>(asked: Asked, module: OverdueModule, count: () => Promise<number>, read: (take?: number) => Promise<Row[]>): Promise<Read<Row>> {
    if (!asked.records[module]?.tests) {
        const [total, rows] = await Promise.all([count(), read(OVERDUE_SCAN)]);
        return { total, rows };
    }
    const all = await read();
    const counts = await countedOf(
        asked,
        module,
        all.map(({ id }) => id),
    );
    const rows = all.filter(({ id }) => counts(id));
    return { total: rows.length, rows: rows.slice(0, OVERDUE_SCAN) };
}

/** The overdue work of `modules`, the oldest first, and how much there is. */
export async function overdueItems(asked: Asked, modules: readonly OverdueModule[] = OVERDUE_MODULES): Promise<{ total: number; items: OverdueItem[] }> {
    const where = await overdueWheres(asked);
    const select = { id: true, assignedTo: true, createdBy: true, followupType: true } as const;
    const orderBy = [{ nextFollowupDate: 'asc' as const }, { id: 'asc' as const }];
    const none = { total: 0, rows: [] };
    const [activities, leads, deals] = await Promise.all([
        modules.includes('activities')
            ? readOverdue(
                  asked,
                  'activities',
                  () => prisma.activity.count({ where: where.activities }),
                  (take) => prisma.activity.findMany({ where: where.activities, select: { ...select, startAt: true, allDay: true }, orderBy: [{ startAt: 'asc' }, { id: 'asc' }], take }),
              )
            : none,
        modules.includes('leads')
            ? readOverdue(
                  asked,
                  'leads',
                  () => prisma.lead.count({ where: where.leads }),
                  (take) => prisma.lead.findMany({ where: where.leads, select: { ...select, nextFollowupDate: true }, orderBy, take }),
              )
            : none,
        modules.includes('opportunities')
            ? readOverdue(
                  asked,
                  'opportunities',
                  () => prisma.opportunity.count({ where: where.opportunities }),
                  (take) => prisma.opportunity.findMany({ where: where.opportunities, select: { ...select, nextFollowupDate: true }, orderBy, take }),
              )
            : none,
    ]);
    const followup =
        (module: OverdueModule) =>
        (row: (typeof leads.rows)[number]): OverdueItem => ({ module, id: row.id, owner: row.assignedTo, createdBy: row.createdBy, at: null, day: toDateOnly(row.nextFollowupDate), type: row.followupType });
    const items: OverdueItem[] = [
        ...activities.rows.map((row): OverdueItem => ({
            module: 'activities',
            id: row.id,
            owner: row.assignedTo,
            createdBy: row.createdBy,
            at: row.allDay ? null : row.startAt,
            // Overdue activities always have a start (`overdueActivitiesWhere`).
            day: row.startAt ? zonedDayOf(row.startAt, asked.clock.timeZone) : asked.clock.day,
            type: row.followupType,
        })),
        ...leads.rows.map(followup('leads')),
        ...deals.rows.map(followup('opportunities')),
    ];
    return { total: activities.total + leads.total + deals.total, items: items.sort((a, b) => a.day.localeCompare(b.day) || (a.at?.getTime() ?? 0) - (b.at?.getTime() ?? 0) || a.id.localeCompare(b.id)) };
}

/**
 * A lead's or opportunity's follow-up as a row: its own kind and day, and recording it (on the record's form) for
 * someone who may change the record (not one locked for them by its sub-opportunities, CRM-694: `locked`).
 */
export function asFollowup(row: RecordRowDto, item: Pick<OverdueItem, 'module' | 'owner' | 'createdBy' | 'type'>, user: Asked['user'], locked: ReadonlySet<string>): RecordRowDto {
    if (item.module === 'activities') return row;
    const mayEdit = canAccessRecord(user, { assignedTo: item.owner, createdBy: item.createdBy }, item.module, 'edit') && !(item.module === 'opportunities' && locked.has(row.id));
    return { ...row, type: item.type, actions: mayEdit ? ['followup'] : [] };
}

/** The opportunities among `items` the viewer can't record a follow-up on: locked by their sub-opportunities (CRM-694). */
export const lockedDeals = (items: readonly { module: string; id: string }[], user: Asked['user']): Promise<Set<string>> =>
    lockedParentIds(
        prisma,
        user,
        items.filter(({ module }) => module === 'opportunities').map(({ id }) => id),
    );

/** Overdue items as rows, in the items' order. */
export async function presentOverdue(items: readonly OverdueItem[], asked: Asked): Promise<RecordRowDto[]> {
    const rows = (
        await Promise.all(
            OVERDUE_MODULES.map((module) =>
                presentRows(
                    module,
                    items.filter((item) => item.module === module).map((item) => item.id),
                    asked,
                ),
            ),
        )
    ).flat();
    const locked = await lockedDeals(items, asked.user);
    const rowOf = new Map(rows.map((row) => [row.key.toLowerCase(), row]));
    return items.flatMap((item) => {
        const row = rowOf.get(`${item.module}:${item.id}`.toLowerCase());
        return row ? [withState(asFollowup(row, item, asked.user, locked), { state: 'late', tone: 'bad', at: item.at?.toISOString() ?? null, day: item.at ? null : item.day })] : [];
    });
}

/** The page's people narrowed to the person pressed in a breakdown. */
async function narrowOwners(owners: string[] | null, where: readonly { field: string; value: string }[]): Promise<string[] | null> {
    const pressed = where.filter(({ field }) => field === 'owner').map(({ value }) => value.trim());
    if (pressed.length === 0) return owners;
    const held = new Set(owners?.map((owner) => owner.trim().toLowerCase()));
    return (await assignedToOf(pressed)).filter((value) => owners === null || held.has(value.trim().toLowerCase()));
}

export const OVERDUE_SET: RecordSet = {
    modules: OVERDUE_MODULES,
    money: false,
    fields: ['owner'],
    async list(asked) {
        const { total, items } = await overdueItems({ ...asked, owners: await narrowOwners(asked.owners, asked.where) });
        const from = (asked.page - 1) * asked.limit;
        return { count: total, amount: 0, rows: await presentOverdue(items.slice(from, from + asked.limit), asked) };
    },
};
