import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CalendarItem } from '../../activities/activity.calendar.js';
import { COMPLETED_STATUS } from '../../activities/activity.schedule.js';
import { NO_STAMPS } from '../../sla/sla.core.js';
import type { Clock } from './screen.context.js';
import type { OverdueItem } from './screen.overdue.js';
import { itemsOn, lineUp, QUEUE_ROWS, weekAhead, type QueueEntry, type QueueParts } from './today.screen.js';

/** The Today screen: the order of the queue, how each row stands, and what is counted. */

/** Tuesday 22 December 2026, noon in India. */
const DAY = '2026-12-22';
const TZ = 'Asia/Kolkata';
/** An instant by its Indian wall clock. */
const at = (time: string, day = DAY) => new Date(`${day}T${time}:00.000+05:30`);
const iso = (time: string, day = DAY) => at(time, day).toISOString();
const CLOCK: Clock = { now: at('12:00'), timeZone: TZ, day: DAY };

const item = (id: string, start: string, extra: Partial<CalendarItem> = {}): CalendarItem => ({
    key: `activity:${id}`,
    source: 'activity',
    module: 'activities',
    recordId: id,
    title: id,
    followupType: 'Call',
    start,
    end: null,
    allDay: false,
    startDay: null,
    endDay: null,
    status: 'Planned',
    assignedTo: 'asha.rao',
    relatedModule: '',
    relatedId: '',
    relatedTo: '',
    location: '',
    attendeeCount: 0,
    myResponse: null,
    editable: true,
    overdue: false,
    activityId: id,
    origin: 'crm',
    syncState: null,
    ...extra,
});
/** An all-day item from `first` up to the day before `after`. */
const wholeDays = (id: string, first: string, after: string, extra: Partial<CalendarItem> = {}) => item(id, iso('00:00', first), { allDay: true, end: iso('00:00', after), ...extra });
/** The activity a lead's follow-up put on the calendar. */
const leadCall = (id: string, lead: string, start: string, extra: Partial<CalendarItem> = {}) =>
    item(id, start, { source: 'leadFollowup', relatedModule: 'leads', relatedId: lead, origin: 'followup', editable: false, ...extra });
const reminder = (contract: string, start: string) => item(contract, start, { key: `contractRenewal:${contract}`, source: 'contractRenewal', module: 'contracts', followupType: null, activityId: null });

const overdue = (module: OverdueItem['module'], id: string, day: string, time: string | null = null): OverdueItem => ({
    module,
    id,
    owner: 'asha.rao',
    createdBy: 'ravi',
    at: time ? at(time, day) : null,
    day,
    type: 'Call',
});

type Ticket = QueueParts['tickets'][number];
type Timer = NonNullable<Ticket['sla']>;
/** A ticket by its Due Date: the business wall clock stored as if it were UTC. */
const ticket = (id: string, dueDate: string, sla: Timer | null = null): Ticket => ({ id, dueDate: new Date(`${dueDate}:00.000Z`), sla });
/** Answered in time, and running until the ticket is resolved. */
const timer = (resolveDueAt: Date, extra: Partial<Timer> = {}): Timer => ({
    ...NO_STAMPS,
    startedAt: at('09:00', '2026-12-20'),
    pausedAt: null,
    pausedMinutes: 0,
    responseDueAt: at('10:00', '2026-12-20'),
    responseWarnAt: at('09:45', '2026-12-20'),
    respondedAt: at('09:30', '2026-12-20'),
    resolveDueAt,
    resolveWarnAt: new Date(resolveDueAt.getTime() - 3_600_000),
    resolvedAt: null,
    ...extra,
});

const queueOf = (parts: Partial<QueueParts>) =>
    lineUp({ overdue: { total: 0, items: [] }, tickets: [], today: [], followups: new Map(), approvals: { count: 0, rows: [] }, contracts: [], ...parts }, CLOCK);
const followups = (...leads: string[]) => new Map(leads.map((id) => [`leads:${id}`, { owner: 'asha.rao', createdBy: 'ravi' }]));
const refs = (entries: readonly QueueEntry[]) => entries.map(({ module, id }) => `${module}:${id}`);
const standing = (entries: readonly QueueEntry[]) => entries.map(({ id, state, tone, at: moment, day }) => [id, state, tone, moment ?? day]);

