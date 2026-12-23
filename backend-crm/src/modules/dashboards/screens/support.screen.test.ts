import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { defaultBusinessHours } from '../../business-hours/businessHours.setting.js';
import { businessMinutesBetween, type BusinessCalendar } from '../../business-hours/businessTime.js';
import { NO_STAMPS, type SlaStamps, type SlaTimer } from '../../sla/sla.core.js';
import type { BucketDto, PersonDto, RankRowDto } from './screen.types.js';
import {
    businessClock,
    byUrgency,
    holdsAll,
    inOptionOrder,
    isGrowing,
    loadOf,
    medianOf,
    queueOf,
    standingOf,
    waitOf,
    type JudgedTicket,
    type OpenTicket,
    type TimedTicket,
} from './support.screen.js';

/** The Support screen: how an open ticket stands, who has what, and how long customers wait. */

const TZ = 'Asia/Kolkata';
/** A wall clock in India as an instant. */
const ist = (wall: string) => new Date(`${wall}:00+05:30`);
/** A wall clock as `Ticket.dueDate` stores it: as if it were UTC. */
const due = (wall: string) => new Date(`${wall}:00Z`);
/** A Tuesday. */
const NOW = ist('2026-12-22T12:00');

const timer = (extra: Partial<SlaTimer & SlaStamps> = {}): SlaTimer & SlaStamps => ({
    ...NO_STAMPS,
    startedAt: ist('2026-12-21T10:00'),
    pausedAt: null,
    pausedMinutes: 0,
    responseDueAt: ist('2026-12-21T12:00'),
    responseWarnAt: ist('2026-12-21T11:30'),
    respondedAt: ist('2026-12-21T10:45'),
    resolveDueAt: ist('2026-12-28T10:00'),
    resolveWarnAt: ist('2026-12-26T10:00'),
    resolvedAt: null,
    ...extra,
});

describe('how an open ticket stands', () => {
    const stands = (dueDate: string, sla: OpenTicket['sla'] = null) => {
        const { state, tone, at } = standingOf({ id: 't', dueDate: due(dueDate), sla }, NOW, TZ);
        return [state, tone, at];
    };

    it('goes by the Due Date, in the business time zone, while no SLA covers it', () => {
        assert.deepEqual(stands('2026-12-22T11:59'), ['late', 'bad', ist('2026-12-22T11:59').toISOString()]);
        assert.deepEqual(stands('2026-12-22T12:01'), ['due', 'warn', ist('2026-12-22T12:01').toISOString()]);
        assert.deepEqual(stands('2026-12-23T12:00'), ['due', 'warn', ist('2026-12-23T12:00').toISOString()]);
        assert.deepEqual(stands('2026-12-23T12:01'), ['due', 'plain', ist('2026-12-23T12:01').toISOString()]);
    });

    it('goes by the SLA clock that runs, whatever the Due Date says', () => {
        assert.deepEqual(stands('2026-12-20T10:00', timer()), ['due', 'plain', ist('2026-12-28T10:00').toISOString()]);
        assert.deepEqual(stands('2026-12-30T10:00', timer({ resolveDueAt: ist('2026-12-22T11:00') })), ['late', 'bad', ist('2026-12-22T11:00').toISOString()]);
        const unanswered = timer({ respondedAt: null, responseDueAt: ist('2026-12-22T15:00'), responseWarnAt: ist('2026-12-22T14:00') });
        assert.deepEqual(stands('2026-12-30T10:00', unanswered), ['due', 'warn', ist('2026-12-22T15:00').toISOString()]);
    });

    it('is due soon from the warning point on, however far the deadline is', () => {
        assert.deepEqual(stands('2026-12-30T10:00', timer({ resolveWarnAt: ist('2026-12-22T11:00') })), ['due', 'warn', ist('2026-12-28T10:00').toISOString()]);
    });

    it('stays late once the first answer came late', () => {
        const answeredLate = timer({ respondedAt: ist('2026-12-21T12:30'), responseBreachedAt: ist('2026-12-21T12:15') });
        assert.deepEqual(stands('2026-12-30T10:00', answeredLate).slice(0, 2), ['late', 'bad']);
    });

    it('is paused with its clock, never due soon, but late once the Due Date is past', () => {
        const held = timer({ pausedAt: ist('2026-12-22T09:00'), resolveDueAt: ist('2026-12-22T14:00'), resolveWarnAt: ist('2026-12-22T08:00') });
        assert.deepEqual(stands('2026-12-22T18:00', held), ['paused', 'plain', ist('2026-12-22T18:00').toISOString()]);
        assert.deepEqual(stands('2026-12-22T10:00', held).slice(0, 2), ['late', 'bad']);
    });
});

