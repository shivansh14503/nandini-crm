import type { AuthUser } from '../../types/user.types.js';
import { addDays } from '../../utils/zonedTime.js';
import { goalMonth, goalsHeld, setsGoalsOf } from '../dashboards/dashboard.goals.js';
import { clockAt, labelsOf, loadConfigs, seesWorkOf, type Clock, type Configs } from '../dashboards/screens/screen.context.js';
import { canDo } from '../shared/accessControl.js';
import type { PermissionModule } from '../roles/permissions.js';
import { loadActivity } from './employee360.activity.js';
import { customersOf } from './employee360.customers.js';
import { openDeals, productsOf } from './employee360.deals.js';
import { chartMonths, everyDoneThing, everyDueDay, everyMonth, everyProduct, everyTicket, hadWork, inMonth, monthSpans, onTimeOf, TOPIC_DAYS, topicsOf, usualReply, type PersonDone, type PersonMonths } from './employee360.figures.js';
import { loadOf, reasonsOf } from './employee360.load.js';
import { workRows } from './employee360.names.js';
import { everyEmployee, lower, openEmployee, sameTeam, seesEmployees, type Employee } from './employee360.people.js';
import type { Customers, DoneKind, Employee360Dto, EmployeeRef, Goal, Solved } from './employee360.types.js';
import { aheadDay, byOwner, countsOf, dueWithin, everyCount, itemsOf, openNow, passesOn, sizeOf } from './employee360.work.js';

/**
 * Employee 360 (epic CRM-744): one page per employee, and everybody's own. What somebody has to do is counted whole, whoever
 * looks: the page is about the person. Their figures show to who sees their records of that kind in full (`seesWorkOf`), the
 * same rule as on the dashboards, and a record is named only for who may open it.
 */

/** Rows of open work a page holds, the most urgent first. */
const MOST_ROWS = 300;

const NOTHING_DONE: Record<DoneKind, { now: number; before: number }> = { calls: { now: 0, before: 0 }, meetings: { now: 0, before: 0 }, visits: { now: 0, before: 0 }, tasks: { now: 0, before: 0 } };

export const refOf = ({ username, name, photoUrl }: Employee): EmployeeRef => ({ username, name, photoUrl });

/** Whether `viewer` sees all records of a module that `username` has: then their figures show. */
export const seesFigures = (viewer: AuthUser, username: string) => (module: PermissionModule): boolean => canDo(viewer, module, 'list') && seesWorkOf(viewer, module)(username);

const COUNTED = { won: 'opportunities', leads: 'leads', activities: 'activities' } as const satisfies Record<Goal['key'], PermissionModule>;

/** Goals of a month with what was brought in, as far as the viewer sees it. Pure. */
export const goalsOf = (held: readonly Omit<Goal, 'actual'>[] | undefined, theirs: PersonMonths | undefined, month: string, sees: (module: PermissionModule) => boolean): Goal[] =>
    (held ?? []).filter(({ key }) => sees(COUNTED[key])).map((goal) => ({ ...goal, actual: inMonth(theirs, month, goal.key) }));

/** The tickets they solved; null for who solves none. */
async function solvedBy({ username }: Employee, others: ReadonlySet<string>, clock: Clock, configs: Configs): Promise<Solved | null> {
    const { solved, replies } = await everyTicket(clock);
    const name = lower(username);
    const theirs = solved.filter(({ owners }) => owners.includes(name));
    if (theirs.length === 0) return null;
    const { now, beforeSoFar } = monthSpans(clock.day);
    const within = ({ from, to }: { from: string; to: string }) => theirs.filter(({ day }) => day >= from && day <= to).length;
    const byMonth = Map.groupBy(theirs, ({ day }) => day.slice(0, 7));
    return {
        now: within(now),
        before: within(beforeSoFar),
        months: chartMonths(clock.day).map((month) => ({ month, solved: byMonth.get(month)?.length ?? 0, late: byMonth.get(month)?.filter(({ late }) => late).length ?? 0 })),
        reply: { minutes: usualReply(replies, new Set([name])), others: usualReply(replies, others) },
        topics: topicsOf(solved, username, others, labelsOf(configs, 'tickets', 'natureOfCall'), addDays(clock.day, -TOPIC_DAYS)),
    };
}

/** Customers who talk to this person and to nobody else of ours: who would know them without this person? */
const aloneIn = (customers: Customers | null): number => (customers?.by === 'talks' ? customers.rows.filter(({ level, alsoKnows }) => level !== null && alsoKnows === null).length : 0);

