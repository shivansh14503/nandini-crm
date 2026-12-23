import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CalendarItem } from '../../activities/activity.calendar.js';
import { COMPLETED_STATUS } from '../../activities/activity.schedule.js';
import { NO_STAMPS } from '../../sla/sla.core.js';
import type { Clock } from './screen.context.js';
import type { OverdueItem } from './screen.overdue.js';
import type { DaysDto } from './screen.types.js';
import { itemsOn, lineUp, notDeclined, QUEUE_ROWS, weekAhead, type QueueEntry, type QueueParts } from './today.screen.js';

/** The Today screen: the order of the queue, how each row stands, and what is counted, for today and for other days. */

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

const queueOf = (parts: Partial<QueueParts>, days?: DaysDto) =>
    lineUp({ overdue: { total: 0, items: [] }, tickets: [], today: [], followups: new Map(), approvals: { count: 0, rows: [] }, contracts: [], ...parts }, CLOCK, days);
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
                { id: 'c1', day: '2027-01-06' },
                { id: 'c2', day: '2027-01-20' },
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
            contracts: [{ id: 'c1', day: DAY }, { id: 'c2', day: '2027-01-21' }],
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
            itemsOn(items, { from: DAY, to: DAY }, TZ).map(({ recordId }) => recordId),
            ['today', 'late tonight'],
        );
        assert.deepEqual(
            itemsOn(items, { from: '2026-12-24', to: '2026-12-24' }, TZ).map(({ recordId }) => recordId),
            ['fair', 'done'],
        );
        assert.deepEqual(
            itemsOn(items, { from: '2026-12-27', to: '2026-12-29' }, TZ).map(({ recordId }) => recordId),
            ['f1', 'c1'],
        );
    });

    it('counts each of the days that are asked for instead, a month of them at most', () => {
        assert.deepEqual(weekAhead(items, CLOCK, { from: '2026-12-23', to: '2026-12-24' }), [
            { day: '2026-12-23', count: 2 },
            { day: '2026-12-24', count: 1 },
        ]);
        const quarter = weekAhead(items, CLOCK, { from: '2026-12-01', to: '2027-02-28' });
        assert.deepEqual([quarter.length, quarter[0].day, quarter[30].day, quarter.reduce((sum, { count }) => sum + count, 0)], [31, '2026-12-01', '2026-12-31', 10]);
        // Today by its name is still the seven days after it.
        assert.deepEqual(weekAhead(items, CLOCK, { from: DAY, to: DAY }), weekAhead(items, CLOCK));
    });
});