const LATE = { state: 'late', tone: 'bad' } as const;
const SOON = { state: 'due', tone: 'warn' } as const;
const FINE = { state: 'due', tone: 'plain' } as const;
const PAUSED = { state: 'paused', tone: 'plain' } as const;

const judged = (id: string, stands: Pick<JudgedTicket, 'state' | 'tone'>, at = '2026-12-22T06:30:00.000Z', extra: Partial<OpenTicket> = {}): JudgedTicket => ({
    id,
    owner: 'asha',
    nature: 'Installation',
    organization: 'ACME TRADERS',
    priority: 'Normal',
    dueDate: NOW,
    sla: null,
    ...stands,
    at,
    ...extra,
});
const idsOf = (tickets: readonly JudgedTicket[]) => tickets.map(({ id }) => id);

describe('the order of the open tickets', () => {
    it('puts the longest late first, then the least time left, then the stopped clocks', () => {
        const tickets = [
            judged('paused', PAUSED, '2026-12-20T06:30:00.000Z'),
            judged('tomorrow', SOON, '2026-12-23T06:30:00.000Z'),
            judged('late-b', LATE, '2026-12-21T06:30:00.000Z'),
            judged('late-a', LATE, '2026-12-21T06:30:00.000Z'),
            judged('today', SOON, '2026-12-22T09:30:00.000Z'),
            judged('longest', LATE, '2026-12-19T06:30:00.000Z'),
        ];
        assert.deepEqual(idsOf(tickets.sort(byUrgency)), ['longest', 'late-a', 'late-b', 'today', 'tomorrow', 'paused']);
    });
});

describe('the list on the screen', () => {
    it('holds the first ten of every filter in the order of all, each ticket once', () => {
        const many = (name: string, count: number, stands: Pick<JudgedTicket, 'state' | 'tone'>, extra: Partial<OpenTicket> = {}) =>
            Array.from({ length: count }, (_, i) => judged(`${name}${String(i).padStart(2, '0')}`, stands, undefined, extra));
        const ordered = [...many('late', 14, LATE), ...many('soon', 12, SOON), ...many('fine', 5, FINE), ...many('nobody', 11, FINE, { owner: '' }), ...many('paused', 3, PAUSED)];
        const queue = idsOf(queueOf(ordered));
        assert.deepEqual(
            queue,
            idsOf([...many('late', 10, LATE), ...many('soon', 10, SOON), ...many('nobody', 10, FINE)]),
        );
    });

    it('lists a late ticket nobody has although ten others are later', () => {
        const ordered = [...Array.from({ length: 12 }, (_, i) => judged(`late${String(i).padStart(2, '0')}`, LATE)), judged('nobody', LATE, undefined, { owner: ' ' }), judged('soon', SOON)];
        assert.deepEqual(idsOf(queueOf(ordered)).slice(9), ['late09', 'nobody', 'soon']);
    });
});

