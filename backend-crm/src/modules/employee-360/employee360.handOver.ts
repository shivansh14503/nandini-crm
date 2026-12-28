import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { HandOver } from '../../generated/prisma/client.js';
import type { AuthUser } from '../../types/user.types.js';
import { fromDateOnly } from '../../utils/mappers.js';
import { isUniqueViolation } from '../../utils/prismaErrors.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { clockAt } from '../dashboards/screens/screen.context.js';
import { describeError } from '../mass-actions/massAction.runner.js';
import { runInTransaction } from '../shared/transactions.js';
import { daysSchema, whileAway, whyNot, type Handable, type WhileAway } from './employee360.away.js';
import { backDay, daysOf, giveBack, givingBackAs } from './employee360.giveBack.js';
import { tellOfHandOver, tellOfReturn } from './employee360.handOverNotes.js';
import { everyEmployee, lower, openEmployee } from './employee360.people.js';
import { assignRecord, HANDED_MODULES, isOnly, recordKey } from './employee360.records.js';
import type { HandedModule, HandOverResult, StaysReason, UndoResult } from './employee360.types.js';

/**
 * Handing work over while somebody is away (CRM-747): the record's Assigned To becomes the deputy, through the module's own
 * service and with the viewer's own rights, so everything that goes by it (lists, reminders, dashboards, the calendar) follows. A
 * HandOver row remembers whose it is; employee360.giveBack.ts gives it back.
 */

/** Things one request hands over: each is a full change of its record, one after the other. */
const MOST_AT_ONCE = 50;

const handOverSchema = daysSchema.extend({
    items: z.array(z.object({ module: z.enum(HANDED_MODULES), id: z.string().trim().min(1).max(50), to: z.string().trim().min(1).max(50) })).min(1).max(MOST_AT_ONCE),
});
const undoSchema = z.object({ ids: z.array(z.number().int().positive()).min(1).max(MOST_AT_ONCE) });

const GONE = 'This is done or moved by now.';
const STAYS: Readonly<Record<StaysReason, string>> = { shared: 'It has another owner who has it anyway.', testing: 'Only who made the project can test it.', rights: 'Your role can’t change this record.' };

/**
 * Gives a record of `owner` to `deputy`. The row is written first: if the change is refused it is taken away again, so there is
 * never a deputy without a way back. Work that was only with `owner` for somebody else who is away stays that person's: it goes
 * back to them, on their day. Null when `deputy` is that person: then it is simply back.
 */
async function handTo(record: { module: HandedModule; id: string }, owner: string, deputy: string, { days, ownDays }: Pick<WhileAway, 'days' | 'ownDays'>, partOf: number | null, viewer: AuthUser, now: Date): Promise<HandOver | null> {
    const { row, before } = await runInTransaction(async (tx) => {
        const before = await tx.handOver.findFirst({ where: { module: record.module, recordId: record.id, endedAt: null } });
        const passes = before !== null && lower(before.deputy) === lower(owner);
        const whose = passes ? before.owner : owner;
        const isBack = lower(whose) === lower(deputy);
        if (before) await tx.handOver.update({ where: { id: before.id }, data: { endedAt: now, ending: isBack ? 'returned' : passes ? 'passed' : 'kept', endedBy: viewer.username } });
        const lasts = passes ? { fromDay: before.fromDay, toDay: before.toDay, ownDays: before.ownDays } : { fromDay: fromDateOnly(days.from), toDay: fromDateOnly(days.to), ownDays };
        const row = isBack ? null : await tx.handOver.create({ data: { module: record.module, recordId: record.id, owner: whose, deputy, ...lasts, partOf, createdBy: viewer.username, createdAt: now } });
        return { row, before };
    });
    try {
        await assignRecord(record.module, record.id, deputy, viewer);
    } catch (err) {
        await runInTransaction(async (tx) => {
            if (row) await tx.handOver.delete({ where: { id: row.id } });
            if (before) await tx.handOver.update({ where: { id: before.id }, data: { endedAt: null, ending: null, endedBy: null } });
        });
        throw err;
    }
    return row;
}

