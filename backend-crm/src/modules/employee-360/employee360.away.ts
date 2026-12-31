import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { addDays } from '../../utils/zonedTime.js';
import { isListed, loadAssignScope, mayAssign } from '../assignment/assignmentPolicy.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { clockAt, labelsOf, loadConfigs, type Clock, type Configs } from '../dashboards/screens/screen.context.js';
import { outOfOfficeIssues } from '../preferences/preferences.rules.js';
import { busyBetween } from '../pulse/pulse.busy.js';
import { canDo } from '../shared/accessControl.js';
import { canEditRecord } from '../shared/recordEditAccess.js';
import { everyTalker } from './employee360.customers.js';
import { productsOf } from './employee360.deals.js';
import { everyDueDay, everyProduct, everyTicket, hadWork, TOPIC_DAYS, topicsOf } from './employee360.figures.js';
import { backDay, daysOf, givingBackAs } from './employee360.giveBack.js';
import { wordsFor, type Words } from './employee360.names.js';
import { bossesOf, everyEmployee, isAway, lower, openEmployee, sameTeam, type Employee } from './employee360.people.js';
import { HANDED_MODULES, heldRecords, isOnly, recordKey, type HeldRecord } from './employee360.records.js';
import { suggest, type Candidate } from './employee360.suggest.js';
import type { AwayItem, DaysAway, HandedModule, HandedOver, StaysReason, WhileAwayDto, WorkKind } from './employee360.types.js';
import { aheadDay, byOwner, dueWithin, everyCount, itemsOf, openNow, passesOn, sizeOf, type OpenCount, type OpenItem } from './employee360.work.js';

/**
 * "While away" on somebody's page (CRM-747): what falls due on the days they are away, who best takes each thing over, and what
 * others have of theirs already. The days are their own days out of office; for somebody who has none, the days asked for.
 */

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Choose a date.');
export const daysSchema = z.object({ from: day, to: day });
/** Both days, or none: then their days out of office, or today. */
const askedSchema = daysSchema.partial().refine(({ from, to }) => Boolean(from) === Boolean(to), { message: 'Choose both days.', path: ['to'] });

export type Handable = OpenItem & { module: HandedModule };
const isHandable = (item: OpenItem): item is Handable => (HANDED_MODULES as readonly string[]).includes(item.module);

/** Somebody's page about days away, for who looks at it. */
export interface WhileAway {
    employee: Employee;
    everybody: Employee[];
    clock: Clock;
    configs: Configs;
    calendar: BusinessCalendar;
    days: DaysAway;
    ownDays: boolean;
    /** The day open work is read up to: the last day away, or as far as it reaches anyway. */
    until: string;
    /** Everybody's things that are due by then, counted, by owner. */
    counts: Map<string, OpenCount[]>;
    due: { item: Handable; record: HeldRecord; stays: StaysReason | null }[];
    /** The deals the renewals among them are made from. */
    deals: Map<string, HeldRecord>;
    deputies: { employee: Employee; team: boolean; modules: HandedModule[] }[];
}

function daysAsked(asked: Partial<DaysAway>, { away }: Employee, today: string): Pick<WhileAway, 'days' | 'ownDays'> {
    const days = asked.from && asked.to ? { from: asked.from, to: asked.to } : (away ?? { from: today, to: today });
    const ownDays = away !== null && away.from === days.from && away.to === days.to;
    const [issue] = ownDays ? [] : outOfOfficeIssues(days, today);
    if (issue) throw HttpError.badRequest(issue.message, [{ message: issue.message, path: [issue.path] }]);
    return { days, ownDays };
}

/** Why something stays with its owner, whoever is picked. */
const staysOf = (item: Handable, record: HeldRecord, viewer: AuthUser): StaysReason | null => (item.kind === 'testing' ? 'testing' : !passesOn(item) ? 'shared' : canEditRecord(viewer, item.module, record) ? null : 'rights');

/** The day something has to be done by who takes it over: today for what is late. */
export const onDay = ({ day }: OpenItem, { day: today }: Clock): string => (day !== null && day > today ? day : today);

