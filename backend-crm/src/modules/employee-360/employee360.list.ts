import type { Response } from 'express';
import { z } from 'zod';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { TableCell, XlsxColumn } from '../../utils/xlsxWriter.js';
import { addDays } from '../../utils/zonedTime.js';
import { goalMonth, goalsHeld, setsGoals } from '../dashboards/dashboard.goals.js';
import { clockAt, labelsOf, loadConfigs } from '../dashboards/screens/screen.context.js';
import { sendTabularFile } from '../exports/listExportFile.js';
import { assertMayExport, mayExport } from '../pulse/pulse.access.js';
import { inTeam, teamsOf } from '../pulse/pulse.people.js';
import { noteListExport } from '../security-alerts/securityAlert.signals.js';
import { canAccessRecord, canDo } from '../shared/accessControl.js';
import { everyHealth, isOwnedBy } from './employee360.customers.js';
import { productsOf } from './employee360.deals.js';
import { everyDueDay, everyMonth, everyProduct, everyTicket, hadWork, inMonth, onTimeOf, onTimeTogether, TOPIC_DAYS, topicsOf } from './employee360.figures.js';
import { loadOf, needsHelp, reasonsOf } from './employee360.load.js';
import { handedByOwner } from './employee360.giveBack.js';
import { everyEmployee, isAway, lower, sameTeam, seesEmployees, type Employee } from './employee360.people.js';
import { goalsOf, refOf, seesFigures } from './employee360.service.js';
import type { EmployeeRow, EmployeesDto, Goal, LoadReason, Product, Topic } from './employee360.types.js';
import { aheadDay, byOwner, countsOf, dueWithin, everyCount, openNow, passesOn, sizeOf } from './employee360.work.js';

/**
 * Home › Employees (CRM-746): everybody whose page the viewer may open, who needs help first, who has room, and who is away
 * soon. There is no score and no place in a ranking: a load is held against the others of the same team.
 */

const listSchema = z.object({
    /** Username of a manager: them and the people below them. */
    team: z.string().trim().min(1).max(100).optional(),
});

/** Somebody is good at what they did at least this often. */
const GOOD_AT_LEAST = 3;

/** The product won most of, or else the topic solved most of, among those done no worse than the others do. Pure. */
export function goodAtOf(products: readonly Product[], topics: readonly Topic[]): string | null {
    const won = products.filter((one) => one.won >= GOOD_AT_LEAST && 100 * one.won >= (one.others ?? 0) * one.closed).sort((a, b) => b.won - a.won);
    const solved = topics.filter((one) => one.solved >= GOOD_AT_LEAST && one.minutes <= (one.others ?? Infinity));
    return won[0]?.label ?? solved[0]?.label ?? null;
}

/** How far goals are on average, in %: one that is passed doesn't make up for another. Null without any. Pure. */
export const reachedOf = (goals: readonly Goal[]): number | null => (goals.length ? Math.round((100 * goals.reduce((sum, { goal, actual }) => sum + Math.min(1, actual / goal), 0)) / goals.length) : null);

/** Who needs help first, the most late things before; then by how much they have to do. Pure. */
export const byHelp = (a: EmployeeRow, b: EmployeeRow): number => Number(b.help) - Number(a.help) || (a.help ? b.late - a.late : 0) || b.load.open - a.load.open || a.person.name.localeCompare(b.person.name);

