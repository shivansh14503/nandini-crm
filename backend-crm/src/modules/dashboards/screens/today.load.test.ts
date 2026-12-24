import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { cacheService } from '../../../services/cache.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import { APPROVALS_SETTING } from '../../approvals/approval.setting.js';
import { formConfigService } from '../../form-configs/formConfig.service.js';
import { REPORT_QUERIES } from '../../reports/report.queries.js';
import { BUILT_IN_FORM_CONFIGS } from '../../reports/report.testing.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import type { ReportScope } from '../../shared/listQuery/listEngine.js';
import { settingsService } from '../../settings/settings.service.js';
import type { TodayScreenDto } from './screen.types.js';
import { loadToday } from './today.screen.js';

/** What Today holds: the viewer's own records as far as their role lists them, of the days and under the conditions it is asked for. The order it puts them in is in today.screen.test.ts. */

/** Tuesday 22 December 2026, noon in India. */
const NOW = new Date('2026-12-22T06:30:00Z');
const at = (time: string, day = '2026-12-22') => new Date(`${day}T${time}:00.000+05:30`);
const MODULES = ['activities', 'contracts', 'leads', 'opportunities', 'tickets'] as const;

// ── Records on paper, found as the database finds them ───────────────────────

type Row = Record<string, unknown>;
let records: Record<string, Row[]>;