const refusal = (err: unknown): string => (isUniqueViolation(err) ? 'Somebody else is handing this over right now.' : describeError(err));

/** POST /api/employee-360/people/:username/hand-over, and /me/hand-over. */
export async function handOverWork(username: string, body: unknown, viewer: AuthUser, now = new Date()): Promise<HandOverResult> {
    const { items: asked, ...days } = handOverSchema.parse(body ?? {});
    const found = await whileAway(username, days, viewer, now);
    const { employee, clock, due, deals, deputies } = found;
    const isDue = new Set(due.map(({ item }) => recordKey(item.module, item.id)));
    const results: HandOverResult['results'] = [];
    const handed: { row: HandOver; item: Handable }[] = [];
    for (const { module, id, to } of asked) {
        const say = (isHanded: boolean, note: string | null) => results.push({ module, id, handed: isHanded, note });
        const thing = due.find(({ item }) => item.module === module && item.id === id);
        const deputy = deputies.find((one) => lower(one.employee.username) === lower(to));
        const problem = !thing ? GONE : thing.stays ? STAYS[thing.stays] : !deputy ? 'You can’t assign records to this person.' : whyNot(deputy, thing.item, clock);
        if (problem) {
            say(false, problem);
            continue;
        }
        const { item } = thing!;
        const next = deputy!.employee.username;
        try {
            const row = await handTo({ module, id }, employee.username, next, found, null, viewer, now);
            if (row) handed.push({ row, item });
            // Who quotes a renewal needs its deal too, unless that one is due itself: then somebody is picked for it.
            const deal = item.deal && !isDue.has(recordKey('opportunities', item.deal.id)) ? deals.get(recordKey('opportunities', item.deal.id)) : undefined;
            const note = deal && isOnly(deal.assignedTo, employee.username) ? await handTo({ module: 'opportunities', id: deal.id }, employee.username, next, found, row?.id ?? null, viewer, now).then(() => null, (err: unknown) => `Its opportunity stays with ${employee.name}: ${refusal(err)}`) : null;
            say(true, note);
        } catch (err) {
            say(false, refusal(err));
        }
    }

    const people = found.everybody.map(({ id, username, role, name }) => ({ id, username, role, name }));
    // What was somebody else's before says so, and until when that person is away.
    for (const its of Map.groupBy(handed, ({ row }) => `${lower(row.owner)}:${row.toDay.toISOString()}`).values()) {
        const [{ row }] = its;
        const owner = people.find((one) => lower(one.username) === lower(row.owner)) ?? { username: row.owner, name: row.owner };
        await tellOfHandOver(its, owner, people, backDay(daysOf(row), found.calendar), viewer);
    }
    return { results };
}

/** POST /api/employee-360/people/:username/hand-over/undo, and /me/hand-over/undo: takes back what others have of theirs. */
export async function undoHandOver(username: string, body: unknown, viewer: AuthUser, now = new Date()): Promise<UndoResult> {
    const { ids } = undoSchema.parse(body ?? {});
    const clock = clockAt(now);
    const employee = openEmployee(await everyEmployee(clock), username, viewer);
    const rows = await prisma.handOver.findMany({ where: { owner: employee.username, endedAt: null, OR: [{ id: { in: ids } }, { partOf: { in: ids } }] }, orderBy: { id: 'asc' } });
    const { returned, refused } = await giveBack(rows, new Set([lower(employee.username)]), givingBackAs(viewer), 'undone', now);
    const calendar = await businessCalendar(now);
    await tellOfReturn(returned, { early: rows.some((row) => clock.day < backDay(daysOf(row), calendar)), by: viewer.username });
    return { returned: returned.filter(({ partOf }) => partOf === null).length, notes: [...new Set(refused)] };
}