describe('who has the open tickets', () => {
    const get = (username: string): PersonDto => ({ username, name: username.toUpperCase(), photoUrl: null, away: false });
    const everyone = () => true;
    const rowsOf = (tickets: readonly JudgedTicket[], sees = everyone as (username: string) => boolean) =>
        loadOf(tickets, get, sees).map(({ person, open, late, soon }) => [person?.username ?? null, open, late, soon]);

    it('puts the most late first, then due soon, then open, and what nobody has last', () => {
        const tickets = [
            ...['a', 'b', 'c'].map((id) => judged(id, LATE, undefined, { owner: '' })),
            ...['d', 'e', 'f'].map((id) => judged(id, FINE, undefined, { owner: 'busy' })),
            judged('g', SOON, undefined, { owner: 'zara' }),
            judged('h', FINE, undefined, { owner: 'ravi' }),
            judged('i', FINE, undefined, { owner: 'neha' }),
            judged('j', LATE, undefined, { owner: 'asha' }),
            judged('k', PAUSED, undefined, { owner: 'Asha' }),
        ];
        assert.deepEqual(rowsOf(tickets), [
            ['asha', 2, 1, 0],
            ['zara', 1, 0, 1],
            ['busy', 3, 0, 0],
            ['neha', 1, 0, 0],
            ['ravi', 1, 0, 0],
            [null, 3, 3, 0],
        ]);
    });

    it('counts a shared ticket for each of its owners, and has no row for nobody without such a ticket', () => {
        assert.deepEqual(rowsOf([judged('a', LATE, undefined, { owner: 'asha, Ravi' }), judged('b', SOON, undefined, { owner: 'ravi' })]), [
            ['ravi', 2, 1, 1],
            ['asha', 1, 1, 0],
        ]);
    });

    it('leaves out the people whose tickets the viewer sees only some of, never the ones nobody has', () => {
        const tickets = [judged('a', FINE, undefined, { owner: 'asha' }), judged('b', LATE, undefined, { owner: 'ravi' }), judged('c', FINE, undefined, { owner: '' })];
        assert.deepEqual(
            rowsOf(tickets, (username) => username === 'asha'),
            [
                ['asha', 1, 0, 0],
                [null, 1, 0, 0],
            ],
        );
    });
});

describe('the median', () => {
    it('is the middle value, or halfway between the two middle ones', () => {
        assert.equal(medianOf([90, 5, 30]), 30);
        assert.equal(medianOf([100, 9, 20, 31]), 25.5);
        assert.equal(medianOf([7]), 7);
        assert.equal(medianOf([0, 0]), 0);
        assert.equal(medianOf([]), null);
    });
});

describe('business minutes of many tickets', () => {
    /** Split days, a short Saturday, no Sunday, and a holiday on Christmas Friday. */
    const split: BusinessCalendar = {
        timeZone: TZ,
        holidays: new Set(['2026-12-25']),
        hours: {
            holidaysClosed: true,
            week: {
                ...defaultBusinessHours().week,
                '1': [
                    { start: '09:00', end: '13:00' },
                    { start: '14:00', end: '18:30' },
                ],
                '6': [{ start: '10:00', end: '14:00' }],
                '7': [],
            },
        },
    };
    const [first, last] = [ist('2026-12-16T00:00'), ist('2027-01-05T23:59')];

    it('are the ones businessMinutesBetween counts', () => {
        const minutes = businessClock(split, first, last);
        const step = 97 * 60_000;
        const moments = Array.from({ length: Math.floor((last.getTime() - first.getTime()) / step) }, (_, i) => new Date(first.getTime() + i * step + (i % 60) * 1000));
        let compared = 0;
        for (const [i, from] of moments.entries()) {
            for (const to of [moments[i + 1], moments[i + 7], moments[i + 40], moments[i + 150], last]) {
                if (!to) continue;
                assert.equal(minutes(from, to), businessMinutesBetween(split, from, to), `${from.toISOString()} to ${to.toISOString()}`);
                compared += 1;
            }
        }
        assert.ok(compared > 1000);
    });

    it('stand still at night, over lunch, on a Sunday and on a holiday', () => {
        const minutes = businessClock(split, first, last);
        assert.equal(minutes(ist('2026-12-21T12:30'), ist('2026-12-21T14:15')), 45);
        assert.equal(minutes(ist('2026-12-24T18:00'), ist('2026-12-26T11:00')), 120);
        assert.equal(minutes(ist('2026-12-27T08:00'), ist('2026-12-27T20:00')), 0);
        assert.equal(minutes(ist('2026-12-22T11:00'), ist('2026-12-22T10:00')), 0);
    });
});