/** Letter case doesn't tell two values apart. */
const same = (a: unknown, b: unknown) => (typeof a === 'string' && typeof b === 'string' ? a.toLowerCase() === b.toLowerCase() : a === b);
const compared = (holds: (a: number, b: number) => boolean) => (value: unknown, than: unknown) => value instanceof Date && holds(value.getTime(), (than as Date).getTime());
const TESTS: Readonly<Record<string, (value: unknown, than: unknown) => boolean>> = {
    in: (value, list) => (list as unknown[]).some((other) => same(value, other)),
    notIn: (value, list) => !(list as unknown[]).some((other) => same(value, other)),
    not: (value, other) => !same(value, other),
    lt: compared((a, b) => a < b),
    lte: compared((a, b) => a <= b),
    gt: compared((a, b) => a > b),
    gte: compared((a, b) => a >= b),
    some: (rows, where) => (rows as Row[]).some((row) => meets(row, where as Row)),
};
/** Whether a record meets a Prisma `where`; one that asks something else than the tests above fails the test. */
function meets(row: Row, where: Row = {}): boolean {
    return Object.entries(where).every(([key, test]) => {
        if (key === 'AND') return (test as Row[]).every((part) => meets(row, part));
        if (key === 'OR') return (test as Row[]).some((part) => meets(row, part));
        if (test === null || typeof test !== 'object') return same(row[key], test);
        return Object.entries(test).every(([name, than]) => TESTS[name](row[key], than));
    });
}
function modelOnPaper(model: string) {
    const found = ({ where }: { where?: Row } = {}) => (records[model] ?? []).filter((row) => meets(row, where));
    return { findMany: async (asked?: object) => found(asked), findFirst: async (asked?: object) => found(asked)[0] ?? null, findUnique: async () => null, count: async (asked?: object) => found(asked).length };
}

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown): void {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

beforeEach(() => {
    records = {};
    setSnapshotForTests(['own', 'all'].map((view) => ({ name: view, adminPanel: false, permissions: Object.fromEntries(MODULES.map((module) => [module, { view }])) })));
    for (const name of Object.keys(Prisma.ModelName).map((model) => `${model[0].toLowerCase()}${model.slice(1)}`)) stub(name, modelOnPaper(name));
    stub('$queryRaw', async ({ sql, values }: Prisma.Sql) => {
        // The Assigned To values that name several people.
        if (sql.includes("LIKE '%,%'")) return Object.values(records).flat().filter(({ assignedTo }) => String(assignedTo).includes(','));
        const table = /FROM \[dbo\]\.\[(Lead|Opportunity|Contract)\]/.exec(sql)?.[1].toLowerCase() ?? '';
        // Only what the viewer lists, when the question says so.
        const own = sql.includes('[createdBy] IN');
        return (records[table] ?? []).filter((row) => !own || [row.assignedTo, row.createdBy].some((name) => values.includes(name))).map((row) => ({ owner: row.assignedTo, day: '2026-12-22', ...row }));
    });
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    for (const read of ['getOrSet', 'getOrSetGuarded'] as const) mock.method(cacheService, read, async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

const record = (id: string, extra: Row = {}): Row => ({ id, assignedTo: 'neha', createdBy: 'root', isDeleted: false, ...extra });
const ticket = (id: string, extra: Row = {}) => record(id, { ticketStatus: 'Open', dueDate: new Date('2026-12-24T10:00:00Z'), sla: null, ticketSubject: id, ...extra });
const contract = (id: string) => record(id, { contractTitle: id, contractValue: null });
const lead = (id: string, extra: Row = {}) => record(id, { name: 'Kiran', mobile: '9000000001', status: 'New', nextFollowupDate: null, ...extra });
const deal = (id: string, extra: Row = {}) => record(id, { organizationName: 'Acme', contact: 'Kiran', contactNumber: '9000000001', salesStage: 'Demo', grandTotal: 5000, nextFollowupDate: null, ...extra });
const activity = (id: string, startAt: Date, extra: Row = {}) => record(id, { subject: id, followupType: 'Call', status: 'Planned', startAt, endAt: null, allDay: false, timeZone: 'Asia/Kolkata', origin: 'crm', relatedModule: null, relatedId: null, attendees: [], ...extra });
/** The activity that the follow-up of a lead or an opportunity put on the calendar. */
const followup = (id: string, relatedModule: 'leads' | 'opportunities', relatedId: string, extra: Row = {}) => activity(id, at('16:00'), { origin: 'followup', relatedModule, relatedId, ...extra });
/** Somebody else's meeting that Neha is invited to. */
const invited = (responseStatus: string) => ({ assignedTo: 'ravi', attendees: [{ kind: 'user', username: 'neha', responseStatus }] });

const load = (body: object = {}, role = 'own') => loadToday(body, { id: 1, username: 'neha', role } satisfies AuthUser, NOW);
const listed = ({ queue }: TodayScreenDto) => queue.map(({ module, id }) => `${module}:${id}`);

describe('today holds', () => {
    it('the viewer’s own tickets, and those they share with somebody as far as their role lists them', async () => {
        records.ticket = [ticket('mine'), ticket('shared', { assignedTo: 'ravi, neha' }), ticket('his', { assignedTo: 'ravi' }), ticket('closed', { ticketStatus: 'Closed' })];
        const [own, all] = [await load(), await load({}, 'all')];
        assert.deepEqual([listed(own), own.tickets], [['tickets:mine'], { open: 1, late: 0 }]);
        assert.deepEqual([listed(all), all.tickets], [['tickets:mine', 'tickets:shared'], { open: 2, late: 0 }]);
    });

    it('a follow-up as its lead or opportunity, but as no more than the call it is for somebody who is only invited', async () => {
        records.lead = [lead('l1', { assignedTo: 'ravi' })];
        records.opportunity = [deal('o1', { assignedTo: 'ravi' })];
        records.activity = [followup('call', 'leads', 'l1', invited('accepted')), followup('visit', 'opportunities', 'o1', invited('needsAction'))];
        const told = async (role: string) => (await load({}, role)).queue.map(({ module, id, amount, contact }) => [module, id, amount, contact?.phone]);
        assert.deepEqual(await told('own'), [['activities', 'call', null, undefined], ['activities', 'visit', null, undefined]]);
        assert.deepEqual(await told('all'), [['leads', 'l1', null, '9000000001'], ['opportunities', 'o1', 5000, '9000000001']]);
    });

    it('the records a dashlet asks for, a follow-up counted by its lead or opportunity', async () => {
        for (const module of MODULES) mock.method(REPORT_QUERIES[module], 'conditionIds', async ({ ids = [] }: ReportScope) => ids.filter((id) => id.endsWith('2')));
        records = {
            ticket: [ticket('t1'), ticket('t2')],
            contract: [contract('c1'), contract('c2')],
            lead: [lead('l1'), lead('l2')],
            opportunity: [deal('o1'), deal('o2')],
            activity: [activity('call 1', at('15:00')), activity('call 2', at('15:00')), ...['1', '2'].flatMap((n) => [followup(`f${n}`, 'leads', `l${n}`), followup(`g${n}`, 'opportunities', `o${n}`)])],
        };
        const conditions = { match: 'all', conditions: [{ field: 'status', op: 'in', values: ['x'] }] };
        const under = async (...modules: (typeof MODULES)[number][]) => listed(await load({ records: Object.fromEntries(modules.map((module) => [module, { conditions }])) }));
        const everything = await under();
        assert.deepEqual([...everything].sort(), ['activities:call 1', 'activities:call 2', 'contracts:c1', 'contracts:c2', 'leads:l1', 'leads:l2', 'opportunities:o1', 'opportunities:o2', 'tickets:t1', 'tickets:t2']);
        const LOSES = { activities: 'activities:call 1', contracts: 'contracts:c1', leads: 'leads:l1', opportunities: 'opportunities:o1', tickets: 'tickets:t1' };
        for (const module of MODULES) assert.deepEqual(await under(module), everything.filter((ref) => ref !== LOSES[module]), module);
    });

    it('the meetings the viewer didn’t decline', async () => {
        records.activity = ['accepted', 'needsAction', 'declined'].map((reply, i) => activity(reply, at(`1${i + 3}:00`), invited(reply)));
        records.activity.push(activity('declined too', at('10:00', '2026-12-23'), invited('declined')));
        const { queue, today, week } = await load();
        assert.deepEqual([queue.map(({ id }) => id), today, week[0]], [['accepted', 'needsAction'], { done: 0, total: 2 }, { day: '2026-12-23', count: 0 }]);
    });

    it('every one of the days it is asked for, behind or ahead', async () => {
        records.activity = ['19', '20', '21', '22', '23', '25', '26'].map((day) => activity(day, at('18:00', `2026-12-${day}`)));
        const between = async (from: string, to: string) => {
            const { queue, week } = await load({ period: { preset: 'custom', from, to } });
            return [queue.map(({ id }) => id), week.map(({ count }) => count)];
        };
        assert.deepEqual(await between('2026-12-23', '2026-12-25'), [['23', '25'], [1, 0, 1]]);
        assert.deepEqual(await between('2026-12-20', '2026-12-21'), [['20', '21'], [1, 1]]);
    });

    it('the approvals that wait for the viewer, only when today is one of the days', async () => {
        mock.method(settingsService, 'read', async (setting: unknown) => ({ enabled: setting === APPROVALS_SETTING }));
        const request = (id: string, approver: string): Row => ({ id, status: 'pending', recordLabel: id, processName: 'Discount', submittedBy: 'ravi', stepStartedAt: at('09:00'), tasks: [{ approver, status: 'waiting' }] });
        records.approvalRequest = [request('p1', 'neha'), request('p2', 'divya')];
        const waiting = async (preset: string) => {
            const answer = await load({ period: { preset } });
            return [answer.approvals, listed(answer)];
        };
        for (const preset of ['today', 'this_week']) assert.deepEqual(await waiting(preset), [1, ['approvals:p1']], preset);
        for (const preset of ['tomorrow', 'yesterday', 'next_week']) assert.deepEqual(await waiting(preset), [null, []], preset);
    });
});
