import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { CalendarItem } from '../activities/activity.calendar.js';
import { COMPLETED_STATUS } from '../activities/activity.schedule.js';
import { NO_STAMPS } from '../sla/sla.core.js';
import { MY_DAY_ROWS, oldestFirst, scheduleSection, ticketSection, type MyDayRow, type MyTicketRow } from './dashboard.myDay.js';

/** My Day (Jira CRM-594): how the day's items, the overdue rows and the open tickets become the strip's sections. */

const TZ = 'Asia/Kolkata';
const NOW = new Date('2026-12-17T06:30:00.000Z'); // noon in India

const item = (key: string, start: string, extra: Partial<CalendarItem> = {}): CalendarItem => ({
    key,
    source: 'activity',
    module: 'activities',
    recordId: key,
    title: key,
    followupType: 'Call',
    start,
    end: null,
    allDay: false,
    startDay: null,
    endDay: null,
    status: 'Planned',
    assignedTo: 'asha',
    relatedModule: '',
    relatedId: '',
    relatedTo: 'Acme Traders',
    location: '',
    attendeeCount: 0,
    myResponse: null,
    editable: true,
    overdue: false,
    activityId: key,
    origin: 'crm',
    syncState: null,
    ...extra,
});

describe('My Day: today\'s schedule', () => {
    it('counts what is left, flags what is late and finds what comes next', () => {
        const section = scheduleSection(
            [
                item('done', '2026-12-17T03:30:00.000Z', { status: COMPLETED_STATUS }),
                item('late', '2026-12-17T04:30:00.000Z', { overdue: true }),
                item('next', '2026-12-17T08:30:00.000Z'),
                item('later', '2026-12-17T10:30:00.000Z'),
            ],
            NOW,
        );
        assert.equal(section.count, 3);
        assert.equal(section.alert, 1);
        assert.equal(section.nextAt, '2026-12-17T08:30:00.000Z');
        assert.deepEqual(
            section.rows.map((row) => [row.key, row.tone]),
            [
                ['done', 'done'],
                ['late', 'danger'],
                ['next', 'default'],
                ['later', 'default'],
            ],
        );
        assert.equal(section.rows[1].subtitle, 'Call · Acme Traders');
    });

    it('shows an all-day item by its day and a follow-up by what it is', () => {
        const section = scheduleSection(
            [
                item('holiday', '2026-12-16T18:30:00.000Z', { allDay: true, startDay: '2026-12-17', endDay: '2026-12-17' }),
                item('lead', '2026-12-17T05:30:00.000Z', { source: 'leadFollowup', module: 'leads', followupType: null, activityId: null }),
            ],
            NOW,
        );
        assert.deepEqual([section.rows[0].at, section.rows[0].day], [null, '2026-12-17']);
        assert.equal(section.rows[1].subtitle, 'Lead follow-up');
        assert.equal(section.nextAt, null);
    });

    it('drops finished items first when the day is longer than the list', () => {
        const done = Array.from({ length: 5 }, (_, i) => item(`done-${i}`, '2026-12-17T03:30:00.000Z', { status: COMPLETED_STATUS }));
        const open = Array.from({ length: MY_DAY_ROWS }, (_, i) => item(`open-${i}`, '2026-12-17T08:30:00.000Z'));
        const section = scheduleSection([...done, ...open], NOW);
        assert.equal(section.count, MY_DAY_ROWS);
        assert.equal(section.rows.length, MY_DAY_ROWS);
        assert.ok(section.rows.every((row) => row.key.startsWith('open-')));
    });
});

describe('My Day: overdue', () => {
    it('lists the oldest first, a day-only row at the start of its day', () => {
        const row = (key: string, at: string | null, day: string | null): MyDayRow => ({ key, module: 'activities', recordId: key, title: key, subtitle: '', at, day, tone: 'danger', tag: null });
        const rows = [row('c', '2026-12-16T09:00:00.000Z', null), row('b', null, '2026-12-16'), row('a', '2026-12-10T09:00:00.000Z', null), row('aa', '2026-12-10T09:00:00.000Z', null)];
        assert.deepEqual(
            oldestFirst(rows).map((r) => r.key),
            ['a', 'aa', 'b', 'c'],
        );
    });
});

describe('My Day: my open tickets', () => {
    const ticket = (id: string, dueDate: string, sla: MyTicketRow['sla'] = null): MyTicketRow => ({
        id,
        ticketNumber: `TKT-${id}`,
        ticketSubject: `Subject ${id}`,
        organizationName: 'Acme Traders',
        dueDate: new Date(dueDate),
        sla,
    });
    const timer = (resolveDueAt: string, extra: Partial<NonNullable<MyTicketRow['sla']>> = {}): NonNullable<MyTicketRow['sla']> => ({
        ...NO_STAMPS,
        policyName: 'Standard',
        startedAt: new Date('2026-12-16T04:00:00.000Z'),
        pausedAt: null,
        pausedMinutes: 0,
        responseDueAt: new Date('2026-12-16T05:00:00.000Z'),
        responseWarnAt: new Date('2026-12-16T04:45:00.000Z'),
        respondedAt: new Date('2026-12-16T04:30:00.000Z'),
        resolveDueAt: new Date(resolveDueAt),
        resolveWarnAt: new Date(Date.parse(resolveDueAt) - 3_600_000),
        resolvedAt: null,
        ...extra,
    });

    it('puts breached and late tickets first, then the nearest deadline', () => {
        const section = ticketSection(
            [
                ticket('far', '2026-12-20T18:00:00.000Z'),
                ticket('breached', '2026-12-25T18:00:00.000Z', timer('2026-12-17T05:00:00.000Z')),
                ticket('soon', '2026-12-25T18:00:00.000Z', timer('2026-12-17T07:00:00.000Z')),
                ticket('overdue', '2026-12-15T18:00:00.000Z'),
            ],
            9,
            NOW,
            TZ,
        );
        assert.equal(section.count, 9);
        assert.equal(section.alert, 2);
        assert.deepEqual(
            section.rows.map((row) => [row.recordId, row.tag, row.tone]),
            [
                ['overdue', 'Overdue', 'danger'],
                ['breached', 'SLA breached', 'danger'],
                ['soon', 'SLA due soon', 'warning'],
                ['far', null, 'default'],
            ],
        );
        assert.equal(section.nextAt, '2026-12-17T07:00:00.000Z');
        assert.equal(section.rows[0].subtitle, 'TKT-overdue · Acme Traders');
    });

    it('reads a ticket without a timer by its own Due Date, in the business time zone', () => {
        const section = ticketSection([ticket('plain', '2026-12-18T10:00:00.000Z')], 1, NOW, TZ);
        assert.equal(section.rows[0].at, '2026-12-18T04:30:00.000Z');
        assert.equal(section.alert, 0);
        assert.equal(section.nextAt, null);
    });

    it('does not count down a paused timer', () => {
        const [row] = ticketSection([ticket('held', '2026-12-25T18:00:00.000Z', timer('2026-12-17T07:00:00.000Z', { pausedAt: new Date('2026-12-17T06:00:00.000Z') }))], 1, NOW, TZ).rows;
        assert.equal(row.tag, 'SLA paused');
        assert.equal(row.at, '2026-12-25T12:30:00.000Z');
    });
});