describe('today: what is late', () => {
    it('puts the longest late first, whatever it is', () => {
        const queue = queueOf({
            overdue: { total: 4, items: [overdue('leads', 'l1', '2026-12-18'), overdue('activities', 'a1', '2026-12-18', '10:00'), overdue('activities', 'a2', '2026-12-20', '15:00'), overdue('opportunities', 'o1', '2026-12-21')] },
            tickets: [ticket('t-today', '2026-12-22T11:00'), ticket('t-old', '2026-12-18T09:00'), ticket('t-between', '2026-12-20T16:00'), ticket('t-open', '2026-12-30T18:00')],
        });
        assert.deepEqual(refs(queue.entries.filter(({ group }) => group === 'late')), [
            'leads:l1',
            'tickets:t-old',
            'activities:a1',
            'activities:a2',
            'tickets:t-between',
            'opportunities:o1',
            'tickets:t-today',
        ]);
        assert.ok(queue.entries.filter(({ group }) => group === 'late').every(({ state, tone }) => state === 'late' && tone === 'bad'));
        assert.deepEqual([queue.late, queue.tickets, queue.more], [7, { open: 4, late: 3 }, 0]);
        // A follow-up goes by its day and says whose record it is; an activity goes by its start.
        assert.deepEqual(standing(queue.entries).slice(0, 3), [
            ['l1', 'late', 'bad', '2026-12-18'],
            ['t-old', 'late', 'bad', iso('09:00', '2026-12-18')],
            ['a1', 'late', 'bad', iso('10:00', '2026-12-18')],
        ]);
        assert.deepEqual(queue.entries[0].followup, { module: 'leads', type: 'Call', owner: 'asha.rao', createdBy: 'ravi' });
        assert.equal(queue.entries[2].followup, undefined);
    });

    it('leaves out a ticket that was answered late while its next deadline is ahead', () => {
        const answeredLate = timer(at('18:00', '2026-12-26'), { respondedAt: at('11:00', '2026-12-20') });
        const queue = queueOf({ overdue: { total: 1, items: [overdue('leads', 'l1', '2026-12-21')] }, tickets: [ticket('t1', '2026-12-30T09:00', answeredLate), ticket('t2', '2026-12-22T11:00')] });
        assert.deepEqual(standing(queue.entries), [
            ['l1', 'late', 'bad', '2026-12-21'],
            ['t2', 'late', 'bad', iso('11:00')],
            ['t1', 'due', 'plain', iso('18:00', '2026-12-26')],
        ]);
        assert.deepEqual([queue.late, queue.tickets], [2, { open: 2, late: 1 }]);
    });

    it('lists the first ones and counts them all, the ones that were never read too', () => {
        const items = Array.from({ length: QUEUE_ROWS + 5 }, (_, i) => overdue('activities', `a${String(i).padStart(3, '0')}`, '2026-12-01'));
        const queue = queueOf({ overdue: { total: 500, items }, tickets: [ticket('t1', '2026-11-30T09:00')] });
        assert.equal(queue.late, 501);
        assert.equal(queue.entries.length, QUEUE_ROWS);
        assert.equal(queue.more, 501 - QUEUE_ROWS);
        assert.equal(queue.entries[0].id, 't1');
    });

    it('never says fewer than none are left out', () => {
        // One came in after it was counted.
        assert.equal(queueOf({ overdue: { total: 0, items: [overdue('leads', 'l1', '2026-12-18')] } }).more, 0);
    });
});