export async function whileAway(username: string, asked: Partial<DaysAway>, viewer: AuthUser, now: Date): Promise<WhileAway> {
    const clock = clockAt(now);
    const { day: today } = clock;
    const [everybody, configs, calendar, scope] = await Promise.all([everyEmployee(clock), loadConfigs(), businessCalendar(now), loadAssignScope(viewer)]);
    const employee = openEmployee(everybody, username, viewer);
    const { days, ownDays } = daysAsked(asked, employee, today);
    const until = [aheadDay(today), days.to].sort()[1];
    const [counts, mine] = await Promise.all([everyCount(clock, configs, until).then(byOwner), itemsOf([employee.username], clock, configs, until)]);
    const theirs = dueWithin(mine.get(lower(employee.username)) ?? [], days, today).filter(isHandable);
    const [records, deals] = await Promise.all([heldRecords(theirs), heldRecords(theirs.flatMap(({ deal }) => (deal ? [{ module: 'opportunities' as const, id: deal.id }] : [])))]);
    return {
        employee,
        everybody,
        clock,
        configs,
        calendar,
        days,
        ownDays,
        until,
        counts,
        // What was read a moment ago may have been done or moved since.
        due: theirs.flatMap((item) => {
            const record = records.get(recordKey(item.module, item.id));
            const still = record && !record.deleted && !record.done && (item.kind === 'testing' || item.owners.length > 1 || isOnly(record.assignedTo, employee.username));
            return still ? [{ item, record, stays: staysOf(item, record, viewer) }] : [];
        }),
        deals,
        deputies: everybody
            .filter((one) => one.id !== employee.id && mayAssign(scope, one.username) && isListed(scope, one.username))
            .map((one) => ({ employee: one, team: sameTeam(one, employee), modules: HANDED_MODULES.filter((module) => canDo(one, module, 'edit')) }))
            .filter(({ modules }) => modules.length > 0),
    };
}

/** What the team wins and solves, and when they are busy: what the suggestions go by. */
async function suggestions({ employee, everybody, clock, configs, counts, due, deals, deputies }: WhileAway): Promise<ReturnType<typeof suggest>> {
    const handable = due.filter(({ stays }) => stays === null);
    const team = deputies.filter(({ team }) => team);
    if (handable.length === 0 || team.length === 0) return handable.map(() => null);
    const names = new Set([employee, ...team.map((one) => one.employee)].map(({ username }) => lower(username)));
    const times = handable.flatMap(({ item }) => (item.at && item.module !== 'tickets' ? [Date.parse(item.at)] : []));
    const [talkers, products, tickets, work, busy] = await Promise.all([
        everyTalker(clock, configs),
        everyProduct(clock),
        everyTicket(clock),
        everyDueDay(team.map((one) => one.employee.username), clock),
        times.length ? busyBetween(team.map((one) => one.employee.username), new Date(Math.min(...times)), new Date(Math.max(...times) + 86_400_000)) : [],
    ]);
    const [productLabel, topicLabel, from] = [labelsOf(configs, 'opportunities', 'productCategory'), labelsOf(configs, 'tickets', 'natureOfCall'), addDays(clock.day, -TOPIC_DAYS)];
    const above = bossesOf(employee, everybody);
    const candidates = deputies.map((one): Candidate => {
        const { username } = one.employee;
        const others = new Set([...names].filter((name) => name !== lower(username)));
        const works = !above.has(lower(username)) && ((counts.get(lower(username))?.length ?? 0) > 0 || hadWork(work.get(lower(username))));
        return { ...one, works, products: one.team ? productsOf(products, username, others, productLabel) : [], topics: one.team ? topicsOf(tickets.solved, username, others, topicLabel, from) : [] };
    });
    const things = handable.map(({ item, record }) => ({ item, on: onDay(item, clock), about: item.deal ? (deals.get(recordKey('opportunities', item.deal.id))?.about ?? []) : record.about }));
    // Every suggestion asks how much each of the team has open: counted once.
    const open = new Map([...counts].map(([name, lines]) => [name, sizeOf(openNow(lines, clock.day))]));
    return suggest(things, candidates, { everybody, today: clock.day, openOf: (username) => open.get(lower(username)) ?? 0, talkers, busy });
}

const KIND_OF: Readonly<Record<HandedModule, WorkKind>> = { leads: 'followup', opportunities: 'followup', contracts: 'renewal', tickets: 'ticket', activities: 'activity', 'development-projects': 'project' };

