import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { sharedRead } from '../../utils/sharedRead.js';
import { addDays, zonedDayOf, zonedStartOfDay } from '../../utils/zonedTime.js';
import { yearlyOf } from '../customer-360/customer360.contracts.js';
import { everyCustomer, ticketCounts, type CustomerFacts } from '../customer-360/customer360.facts.js';
import { healthOf, reasonDto, type Health } from '../customer-360/customer360.health.js';
import { byNeed, countsOf, type JudgedCustomer } from '../customer-360/customer360.healthList.js';
import { talkers } from '../customer-360/customer360.talk.js';
import { splitOwners } from '../dashboards/dashboard.filters.js';
import type { Clock, Configs } from '../dashboards/screens/screen.context.js';
import { canAccessRecord, canDo } from '../shared/accessControl.js';
import { lower, type Employee } from './employee360.people.js';
import type { Customers, CustomerRow } from './employee360.types.js';

/**
 * Somebody's customers (CRM-745): those they own, how each is doing (customer360.health.ts) and who else of ours knows them; or,
 * for who owns none, the customers who talk to them most. Only the organizations the viewer may open.
 */

/** Who talked with them within this many days still knows them. */
const KNOWN_DAYS = 365;
/** Talks counted in the list of who talks to somebody most. */
const TALKS_DAYS = 90;

/** Who of ours talked with a customer: usernames in lower case, the latest first. */
export type Talkers = ReadonlyMap<string, readonly { username: string; recent: number; last: string }[]>;

const SHARED_MS = 60_000;
const shared = sharedRead<Talkers>(SHARED_MS);

export const everyTalker = (clock: Clock, configs: Configs): Promise<Talkers> =>
    shared(clock.day, async () => {
        const from = (days: number) => zonedStartOfDay(addDays(clock.day, -days), clock.timeZone);
        const rows = await talkers(clock, configs, from(KNOWN_DAYS), from(TALKS_DAYS));
        const people = rows.flatMap(({ organizationId, owner, recent, last }) => splitOwners(owner).map((username) => ({ organizationId, username, recent, last: zonedDayOf(last, clock.timeZone) })));
        return new Map([...Map.groupBy(people, ({ organizationId }) => organizationId)].map(([id, theirs]) => [id, theirs.sort((a, b) => b.last.localeCompare(a.last) || b.recent - a.recent || a.username.localeCompare(b.username))]));
    });

/** Every customer with how it is doing, whoever's it is. */
export async function everyHealth(clock: Clock, configs: Configs): Promise<{ facts: CustomerFacts; health: Health }[]> {
    const { facts } = await everyCustomer(clock, configs);
    return facts.flatMap((one) => {
        const health = healthOf(one, clock.day);
        return health ? [{ facts: one, health }] : [];
    });
}

export const isOwnedBy = ({ assignedTo }: Pick<CustomerFacts, 'assignedTo'>, username: string): boolean => splitOwners(assignedTo).includes(lower(username));

/** Who else still works here and talked with the customer, the one who did so last. */
export function whoElse(talkers: Talkers, organizationId: string, username: string, known: ReadonlyMap<string, Employee>): Employee | null {
    const other = talkers.get(organizationId)?.find((one) => one.username !== lower(username) && known.has(one.username));
    return other ? known.get(other.username)! : null;
}

/** Null for a viewer whose role opens no organizations. */
export async function customersOf({ username }: Employee, everybody: readonly Employee[], viewer: AuthUser, clock: Clock, configs: Configs): Promise<Customers | null> {
    if (!canDo(viewer, 'organizations', 'view')) return null;
    const [customers, talked] = await Promise.all([everyHealth(clock, configs), everyTalker(clock, configs)]);
    const known = new Map(everybody.map((one) => [lower(one.username), one]));
    const money = canDo(viewer, 'contracts', 'view') && canDo(viewer, 'opportunities', 'view');
    const tickets = canDo(viewer, 'tickets', 'view');
    const talksWith = (id: string) => talked.get(id)?.find((one) => one.username === lower(username));
    const rowOf = ({ id, name, talk, tickets: theirs }: Pick<CustomerFacts, 'id' | 'name' | 'talk' | 'tickets'>, health: Health | null, yearly: number | null): CustomerRow => ({
        id,
        name,
        level: health?.level ?? null,
        reasons: health?.reasons.map((reason) => reasonDto(reason, viewer)) ?? [],
        yearly,
        talk,
        talks: talksWith(id)?.recent ?? 0,
        tickets: tickets ? theirs : null,
        alsoKnows: whoElse(talked, id, username, known)?.name ?? null,
    });

    const own = customers.filter(({ facts }) => isOwnedBy(facts, username) && canAccessRecord(viewer, facts, 'organizations'));
    if (own.length > 0) {
        const judged = own.map(({ facts, health }): JudgedCustomer => {
            const contracts = facts.contracts.filter((contract) => canAccessRecord(viewer, contract, 'contracts'));
            return { facts, health, contracts, owner: null, yearly: money ? yearlyOf(contracts.filter(({ state }) => state !== 'upcoming')) : 0 };
        });
        const { risk, watch, good, new: fresh } = countsOf(judged);
        return { by: 'owner', counts: { risk, watch, good, new: fresh }, rows: judged.sort(byNeed).map(({ facts, health, contracts, yearly }) => rowOf(facts, health, money && contracts.length ? yearly : null)) };
    }

    // Who talks to them most: customers, and those who never bought anything.
    const ids = [...talked.keys()].filter((id) => (talksWith(id)?.recent ?? 0) > 0);
    if (ids.length === 0) return null;
    const [organizations, open] = await Promise.all([prisma.organization.findMany({ where: { id: { in: ids }, isDeleted: false }, select: { id: true, organizationName: true, assignedTo: true, createdBy: true } }), ticketCounts(clock)]);
    const healthById = new Map(customers.map(({ facts: { id }, health }) => [id, health]));
    const rows = organizations
        .filter((one) => canAccessRecord(viewer, one, 'organizations'))
        .map(({ id, organizationName }) => rowOf({ id, name: organizationName, talk: talked.get(id)![0].last, tickets: open.get(id) ?? { open: 0, late: 0 } }, healthById.get(id) ?? null, null))
        .sort((a, b) => b.talks - a.talks || a.name.localeCompare(b.name));
    return rows.length ? { by: 'talks', counts: null, rows } : null;
}