describe('today: the day', () => {
    it('lists what its time passed, then what is left by time, whole days first, then what is done', () => {
        const queue = queueOf({
            today: [
                wholeDays('fair', DAY, '2026-12-23'),
                item('done', iso('09:00'), { end: iso('09:30'), status: COMPLETED_STATUS }),
                item('missed', iso('10:00'), { end: iso('10:30'), overdue: true }),
                item('running', iso('11:30'), { end: iso('12:30') }),
                item('next', iso('16:00'), { end: iso('16:30') }),
            ],
        });
        assert.deepEqual(standing(queue.entries), [
            ['missed', 'late', 'warn', iso('10:00')],
            ['fair', 'due', 'plain', DAY],
            ['running', 'due', 'plain', iso('11:30')],
            ['next', 'due', 'plain', iso('16:00')],
            ['done', 'done', 'plain', iso('09:00')],
        ]);
        assert.deepEqual(queue.today, { done: 1, total: 5 });
        // What went by today is not what the Late number counts.
        assert.equal(queue.late, 0);
    });

    it('gives what began earlier the whole day, and its end once that has passed', () => {
        const queue = queueOf({
            today: [
                item('over', iso('15:00', '2026-12-21'), { end: iso('10:00'), overdue: true }),
                item('goes on', iso('15:00', '2026-12-21'), { end: iso('10:00', '2026-12-24') }),
                // An all-day item without an end reads as overdue from midnight on the calendar.
                item('no end', iso('00:00'), { allDay: true, overdue: true }),
                item('call', iso('09:30'), { overdue: true }),
            ],
        });
        assert.deepEqual(standing(queue.entries), [
            ['call', 'late', 'warn', iso('09:30')],
            ['over', 'late', 'warn', iso('10:00')],
            ['goes on', 'due', 'plain', DAY],
            ['no end', 'due', 'plain', DAY],
        ]);
    });

    it('shows a follow-up as its lead or deal, and as the activity to someone who is only invited', () => {
        const derived = item('l2', iso('17:00'), { key: 'leadFollowup:l2', source: 'leadFollowup', module: 'leads', relatedModule: 'leads', relatedId: 'l2', followupType: 'Email', activityId: null, origin: null });
        const queue = queueOf({ today: [leadCall('f1', 'L1', iso('15:00')), leadCall('f3', 'l3', iso('16:00')), derived], followups: followups('l1', 'l2') });
        assert.deepEqual(refs(queue.entries), ['leads:L1', 'activities:f3', 'leads:l2']);
        assert.deepEqual(queue.entries[0].followup, { module: 'leads', type: 'Call', owner: 'asha.rao', createdBy: 'ravi' });
        assert.equal(queue.entries[1].followup, undefined);
        assert.equal(queue.entries[2].followup?.type, 'Email');
    });

    it('lists a contract by its reminder, late once that has passed', () => {
        const queue = queueOf({ today: [reminder('c1', iso('11:00')), reminder('c2', iso('14:00'))] });
        assert.deepEqual(standing(queue.entries), [
            ['c1', 'late', 'warn', iso('11:00')],
            ['c2', 'due', 'plain', iso('14:00')],
        ]);
    });

    it('lets what is done give way to what is left when the day is longer than the list', () => {
        const done = Array.from({ length: 10 }, (_, i) => item(`done-${i}`, iso('08:00'), { status: COMPLETED_STATUS }));
        const open = Array.from({ length: QUEUE_ROWS - 2 }, (_, i) => item(`open-${i}`, iso('18:00')));
        const queue = queueOf({ today: [...done, ...open] });
        assert.deepEqual(queue.today, { done: 10, total: QUEUE_ROWS + 8 });
        assert.equal(queue.entries.length, QUEUE_ROWS);
        assert.deepEqual(refs(queue.entries.slice(-3)), [`activities:open-${QUEUE_ROWS - 3}`, 'activities:done-0', 'activities:done-1']);
        assert.equal(queue.more, 8);
    });
});

describe('today: a record is listed once', () => {
    it('where it comes first', () => {
        const queue = queueOf({
            overdue: { total: 1, items: [overdue('leads', 'l1', '2026-12-21')] },
            // Its call ran past midnight, so the calendar still has it today.
            today: [leadCall('f1', 'l1', iso('23:45', '2026-12-21'), { end: iso('00:15'), overdue: true }), reminder('c1', iso('15:00'))],
            followups: followups('l1'),
            contracts: [
                { id: 'c1', endDate: new Date('2027-01-06') },
                { id: 'c2', endDate: new Date('2027-01-20') },
            ],
        });
        assert.deepEqual(
            queue.entries.map(({ group, module, id }) => [group, module, id]),
            [
                ['late', 'leads', 'l1'],
                ['today', 'contracts', 'c1'],
                ['waiting', 'contracts', 'c2'],
            ],
        );
        // What is listed elsewhere isn't left out.
        assert.equal(queue.more, 0);
        assert.equal(queue.today.total, 2);
    });

    it('and what was already done on it today as the activity it was', () => {
        const queue = queueOf({
            today: [leadCall('f1', 'l1', iso('09:00'), { status: COMPLETED_STATUS }), leadCall('f2', 'l1', iso('16:00')), leadCall('f3', 'l2', iso('10:00'), { status: COMPLETED_STATUS })],
            followups: followups('l1', 'l2'),
        });
        assert.deepEqual(standing(queue.entries), [
            ['l1', 'due', 'plain', iso('16:00')],
            ['f1', 'done', 'plain', iso('09:00')],
            ['l2', 'done', 'plain', iso('10:00')],
        ]);
        assert.deepEqual(refs(queue.entries), ['leads:l1', 'activities:f1', 'leads:l2']);
        assert.deepEqual(queue.today, { done: 2, total: 3 });
    });
});

