import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { fromDateOnly, toDateOnly } from '../../utils/mappers.js';
import { addDays, daysBetween } from '../../utils/zonedTime.js';
import { businessToday } from '../../validators/notInPast.js';
import { CONTRACT_EXPIRED_STATUS } from '../activities/activity.calendar.js';
import { buildAccessScopeWhere, canDo } from '../shared/accessControl.js';
import { userNames } from '../shared/userNames.js';
import { peopleSchema, type PeriodRange } from './dashboard.filters.js';
import { pickedOwners, viewerCacheKey, WIDGET_CACHE_SECONDS } from './dashboard.run.js';

/**
 * The Contract renewals widget (Jira CRM-674): the contracts that end in the next 30, 31 to 60 and 61 to 90 days, with
 * their Contract Value, for the page's people. Counted from today, whatever the page's period; the first 30 days match
 * the Contracts list's "Expiring soon" (Expired ones left out).
 */

/** The last day of each window, counted from today. */
export const RENEWAL_WINDOWS = [30, 60, 90] as const;
/** Contracts a window lists; `count` still counts them all. */
export const RENEWAL_ROWS = 6;

export const renewalsSchema = z.object({
    /** Whose contracts; default everyone's the viewer can see. */
    people: peopleSchema.default({ kind: 'everyone' }),
});

export interface RenewalContractDto {
    id: string;
    contractNumber: string;
    contractTitle: string;
    organizationName: string;
    /** Its Contract Manager. */
    ownerName: string;
    /** `YYYY-MM-DD`. */
    endDate: string;
    /** Days from today to its End Date (0 = today). */
    daysLeft: number;
    /** Contract Value, in rupees; null when it has none. */
    value: number | null;
}

export interface RenewalWindowDto extends PeriodRange {
    count: number;
    /** Their Contract Value together, in rupees. */
    value: number;
    /** The soonest first. */
    contracts: RenewalContractDto[];
}

export interface RenewalsDto {
    windows: RenewalWindowDto[];
}

/** The windows as days (pure): each starts the day after the one before it. */
export const renewalWindows = (today: string): PeriodRange[] =>
    RENEWAL_WINDOWS.map((days, i) => ({ from: i === 0 ? today : addDays(today, RENEWAL_WINDOWS[i - 1] + 1), to: addDays(today, days) }));

const SELECT = { id: true, contractNumber: true, contractTitle: true, organizationName: true, assignedTo: true, endDate: true, contractValue: true } as const satisfies Prisma.ContractSelect;

async function readRenewals(user: AuthUser, owners: string[] | null, today: string): Promise<RenewalsDto> {
    const windows = await Promise.all(
        renewalWindows(today).map(async (range) => {
            const where: Prisma.ContractWhereInput = {
                AND: [
                    { isDeleted: false, status: { not: CONTRACT_EXPIRED_STATUS }, endDate: { gte: fromDateOnly(range.from), lte: fromDateOnly(range.to) } },
                    owners ? { assignedTo: { in: owners } } : {},
                    buildAccessScopeWhere(user, 'assignedTo', 'contracts', 'list'),
                ],
            };
            const [totals, contracts] = await Promise.all([
                prisma.contract.aggregate({ where, _count: { _all: true }, _sum: { contractValue: true } }),
                prisma.contract.findMany({ where, select: SELECT, orderBy: [{ endDate: 'asc' }, { id: 'asc' }], take: RENEWAL_ROWS }),
            ]);
            return { range, totals, contracts };
        }),
    );
    const nameOf = await userNames(windows.flatMap(({ contracts }) => contracts.map((contract) => contract.assignedTo.trim())));
    return {
        windows: windows.map(({ range, totals, contracts }) => ({
            ...range,
            count: totals._count._all,
            value: Number(totals._sum.contractValue ?? 0),
            contracts: contracts.map((contract) => {
                const endDate = toDateOnly(contract.endDate);
                return {
                    id: contract.id,
                    contractNumber: contract.contractNumber,
                    contractTitle: contract.contractTitle,
                    organizationName: contract.organizationName,
                    ownerName: nameOf.get(contract.assignedTo.trim().toLowerCase()) ?? contract.assignedTo.trim(),
                    endDate,
                    daysLeft: daysBetween(today, endDate),
                    value: contract.contractValue === null ? null : Number(contract.contractValue),
                };
            }),
        })),
    };
}

/** The contracts ending soon, for the page's people. 403 for a role that doesn't list contracts, or a person the user may not pick. */
export async function loadRenewals(body: unknown, user: AuthUser): Promise<RenewalsDto> {
    const { people } = renewalsSchema.parse(body);
    if (!canDo(user, 'contracts', 'list')) throw HttpError.forbidden('Your role doesn’t list contracts.');
    const owners = pickedOwners(people, user);
    const today = businessToday();
    return cacheService.getOrSetGuarded(viewerCacheKey('renewals', user, [owners, today]), WIDGET_CACHE_SECONDS, () => readRenewals(user, owners, today));
}
