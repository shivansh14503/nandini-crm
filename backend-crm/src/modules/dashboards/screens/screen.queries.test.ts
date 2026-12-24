import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../../config/prisma.js';
import { Prisma } from '../../../generated/prisma/client.js';
import { cacheService } from '../../../services/cache.service.js';
import type { AuthUser } from '../../../types/user.types.js';
import { formConfigService } from '../../form-configs/formConfig.service.js';
import { REPORT_QUERIES } from '../../reports/report.queries.js';
import { reportService } from '../../reports/report.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../../reports/report.testing.js';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import { loadAttention } from '../dashboard.attention.js';
import { loadRenewals } from './renewals.screen.js';
import { loadSales } from './sales.screen.js';
import { clockAt, type CountedModule } from './screen.context.js';
import { loadRecords } from './screen.records.js';
import { presentRows } from './screen.rows.js';
import { RECORD_SETS, type RecordSetKey } from './screen.types.js';
import { loadSupport } from './support.screen.js';
import { loadTeam } from './team.screen.js';
import { loadToday } from './today.screen.js';

/**
 * What the screens ask the database: whose records, which of them, and nothing they weren't asked for. A number that lost
 * its access rule, its people or its conditions still looks like a number, so the questions themselves are looked at here.
 * The database only writes them down, and finds nothing.
 */

// ── A database on paper ──────────────────────────────────────────────────────

interface Question {
    /** `sql`, or a model's method (`ticket.findMany`). */
    of: string;
    text: string;
    values: unknown[];
}
let asked: Question[] = [];
/** What a model's method finds instead of nothing. */
let found: Record<string, unknown> = {};
/** The cached reads: their key, and whether they were to be read again. */
let cached: { key: string; refresh: boolean }[] = [];

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function put(name: string, value: unknown) {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value, configurable: true, writable: true });
}
const NOTHING: Readonly<Record<string, unknown>> = { findMany: [], groupBy: [], count: 0 };
const modelOnPaper = (model: string) =>
    new Proxy(
        {},
        {
            get: (_, method: string) => async (args: unknown) => {
                const of = `${model}.${method}`;
                asked.push({ of, text: JSON.stringify(args), values: [] });
                return found[of] ?? NOTHING[method] ?? null;
            },
        },
    );

const MODULES: readonly CountedModule[] = ['activities', 'contracts', 'leads', 'opportunities', 'quotations', 'tickets'];
const user: AuthUser = { id: 1, username: 'neha', role: 'Own' };
const roleWith = (name: string, view: string) => ({ name, adminPanel: false, permissions: Object.fromEntries([...MODULES, 'contacts'].map((module) => [module, { view, create: 'all' }])) });
/** What a dashlet asks of every module, and the ids the engine then says count. */
const CONDITIONS = Object.fromEntries(MODULES.map((module) => [module, { conditions: { match: 'all', conditions: [{ field: 'status', op: 'in', values: ['x'] }] } }]));
const idsOf = (module: string) => `["${module} that count"]`;