/** `open`: the viewer may open it; its words can be known without that. */
const itemDto = ({ module, id, kind, type, day, at, late }: Pick<Handable, 'module' | 'id' | 'kind' | 'type' | 'day' | 'at' | 'late'>, words: Words | null, open: boolean): AwayItem => ({ module, id, kind, open, title: words?.title ?? null, organization: words?.organization ?? null, contact: words?.contact ?? null, type, day, at, late });

/** What others have of theirs now, in the order it was handed over. */
async function handedOver({ employee, everybody, calendar, clock, configs, until }: WhileAway, viewer: AuthUser): Promise<HandedOver[]> {
    const open = await prisma.handOver.findMany({ where: { owner: employee.username, endedAt: null }, orderBy: { id: 'asc' } });
    // How each stands now is known of who has it.
    const items = await itemsOf(open.map(({ deputy }) => deputy), clock, configs, until);
    const ids = new Set(open.map(({ id }) => id));
    const records = await heldRecords(open.map(({ module, recordId }) => ({ module: module as HandedModule, id: recordId })));
    const rows = open.flatMap((row) => {
        const module = row.module as HandedModule;
        const record = records.get(recordKey(module, row.recordId));
        // The deal that goes with a renewal is shown with it.
        if (!record || record.deleted || !isOnly(record.assignedTo, row.deputy) || (row.partOf !== null && ids.has(row.partOf))) return [];
        const now = items.get(lower(row.deputy))?.find((item) => item.module === module && item.id === record.id);
        return [{ row, record, item: { kind: KIND_OF[module], type: null, day: null, at: null, late: false, ...now, module, id: record.id } }];
    });
    // Whose it is knows what it was, though their role may not open it while somebody else has it.
    const [seen, known] = await Promise.all([wordsFor(rows.map(({ item }) => item), viewer), employee.id === viewer.id ? wordsFor(rows.map(({ item }) => item), givingBackAs(viewer)) : null]);
    const refs = new Map(everybody.map((one) => [lower(one.username), one]));
    return rows.map(({ row, record, item }) => {
        const deputy = refs.get(lower(row.deputy));
        const open = seen(item) !== null;
        return { ...itemDto(item, (known ?? seen)(item), open), handOver: row.id, deputy: { username: row.deputy, name: deputy?.name ?? row.deputy, photoUrl: deputy?.photoUrl ?? null }, done: record.done, back: backDay(daysOf(row), calendar) };
    });
}

/** GET /api/employee-360/people/:username/away, and /me/away. */
export async function whileAwayCard(username: string, query: unknown, viewer: AuthUser, now = new Date()): Promise<WhileAwayDto> {
    const found = await whileAway(username, askedSchema.parse(query ?? {}), viewer, now);
    const { employee, clock, calendar, days, ownDays, counts, due, deputies } = found;
    const [words, suggested, handed] = await Promise.all([wordsFor(due.map(({ item }) => item), viewer), suggestions(found), handedOver(found, viewer)]);
    const next = suggested.values();
    return {
        day: clock.day,
        days,
        ownDays,
        back: backDay(days, calendar),
        onLeave: employee.onLeave,
        due: due.map(({ item, stays }) => ({ ...itemDto(item, words(item), words(item) !== null), stays, suggested: stays === null ? (next.next().value ?? null) : null })),
        handed,
        deputies: deputies
            .map(({ employee: one, team, modules }) => ({ username: one.username, name: one.name, photoUrl: one.photoUrl, team, modules, open: sizeOf(openNow(counts.get(lower(one.username)) ?? [], clock.day)), onLeave: one.onLeave, away: one.away }))
            .sort((a, b) => Number(b.team) - Number(a.team) || a.name.localeCompare(b.name)),
    };
}

/** Whether `deputy` can take `item` over: may edit such a record, and is at work when it is due. Null when they can. */
export function whyNot({ employee, modules }: WhileAway['deputies'][number], item: Handable, clock: Clock): string | null {
    if (!modules.includes(item.module)) return `${employee.name}’s role can’t edit this.`;
    return isAway(employee, onDay(item, clock)) ? `${employee.name} is away then too.` : null;
}