describe('today: what waits', () => {
    it('lists approvals, then tickets by their moment with the paused ones last, then contracts by End Date', () => {
        const queue = queueOf({
            approvals: { count: 30, rows: [{ id: 'p1', at: iso('09:00', '2026-12-19') }, { id: 'p2', at: iso('09:00', '2026-12-21') }] },
            tickets: [
                ticket('later', '2026-12-28T18:00'),
                ticket('paused', '2026-12-23T09:00', timer(at('18:00'), { pausedAt: at('10:00') })),
                ticket('sla', '2026-12-30T18:00', timer(at('17:00'))),
                ticket('late', '2026-12-22T09:00'),
                ticket('tomorrow', '2026-12-23T10:00'),
            ],
            contracts: [{ id: 'c1', endDate: new Date(DAY) }, { id: 'c2', endDate: new Date('2027-01-21') }],
        });
        assert.deepEqual(standing(queue.entries), [
            ['late', 'late', 'bad', iso('09:00')],
            ['p1', 'waits', 'plain', iso('09:00', '2026-12-19')],
            ['p2', 'waits', 'plain', iso('09:00', '2026-12-21')],
            ['sla', 'due', 'warn', iso('17:00')],
            ['tomorrow', 'due', 'warn', iso('10:00', '2026-12-23')],
            ['later', 'due', 'plain', iso('18:00', '2026-12-28')],
            ['paused', 'paused', 'plain', iso('09:00', '2026-12-23')],
            ['c1', 'ends', 'warn', DAY],
            ['c2', 'ends', 'warn', '2027-01-21'],
        ]);
        assert.deepEqual(queue.tickets, { open: 5, late: 1 });
        assert.equal(queue.more, 28);
    });

    it('holds each group to its own number of rows', () => {
        const many = QUEUE_ROWS + 7;
        const queue = queueOf({
            overdue: { total: many, items: Array.from({ length: many }, (_, i) => overdue('leads', `l${i}`, '2026-12-01')) },
            today: Array.from({ length: 3 }, (_, i) => item(`a${i}`, iso('15:00'))),
            tickets: Array.from({ length: many }, (_, i) => ticket(`t${i}`, '2026-12-30T18:00')),
        });
        const listed = (group: string) => queue.entries.filter((entry) => entry.group === group).length;
        assert.deepEqual([listed('late'), listed('today'), listed('waiting')], [QUEUE_ROWS, 3, QUEUE_ROWS]);
        assert.equal(queue.more, 14);
        assert.deepEqual([...new Set(queue.entries.map(({ group }) => group))], ['late', 'today', 'waiting']);
    });

    it('is empty without anything', () => {
        assert.deepEqual(queueOf({}), { entries: [], more: 0, late: 0, today: { done: 0, total: 0 }, tickets: { open: 0, late: 0 } });
    });
});

describe('today: the days ahead', () => {
    const items = [
        item('today', iso('15:00')),
        item('late tonight', iso('23:30'), { end: iso('00:30', '2026-12-23') }),
        item('first thing', iso('00:00', '2026-12-23')),
        wholeDays('fair', '2026-12-24', '2026-12-27'),
        item('done', iso('10:00', '2026-12-24'), { status: COMPLETED_STATUS }),
        leadCall('f1', 'l1', iso('11:00', '2026-12-29')),
        reminder('c1', iso('11:00', '2026-12-29')),
        item('too far', iso('00:00', '2026-12-30')),
    ];

    it('counts what is open on each of the next seven days, a longer item on each of its days', () => {
        assert.deepEqual(weekAhead(items, CLOCK), [
            { day: '2026-12-23', count: 2 },
            { day: '2026-12-24', count: 1 },
            { day: '2026-12-25', count: 1 },
            { day: '2026-12-26', count: 1 },
            { day: '2026-12-27', count: 0 },
            { day: '2026-12-28', count: 0 },
            { day: '2026-12-29', count: 2 },
        ]);
    });

    it('takes the items of a business day, midnight to midnight', () => {
        assert.deepEqual(
            itemsOn(items, DAY, TZ).map(({ recordId }) => recordId),
            ['today', 'late tonight'],
        );
        assert.deepEqual(
            itemsOn(items, '2026-12-24', TZ).map(({ recordId }) => recordId),
            ['fair', 'done'],
        );
    });
});