/** GET /api/employee-360/people/:username, and /me for the viewer's own. */
export async function employee360(username: string, viewer: AuthUser, now = new Date()): Promise<Employee360Dto> {
    const clock = clockAt(now);
    const { day: today } = clock;
    const [everybody, configs] = await Promise.all([everyEmployee(clock), loadConfigs()]);
    const employee = openEmployee(everybody, username, viewer);
    const self = employee.id === viewer.id;
    const name = lower(employee.username);
    const others = new Set(everybody.filter((one) => one.id !== employee.id && sameTeam(one, employee)).map((one) => lower(one.username)));
    const sees = seesFigures(viewer, employee.username);
    const month = goalMonth(today);
    const selling = sees('opportunities');

    const until = [aheadDay(today), employee.away?.to ?? today].sort()[1];
    const [counted, theirs, months, work, everyDone, customers, dealsOpen, products, solved, activity] = await Promise.all([
        everyCount(clock, configs, until).then(byOwner),
        itemsOf([employee.username], clock, configs, until),
        everyMonth(clock),
        everyDueDay([employee.username], clock),
        everyDoneThing(clock, configs),
        customersOf(employee, everybody, viewer, clock, configs),
        selling ? openDeals(employee, viewer, clock, configs) : null,
        selling ? everyProduct(clock) : null,
        sees('tickets') ? solvedBy(employee, others, clock, configs) : null,
        self ? null : loadActivity(employee, viewer, clock),
    ]);
    const mine = theirs.get(name) ?? [];
    const open = openNow(mine, today);
    // How much each has open: whose page it is by the things listed on it, the others of the team as counted.
    const openOf = (who: string) => (lower(who) === name ? open.length : sizeOf(openNow(counted.get(lower(who)) ?? [], today)));
    const [rows, held] = await Promise.all([workRows(open.slice(0, MOST_ROWS), self, viewer, clock), goalsHeld([employee.id], month, viewer)]);
    const goals = goalsOf(held.get(employee.id), months.get(name), month.key, sees);

    const dueAway = employee.away ? dueWithin(mine, employee.away, today).filter(passesOn).length : 0;
    const counts = countsOf(open, today);
    const onTime = onTimeOf(work.get(name), today);
    const wonBy = chartMonths(today).map((month) => ({ month, amount: inMonth(months.get(name), month, 'won') }));
    const wonGoal = goals.find(({ key }) => key === 'won')?.goal ?? null;
    const sells = selling && (dealsOpen!.count > 0 || wonGoal !== null || wonBy.some(({ amount }) => amount > 0));
    const byProduct = products ? productsOf(products, employee.username, others, labelsOf(configs, 'opportunities', 'productCategory')) : [];
    const did: PersonDone | undefined = everyDone.get(name);
    const boss = everybody.find((one) => employee.reportsTo !== null && lower(one.username) === lower(employee.reportsTo));
    return {
        asOf: now.toISOString(),
        day: today,
        self,
        person: {
            ...refOf(employee),
            role: employee.role,
            jobTitle: employee.jobTitle,
            department: employee.team.by === 'department' ? employee.team.name : null,
            phone: employee.phone?.trim() || null,
            email: employee.email?.trim() || null,
            reportsTo: boss ? { ...refOf(boss), open: boss.id === viewer.id || seesEmployees(viewer)(boss.username) } : null,
            since: employee.since,
            onLeave: employee.onLeave,
            away: employee.away,
        },
        load: loadOf(employee, everybody, openOf, today, hadWork(work.get(name))),
        reasons: reasonsOf({ late: counts.late, atRisk: customers?.counts?.risk ?? 0, onTime, alone: aloneIn(customers), away: dueAway }),
        work: { counts, rows },
        customers,
        month: { key: month.key, day: month.day, days: month.days },
        goals,
        won: sells ? { now: wonBy.at(-1)!.amount, goal: wonGoal, months: wonBy } : null,
        deals: sells ? dealsOpen : null,
        products: byProduct.length ? byProduct : null,
        solved,
        onTime: { now: onTime.now, before: onTime.before },
        visits: did && did.visits.due > 0 ? did.visits : null,
        done: did?.counts ?? NOTHING_DONE,
        beforeTo: monthSpans(today).beforeSoFar.to,
        activity,
        can: { setGoals: !self && setsGoalsOf(viewer, employee.username) },
    };
}