describe('how long customers wait', () => {
    /** Real minutes, so the figures can be read off the times. */
    const minutes = (from: Date, to: Date) => (to.getTime() - from.getTime()) / 60_000;
    const started = ist('2026-12-21T10:00');
    const after = (mins: number) => new Date(started.getTime() + mins * 60_000);
    const answered = (mins: number, extra: Partial<TimedTicket> = {}): TimedTicket => ({
        ...timer({ startedAt: started, responseDueAt: after(60), respondedAt: after(mins) }),
        wait: 'response',
        part: 'now',
        at: after(mins),
        ...extra,
    });
    const resolved = (mins: number, extra: Partial<TimedTicket> = {}): TimedTicket => ({
        ...timer({ startedAt: started, resolveDueAt: after(480), resolvedAt: after(mins) }),
        wait: 'resolution',
        part: 'now',
        at: after(mins),
        ...extra,
    });

    it('counts the tickets of the period and compares with the ones before', () => {
        const tickets = [answered(10), answered(30), answered(200), answered(80, { part: 'before' }), answered(40, { part: 'before' }), resolved(300)];
        assert.deepEqual(waitOf('response', tickets, minutes, NOW), { value: 30, previous: 60, count: 3, inTime: 2 });
    });

    it('takes the time the clock stood still off a resolution, never under 0, and not off an answer', () => {
        const tickets = [resolved(300, { pausedMinutes: 120 }), resolved(50, { part: 'before', pausedMinutes: 90 }), answered(45, { pausedMinutes: 30 })];
        assert.deepEqual(waitOf('resolution', tickets, minutes, NOW), { value: 180, previous: 0, count: 1, inTime: 1 });
        assert.equal(waitOf('response', tickets, minutes, NOW).value, 45);
    });

    it('is in time when the clock was met: not after its due time, nor once it was stamped as missed', () => {
        const tickets = [answered(60), answered(61), answered(30, { responseBreachedAt: after(20) }), answered(5, { responseDueAt: null })];
        assert.deepEqual(waitOf('response', tickets, minutes, NOW), { value: 45, previous: null, count: 4, inTime: 1 });
    });

    it('says nothing without a ticket', () => {
        assert.deepEqual(waitOf('resolution', [answered(10)], minutes, NOW), { value: null, previous: null, count: 0, inTime: 0 });
    });
});

describe('more opened than closed', () => {
    const buckets = (...states: BucketDto['state'][]) => states.map((state) => ({ state }));

    it('takes the last three finished bars, whatever the running one holds', () => {
        const days = buckets('done', 'done', 'done', 'done', 'running', 'ahead');
        assert.equal(isGrowing(days, [0, 3, 4, 5, 0, null], [9, 2, 1, 4, 9, null]), true);
        assert.equal(isGrowing(days, [9, 3, 4, 5, 9, null], [0, 2, 4, 4, 0, null]), false);
    });

    it('needs three finished bars', () => {
        assert.equal(isGrowing(buckets('done', 'done', 'running'), [5, 5, 5], [0, 0, 0]), false);
    });
});

describe('the breakdown by priority', () => {
    it('keeps the order of the dropdown, then what it lost, then what is not set', () => {
        const row = (key: string, value: number): RankRowDto => ({ key, label: key || 'Not set', person: null, value, previous: null });
        const rows = [row('Old', 9), row('Low', 7), row('urgent', 3), row('Older', 1), row('', 8)];
        assert.deepEqual(
            inOptionOrder(rows, [{ value: 'Urgent' }, { value: 'High' }, { value: 'Low' }]).map(({ key }) => key),
            ['urgent', 'Low', 'Old', 'Older', ''],
        );
    });
});

describe('narrowing the open tickets to a pressed row', () => {
    const ticket = judged('a', FINE, undefined, { owner: 'asha, Ravi', nature: null, priority: ' High ' });

    it('matches as the breakdowns count: any of the owners, whatever the case, and nothing set as empty', () => {
        assert.ok(holdsAll(ticket, [{ field: 'owner', value: 'ravi' }]));
        assert.ok(!holdsAll(ticket, [{ field: 'owner', value: '' }]));
        assert.ok(holdsAll({ ...ticket, owner: '' }, [{ field: 'owner', value: '' }]));
        assert.ok(holdsAll(ticket, [{ field: 'nature', value: '' }, { field: 'priority', value: 'high' }, { field: 'organization', value: 'Acme Traders' }]));
        assert.ok(!holdsAll(ticket, [{ field: 'priority', value: 'high' }, { field: 'nature', value: 'Installation' }]));
        assert.ok(holdsAll(ticket, []));
    });
});
