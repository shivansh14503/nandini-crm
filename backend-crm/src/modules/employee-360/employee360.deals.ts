import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { daysBetween } from '../../utils/zonedTime.js';
import { dealTitle, NAMING_LINES } from '../customer-360/customer360.names.js';
import { assignedToOf } from '../dashboards/dashboard.run.js';
import { labelsOf, optionsOf, type Clock, type Configs } from '../dashboards/screens/screen.context.js';
import { stagesOf } from '../dashboards/screens/sales.screen.js';
import { CLOSED_SALES_STAGES } from '../opportunities/opportunity.validator.js';
import { visibleRecords } from '../pulse/pulse.records.js';
import { cutoffDayOf, everyNeglected } from '../pulse/pulse.untouched.js';
import { wonShare, type ProductDeals } from './employee360.figures.js';
import { lower, type Employee } from './employee360.people.js';
import type { Deals, Product } from './employee360.types.js';

/** Somebody's open deals by stage, those that went quiet, and what they win by product beside the others of their team. */

/** Nothing has happened on it for this many days: what Pulse › Neglected starts with. */
const QUIET_DAYS = 14;
/** Fewer closed deals of a product say nothing about winning it. */
const CLOSED_AT_LEAST = 2;

export async function openDeals({ username }: Employee, viewer: AuthUser, clock: Clock, configs: Configs): Promise<Deals> {
    const where = { isDeleted: false, assignedTo: { in: await assignedToOf([username]) }, salesStage: { notIn: [...CLOSED_SALES_STAGES] } };
    const [stages, { records }] = await Promise.all([prisma.opportunity.groupBy({ by: ['salesStage'], where, _count: { _all: true }, _sum: { grandTotal: true } }), everyNeglected(clock)]);
    const cutoff = cutoffDayOf(clock.day, QUIET_DAYS);
    const quiet = records.filter(({ module, owners, since }) => module === 'opportunities' && owners.includes(lower(username)) && since < cutoff);
    const ids = quiet.map(({ id }) => id);
    const [named, visible] = ids.length
        ? await Promise.all([prisma.opportunity.findMany({ where: { id: { in: ids } }, select: { id: true, organizationName: true, productCategoryJson: true, lineItems: NAMING_LINES } }), visibleRecords(quiet, viewer)])
        : [[], new Map<string, string[]>()];
    const nameOf = new Map(named.map((row) => [row.id, row]));
    const shown = new Set(visible.get('opportunities'));
    const counted = stages.map(({ salesStage, _count, _sum }) => ({ stage: salesStage, count: _count._all, amount: Number(_sum.grandTotal ?? 0) }));
    return {
        count: counted.reduce((sum, { count }) => sum + count, 0),
        amount: counted.reduce((sum, { amount }) => sum + amount, 0),
        stages: stagesOf(optionsOf(configs, 'opportunities', 'salesStage'), counted, [], labelsOf(configs, 'opportunities', 'salesStage'))
            .filter(({ count }) => count > 0)
            .map(({ key, label, count, amount }) => ({ key, label, count, amount })),
        quiet: quiet
            .map(({ id, since, amount }) => {
                const row = shown.has(id) ? nameOf.get(id) : undefined;
                return { id, open: Boolean(row), title: row ? dealTitle(row) : null, organization: row?.organizationName ?? null, amount: amount ?? 0, days: daysBetween(since, clock.day) };
            })
            .sort((a, b) => b.days - a.days || a.id.localeCompare(b.id)),
    };
}

/** What of each product somebody won, beside what the `others` won of theirs. Pure. */
export function productsOf(deals: ReadonlyMap<string, readonly ProductDeals[]>, username: string, others: Iterable<string>, labelOf: (category: string) => string): Product[] {
    const theirs = [...others].flatMap((name) => deals.get(name) ?? []);
    return (deals.get(lower(username)) ?? [])
        .filter(({ closed }) => closed >= CLOSED_AT_LEAST)
        .map(({ category, won, closed }) => ({ key: category.toLowerCase(), label: labelOf(category), won, closed, others: wonShare(theirs.filter((one) => one.category.toLowerCase() === category.toLowerCase())) }))
        .sort((a, b) => b.closed - a.closed || a.label.localeCompare(b.label));
}