beforeEach(() => {
    [asked, found, cached] = [[], {}, []];
    setSnapshotForTests([roleWith('Own', 'own'), roleWith('All', 'all')]);
    for (const name of Object.keys(Prisma.ModelName)) put(`${name[0].toLowerCase()}${name.slice(1)}`, modelOnPaper(`${name[0].toLowerCase()}${name.slice(1)}`));
    put('$queryRaw', async (sql: Prisma.Sql) => {
        asked.push({ of: 'sql', text: sql.sql.replace(/\s+/g, ' '), values: [...sql.values] });
        // The one row of the queries that always have one.
        return /AS \[found\]|AS \[any\]|MIN\(/.test(sql.sql) ? [{ found: 1, any: 1, timed: 0, from: null, to: null }] : [];
    });
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    mock.method(cacheService, 'getOrSet', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(cacheService, 'getOrSetGuarded', async (key: string, _seconds: number, load: () => Promise<unknown>, options: { refresh?: boolean } = {}) => {
        if (key.startsWith('cache:dashboard:screen:')) cached.push({ key, refresh: options.refresh === true });
        return load();
    });
    for (const module of MODULES) mock.method(REPORT_QUERIES[module], 'conditionIds', async () => [`${module} that count`]);
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

/** The tables of records, and the name each has in the screens' queries. */
const TABLES: Readonly<Record<string, { alias: string; module: CountedModule }>> = {
    Activity: { alias: 'a', module: 'activities' },
    Contract: { alias: 'c', module: 'contracts' },
    Lead: { alias: 'l', module: 'leads' },
    Opportunity: { alias: 'o', module: 'opportunities' },
    Quotation: { alias: 'q', module: 'quotations' },
    Ticket: { alias: 't', module: 'tickets' },
};
/**
 * The SQL that counts or lists records of a module: each with the module, and the name its table has in there. Not a look at
 * whether there is any, or at when something last happened to a record.
 */
const readsOf = () =>
    asked
        .filter(({ of }) => of === 'sql')
        .flatMap((question) =>
            Object.entries(TABLES)
                .filter(([table, { alias }]) => new RegExp(`(?<!SELECT 1 |SELECT MAX\\(\\[a\\]\\.\\[updatedAt\\]\\) )FROM \\[dbo\\]\\.\\[${table}\\] AS \\[${alias}\\]`).test(question.text))
                .map(([, { alias, module }]) => ({ ...question, alias, module })),
        );
type Read = ReturnType<typeof readsOf>[number];

const isOwn = ({ text, values, alias }: Read) => text.includes(`([${alias}].[assignedTo] IN (?) OR [${alias}].[createdBy] IN (?))`) && values.filter((value) => value === 'neha').length >= 2;
const isOfPeople = ({ text, values, alias }: Read) => text.includes(`[${alias}].[assignedTo] COLLATE DATABASE_DEFAULT IN (SELECT`) && values.includes('["neha"]');
const isAsAsked = ({ text, values, alias, module }: Read) => text.includes(`[${alias}].[id] COLLATE DATABASE_DEFAULT IN (SELECT`) && values.includes(idsOf(module));

// ── The records behind the numbers ───────────────────────────────────────────

/** The one whose records are found by the model, not by SQL. */
const BY_MODEL: RecordSetKey = 'overdue-work';

describe('every set of records', () => {
    for (const set of RECORD_SETS.filter((key) => key !== BY_MODEL)) {
        it(`${set}: keeps to what the viewer lists, the page's people and what was asked`, async () => {
            await loadRecords({ set, people: { kind: 'me' }, records: CONDITIONS }, user);
            const reads = readsOf();
            assert.ok(reads.length > 0, 'it reads records');
            for (const read of reads) {
                assert.ok(isOwn(read), `the access rule of ${read.module}: ${read.text}`);
                assert.ok(isOfPeople(read), `the people: ${read.text}`);
                assert.ok(isAsAsked(read), `the conditions on ${read.module}: ${read.text}`);
            }
        });

        it(`${set}: asks for no more than that`, async () => {
            await loadRecords({ set }, { ...user, role: 'All' });
            for (const read of readsOf()) assert.deepEqual([isOwn(read), isOfPeople(read), isAsAsked(read)], [false, false, false], read.text);
        });
    }

    it('overdue work: keeps to them too', async () => {
        const mine = { id: 'mine', assignedTo: 'neha', createdBy: 'neha', followupType: null, startAt: new Date('2026-12-01'), allDay: false, nextFollowupDate: new Date('2026-12-01') };
        found = { 'activity.findMany': [mine], 'lead.findMany': [mine], 'opportunity.findMany': [mine] };
        const { count } = await loadRecords({ set: BY_MODEL, people: { kind: 'me' }, records: CONDITIONS }, user);
        const reads = asked.filter(({ of }) => ['activity.findMany', 'lead.findMany', 'opportunity.findMany'].includes(of));
        assert.equal(reads.length, 3);
        for (const { of, text } of reads) {
            assert.match(text, /"OR":\[\{"assignedTo":"neha"\},\{"createdBy":"neha"\}/, `the access rule of ${of}`);
            assert.match(text, /"assignedTo":\{"in":\["neha"\]\}/, `the people of ${of}`);
        }
        // What was found isn't among the ids that count.
        assert.equal(count, 0);
        assert.equal((await loadRecords({ set: BY_MODEL }, user)).count, 0);
        found['lead.count'] = 7;
        assert.equal((await loadRecords({ set: BY_MODEL }, user)).count, 7);
    });
});

describe('what a set holds', () => {
    /**
     * Whether a question would find a record, as far as it tests the record's own columns one by one (`=`, `<>`, `IN`,
     * `IS NULL`); whatever else it asks is taken as met.
     */
    function finds({ text, values, alias }: Read, record: Record<string, unknown>): boolean {
        const tests = text.matchAll(new RegExp(`\\[${alias}\\]\\.\\[(\\w+)\\] (=|<>|IN|NOT IN|IS NULL)(?: \\(?([?,0]+)\\)?)?`, 'g'));
        return [...tests].every(({ 1: column, 2: how, 3: marks = '', index }) => {
            if (!(column in record)) return true;
            if (how === 'IS NULL') return record[column] === null;
            const first = text.slice(0, index).split('?').length - 1;
            const than = marks === '0' ? [0] : values.slice(first, first + marks.split('?').length - 1);
            return than.includes(record[column]) === (how === '=' || how === 'IN');
        });
    }
    /** Those of `values` that a record can have in `column` and still be found for the set. */
    const foundIn = async (set: RecordSetKey, column: string, values: unknown[]) => {
        asked = [];
        await loadRecords({ set }, user);
        const reads = readsOf();
        assert.ok(reads.length > 0, set);
        return values.filter((value) => reads.every((read) => finds(read, { [column]: value })));
    };

    it('no record that was deleted', async () => {
        for (const set of RECORD_SETS.filter((key) => key !== BY_MODEL)) assert.deepEqual(await foundIn(set, 'isDeleted', [0, 1]), [0], set);
    });

    it('deals by their stage, and contracts that end until they are marked Expired', async () => {
        const stages = ['Demo', 'Closed Won', 'Closed Lost'];
        for (const set of ['open-deals', 'quiet-deals'] as const) assert.deepEqual(await foundIn(set, 'salesStage', stages), ['Demo'], set);
        assert.deepEqual(await foundIn('won', 'salesStage', stages), ['Closed Won']);
        for (const set of ['ending-contracts', 'ended-contracts'] as const) assert.deepEqual(await foundIn(set, 'status', ['Active', 'Expired']), ['Active'], set);
    });

    it('an offer once, however often it was revised; of those about to expire, the version the customer has', async () => {
        assert.deepEqual(await foundIn('quotations', 'revisionOfId', [null, 'q1']), [null]);
        assert.deepEqual(await foundIn('expiring-quotes', 'revisionOfId', [null, 'q1']), [null, 'q1']);
    });

    it('deals as quiet by the last that happened to them: a change, an activity, an email sent from the deal or logged from a mailbox', async () => {
        await loadRecords({ set: 'quiet-deals' }, user);
        const [{ text }] = readsOf();
        const latest = [...text.matchAll(/SELECT MAX\(\[(\w)\]\.\[\w+\]\) FROM \[dbo\]\.\[(\w+)\] AS \[\1\] WHERE \[\1\]\.\[\w+\] = \? AND \[\1\]\.\[\w+\] = \[o\]\.\[id\]/g)].map(([, , table]) => table);
        assert.deepEqual(latest.sort(), ['Activity', 'LoggedEmailLink', 'RecordEmail']);
        assert.match(text, /VALUES \(\[o\]\.\[updatedAt\]\)/);
    });
});

// ── The screens ──────────────────────────────────────────────────────────────

describe('the numbers of a screen', () => {
    const SCREENS = { sales: loadSales, support: loadSupport, renewals: loadRenewals };

    for (const [screen, load] of Object.entries(SCREENS)) {
        it(`${screen}: all of them keep to the viewer's records, the people and what was asked`, async () => {
            await load({ people: { kind: 'me' }, records: CONDITIONS, period: { preset: 'this_month' } }, user);
            const reads = readsOf();
            assert.ok(reads.length > 2);
            for (const read of reads) assert.deepEqual([isOwn(read), isOfPeople(read), isAsAsked(read)], [true, true, true], read.text);
        });

        it(`${screen}: is empty only for somebody without any record at all`, async () => {
            await load({ people: { kind: 'me' }, records: CONDITIONS }, user);
            const [question, ...others] = asked.filter(({ of, text }) => of === 'sql' && /EXISTS \(SELECT 1 FROM \[dbo\]\.\[(Lead|Opportunity|Contract|Ticket)\] AS \[[loct]\] WHERE \[[loct]\]\.\[isDeleted\] = 0/.test(text) && / THEN 1 ELSE 0 END AS \[(found|any)\]/.test(text));
            assert.equal(others.length, 0);
            assert.match(question.text, /\[createdBy\] IN \(\?\)/);
            assert.doesNotMatch(question.text, /OPENJSON/);
            assert.ok(question.values.every((value) => value === 'neha'));
        });
    }

    it('sales: hold no goal against some of the deals', async () => {
        const goals = () => asked.filter(({ of }) => of === 'userGoal.findMany').length;
        await loadSales({ period: { preset: 'this_month' } }, user);
        assert.equal(goals(), 1);
        await loadSales({ period: { preset: 'this_month' }, records: { leads: CONDITIONS.leads, opportunities: { columns: ['type'] } } }, user);
        assert.equal(goals(), 2);
        const { goal } = await loadSales({ period: { preset: 'this_month' }, records: CONDITIONS }, user);
        assert.deepEqual([goals(), goal], [2, null]);
    });

    it('a module the screen isn’t made of is not looked at', async () => {
        await loadRenewals({ records: { leads: CONDITIONS.leads, tickets: CONDITIONS.tickets } }, user);
        assert.ok(readsOf().length > 0 && !readsOf().some(isAsAsked));
        assert.ok(!asked.some(({ values }) => values.includes(idsOf('leads'))));
    });

    it('team: is always all of the team’s work, as far as the viewer sees it', async () => {
        await loadTeam({ people: { kind: 'me' }, records: CONDITIONS }, { ...user, role: 'Own' });
        for (const read of readsOf()) assert.deepEqual([isOwn(read), isOfPeople(read), isAsAsked(read)], [true, true, false], read.text);
        const models = asked.filter(({ of }) => /^(activity|lead|opportunity|ticket)\.(groupBy|findMany|count)$/.test(of));
        assert.deepEqual([...new Set(models.map(({ of }) => of))].sort(), ['activity.groupBy', 'lead.groupBy', 'opportunity.groupBy', 'ticket.findMany']);
        for (const { of, text } of models) assert.match(text, /\{"createdBy":"neha"\}/, of);
        for (const { of, text } of models) assert.match(text, /"assignedTo":\{"in":\["neha"\]\}/, of);
    });
});

describe('needs attention', () => {
    it('is about the people it is asked for, in each of its kinds', async () => {
        for (const kind of ['me', 'everyone']) {
            asked = [];
            await loadAttention({ people: { kind } }, { ...user, role: 'All' });
            // Tickets and quiet deals are asked for in SQL, what is overdue of the models.
            const overdue = asked.filter(({ of }) => /^(activity|lead|opportunity)\.count$/.test(of)).map(({ of, text }) => ({ of, narrowed: text.includes('"assignedTo":{"in":["neha"]}') }));
            const asks = [...readsOf().map((read) => ({ of: read.module as string, narrowed: isOfPeople(read) })), ...overdue];
            assert.deepEqual([...new Set(asks.map(({ of }) => of))].sort(), ['activity.count', 'lead.count', 'opportunities', 'opportunity.count', 'tickets']);
            for (const { of, narrowed } of asks) assert.equal(narrowed, kind === 'me', `${of} for ${kind}`);
        }
    });
});

// ── What an answer is kept under ─────────────────────────────────────────────

describe('refresh', () => {
    const LOADERS = { sales: loadSales, support: loadSupport, team: loadTeam, renewals: loadRenewals, today: loadToday, attention: loadAttention };

    for (const [screen, load] of Object.entries(LOADERS)) {
        it(`${screen}: is counted again under the key it is kept under`, async () => {
            // All time has a second answer that is kept, the days it covers.
            const body = { period: { preset: screen === 'today' || screen === 'attention' ? 'today' : 'all' } };
            await load(body, user);
            const usual = cached;
            cached = [];
            await load({ ...body, fresh: true }, user);
            assert.ok(usual.length > 0);
            assert.deepEqual([usual.map(({ refresh }) => refresh), cached.map(({ refresh }) => refresh)], [usual.map(() => false), usual.map(() => true)]);
            assert.deepEqual(
                cached.map(({ key }) => key),
                usual.map(({ key }) => key),
            );
        });
    }
});

describe('more rows than an answer holds by itself', () => {
    const LOADERS = { sales: loadSales, support: loadSupport, renewals: loadRenewals, attention: loadAttention };

    for (const [screen, load] of Object.entries(LOADERS)) {
        it(`${screen}: are another answer`, async () => {
            const keyOf = async (body: object) => {
                cached = [];
                await load(body, user);
                return cached.map(({ key }) => key);
            };
            const [usual, fewer, more] = [await keyOf({}), await keyOf({ rows: 3 }), await keyOf({ rows: 50 })];
            assert.deepEqual(fewer, usual);
            assert.notDeepEqual(more, usual);
        });
    }
});

// ── Today ────────────────────────────────────────────────────────────────────

describe('today: what isn’t asked for isn’t read', () => {
    /** The records that were read, and the approvals. */
    const read = async (body: unknown) => {
        asked = [];
        await loadToday(body, user, new Date('2026-12-22T06:30:00Z'));
        // An empty day asks whether there is any record at all; the goals are the month's.
        const models = asked.flatMap(({ of }) => (/^(activity|lead|opportunity|contract|ticket)\.(findMany|count)$/.test(of) ? [of.split('.')[0]] : []));
        return [...new Set([...models, ...(asked.some(({ of, text }) => of === 'sql' && text.includes('FROM [dbo].[Contract] AS [c]')) ? ['contract'] : [])])].sort();
    };

    it('kinds of work', async () => {
        assert.deepEqual(await read({}), ['activity', 'contract', 'lead', 'opportunity', 'ticket']);
        assert.deepEqual(await read({ kinds: ['tickets'] }), ['ticket']);
        assert.deepEqual(await read({ kinds: ['activities'] }), ['activity']);
        assert.deepEqual(await read({ kinds: ['renewals'] }), ['contract']);
        // The activity a follow-up put on the calendar stands for it.
        assert.deepEqual(await read({ kinds: ['followups'] }), ['activity', 'lead', 'opportunity']);
        assert.deepEqual(await read({ kinds: ['approvals'] }), []);
    });

    it('says nothing about the kinds that weren’t asked for', async () => {
        const { tickets, renewals, today } = await loadToday({ kinds: ['activities'] }, user);
        assert.deepEqual([tickets, renewals, today], [null, null, { done: 0, total: 0 }]);
        assert.deepEqual((await loadToday({}, user)).tickets, { open: 0, late: 0 });
    });

    it('what was due before today, on days without today', async () => {
        const overdue = () => asked.filter(({ of }) => of === 'lead.count').length;
        await read({});
        assert.equal(overdue(), 1);
        await read({ period: { preset: 'this_week' } });
        assert.equal(overdue(), 1);
        for (const preset of ['tomorrow', 'yesterday', 'next_week']) {
            await read({ period: { preset } });
            assert.equal(overdue(), 0, preset);
        }
    });

    it('answers for today when today is asked for, or no days at all', async () => {
        const keyOf = async (body: unknown) => {
            cached = [];
            await loadToday(body, user);
            return cached[0].key;
        };
        const usual = await keyOf({});
        for (const body of [{ period: { preset: 'today' } }, { period: { preset: 'all' } }, { period: null, kinds: null }, { kinds: ['renewals', 'approvals', 'tickets', 'followups', 'activities'] }]) assert.equal(await keyOf(body), usual, JSON.stringify(body));
        for (const body of [{ period: { preset: 'tomorrow' } }, { kinds: ['tickets'] }, { records: { leads: CONDITIONS.leads } }]) assert.notEqual(await keyOf(body), usual, JSON.stringify(body));
        await assert.rejects(loadToday({ kinds: [] }, user));
    });

    it('is the viewer’s own, whoever the page is narrowed to', async () => {
        await loadToday({ people: { kind: 'user', username: 'ravi' } }, { ...user, role: 'All' });
        const reads = asked.filter(({ of }) => /^(activity|lead|opportunity|ticket)\.findMany$/.test(of));
        assert.ok(reads.length > 0);
        for (const { of, text } of reads) assert.match(text, /"assignedTo":\{"in":\["neha"\]\}/, of);
        assert.ok(readsOf().every(isOfPeople));
    });
});

// ── Rows ─────────────────────────────────────────────────────────────────────

describe('the fields a dashlet adds to its rows', () => {
    it('are read of the listed records as the viewer, and stand on their rows', async () => {
        const source = { key: 'source', label: 'Source', type: 'text', text: 'Phone' };
        const cells = mock.method(reportService, 'cells', async () => new Map([['t1', [source]]]));
        found = { 'ticket.findMany': ['T1', 't2'].map((id) => ({ id, ticketSubject: id, organizationName: 'Acme', assignedTo: 'neha', createdBy: 'neha' })) };
        const records = { tickets: { tests: null, within: null, kept: null, columns: ['source'] } };
        const rows = await presentRows('tickets', ['T1', 't2'], { user, clock: clockAt(new Date('2026-12-22T06:30:00Z')), records });
        assert.deepEqual(rows.map((row) => [row.id, row.cells]), [['T1', [source]], ['t2', undefined]]);
        assert.deepEqual(cells.mock.calls.map((call) => call.arguments), [['tickets', ['source'], ['T1', 't2'], user]]);
    });
});

// ── A customer's number ──────────────────────────────────────────────────────

describe('the number to call on an activity’s row', () => {
    const contactOf = (owner: string, extra: object = {}) => ({ mobile: '9000000001', doNotCall: false, assignedTo: owner, createdBy: owner, isDeleted: false, ...extra });
    const activity = (id: string, extra: object) => ({
        ...{ id, subject: `Call ${id}`, followupType: 'Call', status: 'Planned', startAt: new Date('2026-12-22T06:30:00Z'), allDay: false, relatedModule: null, relatedId: null, relatedTo: null, relatedCode: null },
        ...{ organizationName: null, contact: 'Kiran Rao', assignedTo: 'ravi', createdBy: 'ravi', origin: 'crm', externalOrganizer: false, organizerEmail: null, contactRecord: contactOf('neha') },
        ...extra,
    });

    it('is not sent to somebody who is only invited, and the lead it would come from isn’t read', async () => {
        found = {
            'activity.findMany': [
                activity('invited', {}),
                activity('invited to a lead', { contactRecord: null, relatedModule: 'leads', relatedId: 'l1' }),
                activity('mine', { assignedTo: 'neha' }),
                activity('made by me', { createdBy: 'Neha' }),
                activity('mine on a lead', { assignedTo: 'neha', contactRecord: null, relatedModule: 'leads', relatedId: 'l2' }),
            ],
            'lead.findMany': [{ id: 'l2', name: 'Asha', mobile: '9000000002' }],
        };
        const rows = await presentRows('activities', ['invited', 'invited to a lead', 'mine', 'made by me', 'mine on a lead'], { user, clock: clockAt(new Date('2026-12-22T06:30:00Z')), records: {} });
        assert.deepEqual(
            rows.map(({ id, contact }) => [id, contact?.phone ?? null]),
            [
                ['invited', null],
                ['invited to a lead', null],
                ['mine', '9000000001'],
                ['made by me', '9000000001'],
                ['mine on a lead', '9000000002'],
            ],
        );
        assert.deepEqual(
            asked.filter(({ of }) => of === 'lead.findMany').map(({ text }) => JSON.parse(text).where.id.in),
            [['l2']],
        );
    });

    it('is not that of a colleague’s contact, unless the deal it is about has a number of the same person', async () => {
        const mine = (id: string, extra: object) => activity(id, { assignedTo: 'neha', contactRecord: contactOf('ravi'), ...extra });
        const about = (relatedId: string) => ({ relatedModule: 'opportunities', relatedId });
        found = {
            'activity.findMany': [
                mine('typed', {}),
                mine('same', about('o1')),
                mine('another', about('o2')),
                mine('not to be called', { ...about('o1'), contactRecord: contactOf('ravi', { doNotCall: true }) }),
                mine('on their contact', { ...about('o3'), contactRecord: null }),
            ],
            'opportunity.findMany': [
                { id: 'o1', contact: ' kiran rao', contactNumber: '9000000003', contactRecord: contactOf('ravi') },
                { id: 'o2', contact: 'Uma Sen', contactNumber: '9000000004', contactRecord: null },
                { id: 'o3', contact: 'Uma Sen', contactNumber: null, contactRecord: contactOf('ravi') },
            ],
        };
        const rows = await presentRows('activities', ['typed', 'same', 'another', 'not to be called', 'on their contact'], { user, clock: clockAt(new Date('2026-12-22T06:30:00Z')), records: {} });
        assert.deepEqual(
            rows.map(({ id, contact }) => [id, contact?.phone ?? null]),
            [
                ['typed', null],
                ['same', '9000000003'],
                ['another', null],
                ['not to be called', null],
                ['on their contact', null],
            ],
        );
    });
});