/** GET /api/employee-360. */
export async function employees(query: unknown, viewer: AuthUser, now = new Date()): Promise<EmployeesDto> {
    const { team = null } = listSchema.parse(query ?? {});
    const clock = clockAt(now);
    const { day: today } = clock;
    const [everybody, configs] = await Promise.all([everyEmployee(clock), loadConfigs()]);
    const seesPage = seesEmployees(viewer);
    const mine = everybody.filter(({ username }) => seesPage(username)).map((person) => ({ person }));
    if (mine.length === 0) throw HttpError.forbidden('Employees is for managers: it lists the people who report to you.');
    const people = inTeam(mine, team).map(({ person }) => person);

    // Days away that begin within the days ahead; what falls due on them may be later than that.
    const awayOf = ({ away }: Employee) => (away && away.from <= aheadDay(today) ? away : null);
    const until = people.reduce((last, one) => [last, awayOf(one)?.to ?? last].sort()[1], aheadDay(today));
    const month = goalMonth(today);
    const [counts, months, work, health, products, tickets, held, handed] = await Promise.all([
        everyCount(clock, configs, until).then(byOwner),
        everyMonth(clock),
        everyDueDay(everybody.map(({ username }) => username), clock),
        canDo(viewer, 'organizations', 'view') ? everyHealth(clock, configs) : [],
        everyProduct(clock),
        everyTicket(clock),
        goalsHeld(people.map(({ id }) => id), month, viewer),
        handedByOwner(),
    ]);
    const openOf = (username: string) => openNow(counts.get(lower(username)) ?? [], today);
    const opened = health.filter(({ facts }) => canAccessRecord(viewer, facts, 'organizations'));
    const [productLabel, topicLabel, topicsFrom] = [labelsOf(configs, 'opportunities', 'productCategory'), labelsOf(configs, 'tickets', 'natureOfCall'), addDays(today, -TOPIC_DAYS)];

    const judged = people.map((person) => {
        const { username, name, role, jobTitle, onLeave } = person;
        const sees = seesFigures(viewer, username);
        const open = openOf(username);
        const { late } = countsOf(open, today);
        const due = work.get(lower(username));
        const load = loadOf(person, everybody, (who) => sizeOf(openOf(who)), today, hadWork(due));
        const onTime = onTimeOf(due, today);
        const theirs = opened.filter(({ facts }) => isOwnedBy(facts, username));
        const count = (...levels: string[]) => theirs.filter(({ health: { level } }) => levels.includes(level)).length;
        const others = new Set(everybody.filter((one) => one.id !== person.id && sameTeam(one, person)).map((one) => lower(one.username)));
        const goals = goalsOf(held.get(person.id), months.get(lower(username)), month.key, sees);
        const away = awayOf(person);
        const row: EmployeeRow = {
            person: { ...refOf(person), name, job: jobTitle ?? role },
            load,
            late,
            reasons: reasonsOf({ late, atRisk: count('risk'), onTime, alone: 0, away: 0 }),
            help: needsHelp(load.level, late, onTime),
            room: load.level === 'light' && late === 0 && !isAway(person, today),
            customers: theirs.length ? { need: count('risk', 'watch'), total: theirs.length } : null,
            goals: reachedOf(goals),
            onTime: onTime.now,
            onLeave,
            away: away && { ...away, due: sizeOf(dueWithin(counts.get(lower(username)) ?? [], away, today).filter(passesOn)), handed: handed.get(lower(username)) ?? 0 },
            goodAt: goodAtOf(sees('opportunities') ? productsOf(products, username, others, productLabel) : [], sees('tickets') ? topicsOf(tickets.solved, username, others, topicLabel, topicsFrom) : []),
        };
        return { row, person, open, goals, won: sees('opportunities') ? inMonth(months.get(lower(username)), month.key, 'won') : null };
    });

    const rows = judged.map(({ row }) => row).sort(byHelp);
    const sum = <T>(list: readonly T[], of: (one: T) => number) => list.reduce((total, one) => total + of(one), 0);
    const owners = rows.flatMap(({ customers }) => customers ?? []);
    const goal = sum(judged.flatMap(({ goals }) => goals.filter(({ key }) => key === 'won')), (one) => one.goal);
    const seen = judged.filter(({ won }) => won !== null);
    const { now: onTimeNow, before: onTimeBefore } = onTimeTogether(people.map(({ username }) => work.get(lower(username))), today);
    const late = judged.flatMap(({ open }) => open.filter((line) => line.late));
    return {
        asOf: now.toISOString(),
        day: today,
        rows,
        teams: teamsOf(mine),
        month: { key: month.key, day: month.day, days: month.days },
        totals: {
            away: people.filter((person) => isAway(person, today)).length,
            open: sum(rows, ({ load }) => load.open),
            late: sizeOf(late),
            won: seen.length ? { now: sum(seen, ({ won }) => won!), goal: goal || null } : null,
            onTime: { now: onTimeNow, before: onTimeBefore },
            customers: owners.length ? { need: sum(owners, ({ need }) => need), total: sum(owners, ({ total }) => total) } : null,
        },
        lateKinds: [...Map.groupBy(late, ({ kind }) => kind)].map(([kind, its]) => ({ kind, count: sizeOf(its) })).sort((a, b) => b.count - a.count || a.kind.localeCompare(b.kind)),
        can: { setGoals: setsGoals(viewer), export: mayExport(viewer) },
    };
}

// ── The file ─────────────────────────────────────────────────────────────────

const LEVEL_NAMES = { heavy: 'Heavy', normal: 'Normal', light: 'Light' } as const;

const reasonText = ({ kind, count }: LoadReason): string => {
    const [one, many] = ({ late: ['thing late', 'things late'], risk: ['customer at risk', 'customers at risk'], alone: ['customer only they know', 'customers only they know'], away: ['thing due while away', 'things due while away'], onTime: ['', ''] } as const)[kind];
    return kind === 'onTime' ? `${count}% on time` : `${count} ${count === 1 ? one : many}`;
};

/** The columns and rows of the exported file. Pure. */
export function employeeTable({ rows }: Pick<EmployeesDto, 'rows'>): { columns: XlsxColumn[]; cells: TableCell[][] } {
    const column = (header: string, width = 14): XlsxColumn => ({ header, width });
    return {
        columns: [column('Employee', 26), column('Job', 26), column('Workload'), column('Open work'), column('Late'), column('Others have'), column('Why', 48), column('Customers'), column('In need'), column('Goals %'), column('On time %'), column('Away from'), column('Away to')],
        cells: rows.map(({ person, load, late, reasons, customers, goals, onTime, away }): TableCell[] => [
            person.name,
            person.job,
            load.level ? LEVEL_NAMES[load.level] : '',
            load.open,
            late,
            load.others ?? '',
            reasons.map(reasonText).join('\n'),
            customers?.total ?? '',
            customers?.need ?? '',
            goals ?? '',
            onTime ?? '',
            away?.from ?? '',
            away?.to ?? '',
        ]),
    };
}

/** GET /api/employee-360/export: the list as an Excel file, audited like a list's export. For who may export people's numbers from Pulse. */
export async function exportEmployees(res: Response, query: unknown, viewer: AuthUser, now = new Date()): Promise<void> {
    assertMayExport(viewer);
    const { columns, cells } = employeeTable(await employees(query, viewer, now));
    const rows = await sendTabularFile(res, {
        format: 'xlsx',
        stem: 'Employees',
        columns,
        batches: (async function* () {
            yield cells;
        })(),
    });
    void noteListExport({ username: viewer.username, module: 'users', rows, total: rows, truncated: false, selection: 'view', format: 'xlsx' });
}