describe('today: what is planned for other days', () => {
    const TOMORROW = { from: '2026-12-23', to: '2026-12-23' };
    const YESTERDAY = { from: '2026-12-21', to: '2026-12-21' };
    /** Monday to Sunday. */
    const WEEK = { from: '2026-12-21', to: '2026-12-27' };

    it('tomorrow: its items, the tickets due and the contracts that end on it, by time', () => {
        const queue = queueOf(
            {
                today: [wholeDays('fair', '2026-12-23', '2026-12-25'), item('meeting', iso('11:00', '2026-12-23'), { end: iso('12:00', '2026-12-23') }), leadCall('f1', 'l1', iso('16:00', '2026-12-23'))],
                followups: followups('l1'),
                tickets: [ticket('due', '2026-12-23T09:00'), ticket('late', '2026-12-22T09:00'), ticket('later', '2026-12-24T09:00'), ticket('by its clock', '2026-12-30T18:00', timer(at('15:00', '2026-12-23')))],
                contracts: [{ id: 'c1', day: '2026-12-23' }],
            },
            TOMORROW,
        );
        assert.deepEqual(standing(queue.entries), [
            ['fair', 'due', 'plain', '2026-12-23'],
            ['c1', 'ends', 'warn', '2026-12-23'],
            ['due', 'due', 'warn', iso('09:00', '2026-12-23')],
            ['meeting', 'due', 'plain', iso('11:00', '2026-12-23')],
            ['by its clock', 'due', 'plain', iso('15:00', '2026-12-23')],
            ['l1', 'due', 'plain', iso('16:00', '2026-12-23')],
        ]);
        assert.ok(queue.entries.every(({ group }) => group === 'today'));
        // Its own items are what is planned; the tickets are those the list holds. Nothing is late yet.
        assert.deepEqual([queue.today, queue.tickets, queue.late, queue.more], [{ done: 0, total: 3 }, { open: 2, late: 0 }, 0, 0]);
        assert.deepEqual(queue.entries.filter(({ renewal }) => renewal).map(({ id }) => id), ['c1']);
    });

    it('yesterday: what was never done is late, what was done is done', () => {
        const queue = queueOf(
            {
                today: [
                    item('done', iso('09:00', '2026-12-21'), { status: COMPLETED_STATUS }),
                    item('missed', iso('15:00', '2026-12-21'), { end: iso('16:00', '2026-12-21'), overdue: true }),
                    // A whole day is over at its midnight, with an end or without.
                    wholeDays('fair', '2026-12-21', DAY, { overdue: true }),
                    item('task', iso('00:00', '2026-12-21'), { allDay: true, overdue: true }),
                    wholeDays('trip', '2026-12-20', '2026-12-24'),
                    reminder('c2', iso('11:00', '2026-12-21')),
                ],
                tickets: [ticket('t1', '2026-12-21T10:00'), ticket('t2', '2026-12-22T09:00')],
                contracts: [{ id: 'c1', day: '2026-12-21' }],
            },
            YESTERDAY,
        );
        assert.deepEqual(standing(queue.entries), [
            ['fair', 'late', 'bad', '2026-12-21'],
            ['task', 'late', 'bad', '2026-12-21'],
            ['c1', 'ended', 'bad', '2026-12-21'],
            ['t1', 'late', 'bad', iso('10:00', '2026-12-21')],
            ['c2', 'late', 'bad', iso('11:00', '2026-12-21')],
            ['missed', 'late', 'bad', iso('15:00', '2026-12-21')],
            ['trip', 'due', 'plain', '2026-12-21'],
            ['done', 'done', 'plain', iso('09:00', '2026-12-21')],
        ]);
        // They stand under their day: nothing of the late group, which belongs to today.
        assert.deepEqual([queue.late, queue.tickets, queue.today], [0, { open: 1, late: 0 }, { done: 1, total: 6 }]);
    });

    it('a week with today in it: all that is late, then day by day, then the approvals', () => {
        const queue = queueOf(
            {
                overdue: { total: 1, items: [overdue('leads', 'l1', '2026-12-10')] },
                today: [
                    item('monday, done', iso('10:00', '2026-12-21'), { status: COMPLETED_STATUS }),
                    item('today, missed', iso('10:00'), { overdue: true }),
                    item('today, later', iso('18:00')),
                    item('friday', iso('09:00', '2026-12-25')),
                    wholeDays('saturday', '2026-12-26', '2026-12-27'),
                ],
                tickets: [ticket('long late', '2026-12-01T09:00'), ticket('thursday', '2026-12-24T10:00'), ticket('next month', '2027-01-20T10:00')],
                approvals: { count: 1, rows: [{ id: 'p1', at: iso('09:00', '2026-12-19') }] },
                contracts: [{ id: 'c1', day: '2026-12-21' }, { id: 'c2', day: '2026-12-25' }],
            },
            WEEK,
        );
        assert.deepEqual(
            queue.entries.map(({ group, id, state }) => [group, id, state]),
            [
                ['late', 'long late', 'late'],
                ['late', 'l1', 'late'],
                ['today', 'c1', 'ended'],
                ['today', 'monday, done', 'done'],
                ['today', 'today, missed', 'late'],
                ['today', 'today, later', 'due'],
                ['today', 'thursday', 'due'],
                ['today', 'c2', 'ends'],
                ['today', 'friday', 'due'],
                ['today', 'saturday', 'due'],
                ['waiting', 'p1', 'waits'],
            ],
        );
        assert.deepEqual([queue.late, queue.tickets, queue.today, queue.more], [2, { open: 2, late: 1 }, { done: 1, total: 5 }, 0]);
        // What its time passed today is not as bad as what was due before.
        assert.deepEqual(standing(queue.entries)[4], ['today, missed', 'late', 'warn', iso('10:00')]);
    });

    it('lists a record once: what is left on it before what was done, whatever comes first', () => {
        const queue = queueOf(
            {
                today: [
                    leadCall('f1', 'l1', iso('09:00', '2026-12-21'), { status: COMPLETED_STATUS }),
                    leadCall('f2', 'l1', iso('16:00', '2026-12-24')),
                    leadCall('f3', 'l2', iso('10:00', '2026-12-21'), { status: COMPLETED_STATUS }),
                    leadCall('f4', 'l2', iso('10:00', '2026-12-23'), { status: COMPLETED_STATUS }),
                    reminder('c1', iso('11:00', '2026-12-23')),
                ],
                followups: followups('l1', 'l2'),
                contracts: [{ id: 'c1', day: '2026-12-26' }],
            },
            WEEK,
        );
        assert.deepEqual(standing(queue.entries), [
            ['f1', 'done', 'plain', iso('09:00', '2026-12-21')],
            ['l2', 'done', 'plain', iso('10:00', '2026-12-21')],
            ['c1', 'due', 'plain', iso('11:00', '2026-12-23')],
            ['f4', 'done', 'plain', iso('10:00', '2026-12-23')],
            ['l1', 'due', 'plain', iso('16:00', '2026-12-24')],
        ]);
        assert.equal(queue.entries.find(({ id }) => id === 'c1')?.renewal, true);
    });

    it('gives what began before the days the first of them, and its end once that has passed on one of them', () => {
        const over = item('over', iso('15:00', '2026-12-20'), { end: iso('10:00'), overdue: true });
        const goesOn = item('goes on', iso('15:00', '2026-12-20'), { end: iso('10:00', '2026-12-24') });
        assert.deepEqual(standing(queueOf({ today: [over, goesOn] }, WEEK).entries), [
            ['goes on', 'due', 'plain', '2026-12-21'],
            ['over', 'late', 'warn', iso('10:00')],
        ]);
        // It ended on none of the days: it held all of this one.
        assert.deepEqual(standing(queueOf({ today: [over] }, YESTERDAY).entries), [['over', 'late', 'warn', '2026-12-21']]);
        // Over at midnight is over on the day before.
        const evening = item('evening', iso('20:00', '2026-12-20'), { end: iso('00:00'), overdue: true });
        assert.deepEqual(standing(queueOf({ today: [evening] }, WEEK).entries), [['evening', 'late', 'bad', iso('00:00')]]);
    });

    it('is the usual queue when the one day is today', () => {
        const parts: Partial<QueueParts> = {
            overdue: { total: 1, items: [overdue('leads', 'l1', '2026-12-21')] },
            today: [item('a', iso('09:00'), { status: COMPLETED_STATUS }), item('b', iso('15:00'))],
            tickets: [ticket('late', '2026-12-22T09:00'), ticket('later', '2026-12-28T18:00')],
            approvals: { count: 1, rows: [{ id: 'p1', at: iso('09:00', '2026-12-19') }] },
            contracts: [{ id: 'c1', day: '2027-01-20' }],
        };
        assert.deepEqual(queueOf(parts, { from: DAY, to: DAY }), queueOf(parts));
        assert.deepEqual(queueOf(parts).entries.map(({ group }) => group), ['late', 'late', 'today', 'today', 'waiting', 'waiting', 'waiting']);
    });
});

describe('today: invitations', () => {
    it('leave out the meetings the viewer declined, never one of their own', () => {
        const items = [
            item('declined', iso('10:00'), { myResponse: 'declined' }),
            item('not answered', iso('10:00'), { myResponse: 'needsAction' }),
            item('maybe', iso('10:00'), { myResponse: 'tentative' }),
            item('not invited', iso('10:00')),
            item('own', iso('10:00'), { assignedTo: 'Neha', myResponse: 'declined' }),
            item('shared', iso('10:00'), { assignedTo: 'ravi, neha', myResponse: 'declined' }),
        ];
        assert.deepEqual(notDeclined(items, 'neha').map(({ recordId }) => recordId), ['not answered', 'maybe', 'not invited', 'own', 'shared']);
    });
});
