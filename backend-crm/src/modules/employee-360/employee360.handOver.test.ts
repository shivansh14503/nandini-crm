import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { Prisma, type HandOver } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { recordServiceFor } from '../audit/auditActions.service.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { whileAwayCard } from './employee360.away.js';
import { giveBackWhatIsOver } from './employee360.giveBack.js';
import { handOverWork, undoHandOver } from './employee360.handOver.js';

/** Work of Amit, who is away from 29 to 30 December, goes to others and back. The database is on paper; Amit has two tickets. */

const NOW = new Date('2026-12-28T06:30:00Z');
const AWAY = { from: '2026-12-29', to: '2026-12-30' };
const ALL = { view: 'all', list: 'all', edit: 'all' };
const ROLES = [
    { name: 'Super Admin', adminPanel: true, permissions: {} },
    { name: 'Support', adminPanel: false, permissions: { tickets: ALL } },
    { name: 'Reader', adminPanel: false, permissions: { tickets: { view: 'all', list: 'all' } } },
];
const PEOPLE = [
    { id: 1, username: 'root', role: 'Super Admin' },
    { id: 2, username: 'govind', role: 'Support' },
    { id: 3, username: 'amit', role: 'Support' },
    { id: 4, username: 'neha', role: 'Support' },
    { id: 5, username: 'ravi', role: 'Support' },
    { id: 6, username: 'tanvi', role: 'Support' },
    { id: 7, username: 'asha', role: 'Reader' },
];
const as = (username: string): AuthUser => PEOPLE.find((one) => one.username === username)!;

type Row = Record<string, unknown>;
type Where = Record<string, unknown>;
let daysOut: Record<string, { from: string; to: string } | undefined>;
let tickets: Row[];
let handOvers: HandOver[];
let told: { username: string; title: string }[];

/** The few conditions the hand-over asks its rows with. */
const fits = (row: Row, where: Where = {}): boolean =>
    Object.entries(where).every(([key, want]) => {
        if (key === 'OR') return (want as Where[]).some((one) => fits(row, one));
        if (want !== null && typeof want === 'object' && 'in' in want) return (want.in as unknown[]).includes(row[key]);
        return want === undefined || row[key] === want;
    });
const day = (text: string) => new Date(`${text}T00:00:00Z`);
const users = () =>
    PEOPLE.map((person) => {
        const out = daysOut[person.username];
        return { ...person, fullName: person.username, department: 'Support', jobTitle: null, phone: null, email: null, createdAt: NOW, isActive: true, onLeave: false, reportsTo: null, photo: null, preference: out ? { outOfOfficeFrom: day(out.from), outOfOfficeTo: day(out.to) } : null };
    });
const MODELS: Record<string, Record<string, (args: { where?: Where; data?: unknown }) => unknown>> = {
    user: { findMany: ({ where }) => users().filter((row) => fits(row, where?.username ? { username: where.username } : {})) },
    ticket: { findMany: ({ where }) => tickets.filter((row) => fits(row, where?.id ? { id: where.id } : {})) },
    handOver: {
        findFirst: ({ where }) => handOvers.find((row) => fits(row as never, where)) ?? null,
        findMany: ({ where }) => handOvers.filter((row) => fits(row as never, where)),
        create: ({ data }) => {
            const row = { id: handOvers.length + 1, endedAt: null, ending: null, endedBy: null, ...(data as object) } as HandOver;
            handOvers.push(row);
            return { ...row };
        },
        update: ({ where, data }) => Object.assign(handOvers.find((row) => row.id === where?.id)!, data as object),
        updateMany: ({ where, data }) => ({ count: handOvers.filter((row) => fits(row as never, where)).map((row) => Object.assign(row, data as object)).length }),
        delete: ({ where }) => handOvers.splice(handOvers.findIndex((row) => row.id === where?.id), 1)[0],
    },
    notification: { createMany: ({ data }) => told.push(...(data as { username: string; title: string }[]).map(({ username, title }) => ({ username, title }))) },
};

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function put(name: string, value: unknown) {
    real.set(name, client[name]);
    Object.defineProperty(client, name, { value, configurable: true, writable: true });
}
/** What the tickets' own service says to a change; null = it makes it. */
let refuses: string | null;

before(() => {
    for (const name of Object.keys(Prisma.ModelName)) {
        const model = `${name[0].toLowerCase()}${name.slice(1)}`;
        put(model, new Proxy({}, { get: (_, method: string) => async (args: object = {}) => MODELS[model]?.[method]?.(args) ?? (method === 'findMany' || method === 'groupBy' ? [] : null) }));
    }
    put('$transaction', async (work: unknown) => (typeof work === 'function' ? work(prisma) : Promise.all(work as Promise<unknown>[])));
    put('$queryRaw', async (sql: Prisma.Sql) => (/^SELECT \S+ AS \[id\] FROM \[dbo\]\.\[Ticket\]/.test(sql.sql) ? tickets.map(({ id }) => ({ id })) : []));
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    mock.method(cacheService, 'getOrSet', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(cacheService, 'getOrSetGuarded', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(recordServiceFor('Ticket')!, 'update', async (id: string, patch: { assignedTo: string }) => {
        if (refuses) throw HttpError.badRequest(refuses);
        tickets.find((ticket) => ticket.id === id)!.assignedTo = patch.assignedTo;
    });
});
after(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
});
beforeEach(() => {
    setSnapshotForTests(ROLES, [], [], [['govind', PEOPLE.slice(2).map(({ username }) => username)]], [], PEOPLE);
    daysOut = { amit: AWAY, tanvi: { from: '2026-12-30', to: '2027-01-02' } };
    const ticket = (id: string, dueDate: string) => ({ id, ticketStatus: 'Open', isDeleted: false, teamId: null, natureOfCall: 'Printing', dueDate: new Date(dueDate), organizationId: 'G1', organizationName: 'Suvarna Polymers', assignedTo: 'amit', createdBy: 'root', ticketSubject: `Subject of ${id}`, problemReported: '', contact: 'Sunita Rao' });
    tickets = [ticket('T1', '2026-12-29T10:00:00Z'), ticket('T2', '2026-12-30T10:00:00Z')];
    handOvers = [];
    told = [];
    refuses = null;
});
afterEach(() => setSnapshotForTests(null));

const ownerOf = (id: string) => tickets.find((ticket) => ticket.id === id)!.assignedTo;
const give = (from: string, id: string, to: string, by = 'govind', days = AWAY) => handOverWork(from, { ...days, items: [{ module: 'tickets', id, to }] }, as(by), NOW).then(({ results }) => results[0]);
const open = () => handOvers.filter(({ endedAt }) => endedAt === null).map(({ owner, deputy }) => `${owner}:${deputy}`);

describe('the card of the days away', () => {
    it('has what is due then, and who could do it', async () => {
        const { days, ownDays, back, due, deputies } = await whileAwayCard('amit', {}, as('govind'), NOW);
        assert.deepEqual([days, ownDays, back], [AWAY, true, '2026-12-31']);
        assert.deepEqual(due.map(({ id, stays }) => [id, stays]), [['T1', null], ['T2', null]]);
        // Who may only read tickets can't take one over.
        assert.deepEqual(deputies.filter(({ modules }) => modules.includes('tickets')).map(({ username }) => username), ['govind', 'neha', 'ravi', 'root', 'tanvi']);
    });

    it('takes other days for who has none, but not the past', async () => {
        const { days, ownDays, due } = await whileAwayCard('neha', { from: '2026-12-29', to: '2026-12-29' }, as('govind'), NOW);
        assert.deepEqual([days, ownDays, due], [{ from: '2026-12-29', to: '2026-12-29' }, false, []]);
        await assert.rejects(whileAwayCard('neha', { from: '2026-12-01', to: '2026-12-02' }, as('govind'), NOW), { statusCode: 400 });
        await assert.rejects(whileAwayCard('neha', { from: '2026-12-29' }, as('govind'), NOW));
    });

    it('is refused to a colleague, as is handing over', async () => {
        await assert.rejects(whileAwayCard('amit', {}, as('neha'), NOW), { statusCode: 403 });
        await assert.rejects(give('amit', 'T1', 'neha', 'neha'), { statusCode: 403 });
        await assert.rejects(undoHandOver('amit', { ids: [1] }, as('neha'), NOW), { statusCode: 403 });
        assert.equal(ownerOf('T1'), 'amit');
    });
});

describe('handing over', () => {
    it('makes the other one the owner, and tells both', async () => {
        assert.deepEqual(await give('amit', 'T1', 'neha'), { module: 'tickets', id: 'T1', handed: true, note: null });
        assert.equal(ownerOf('T1'), 'neha');
        assert.deepEqual(open(), ['amit:neha']);
        assert.deepEqual(told.map(({ username, title }) => [username, title.replace(/ until .*/, '')]), [['neha', 'You have 1 thing of amit'], ['amit', '1 thing of yours is with others']]);

        const { due, handed } = await whileAwayCard('amit', {}, as('amit'), NOW);
        assert.deepEqual(due.map(({ id }) => id), ['T2']);
        assert.deepEqual(handed.map(({ id, title, deputy, done, back }) => [id, title, deputy.username, done, back]), [['T1', 'Subject of T1', 'neha', false, '2026-12-31']]);
    });

    it('leaves nothing behind when the record’s own rules refuse it', async () => {
        refuses = 'This ticket is locked.';
        assert.deepEqual(await give('amit', 'T1', 'neha'), { module: 'tickets', id: 'T1', handed: false, note: 'This ticket is locked.' });
        assert.deepEqual([handOvers, told, ownerOf('T1')], [[], [], 'amit']);
    });

    it('is only to who is there then and may edit it, and only of what is still theirs', async () => {
        assert.match((await give('amit', 'T2', 'tanvi')).note!, /away then too/);
        assert.match((await give('amit', 'T1', 'asha')).note!, /can’t (edit|assign)/);
        tickets[0].assignedTo = 'ravi';
        assert.equal((await give('amit', 'T1', 'neha')).note, 'This is done or moved by now.');
        assert.deepEqual(handOvers, []);
        assert.equal((await give('amit', 'T2', 'ravi')).handed, true);
    });

    it('of what was somebody else’s before keeps it theirs, until their day', async () => {
        await give('amit', 'T1', 'neha');
        assert.equal((await give('neha', 'T1', 'ravi', 'govind', { from: '2026-12-28', to: '2027-01-08' })).handed, true);
        assert.deepEqual([open(), ownerOf('T1')], [['amit:ravi'], 'ravi']);
        assert.equal(handOvers[0].ending, 'passed');
        assert.deepEqual(handOvers[1].toDay, day('2026-12-30'));
        // Given to who it is of, who is at work after all, it is simply back.
        daysOut.amit = undefined;
        await give('ravi', 'T1', 'amit', 'govind', { from: '2026-12-28', to: '2026-12-29' });
        assert.deepEqual([open(), ownerOf('T1')], [[], 'amit']);
    });
});

describe('going back', () => {
    it('is a press away', async () => {
        await give('amit', 'T1', 'neha');
        assert.deepEqual(await undoHandOver('amit', { ids: [1] }, as('amit'), NOW), { returned: 1, notes: [] });
        assert.deepEqual([ownerOf('T1'), open(), handOvers[0].ending], ['amit', [], 'undone']);
        assert.deepEqual(await undoHandOver('amit', { ids: [1] }, as('amit'), NOW), { returned: 0, notes: [] });
    });

    it('happens by itself on the first working day after, once', async () => {
        await give('amit', 'T1', 'neha');
        await give('amit', 'T2', 'ravi');
        await giveBackWhatIsOver(undefined, new Date('2026-12-30T06:30:00Z'));
        assert.deepEqual(open(), ['amit:neha', 'amit:ravi']);
        told = [];
        await giveBackWhatIsOver(undefined, new Date('2026-12-31T00:30:00Z'));
        assert.deepEqual([open(), ownerOf('T1'), ownerOf('T2')], [[], 'amit', 'amit']);
        assert.deepEqual(told, [{ username: 'amit', title: '2 things are back with you' }]);
    });

    it('leaves with others what they closed, or what was given to somebody else meanwhile', async () => {
        await give('amit', 'T1', 'neha');
        await give('amit', 'T2', 'neha');
        tickets[0].ticketStatus = 'Closed';
        tickets[1].assignedTo = 'ravi';
        await giveBackWhatIsOver(undefined, new Date('2026-12-31T06:30:00Z'));
        assert.deepEqual([ownerOf('T1'), ownerOf('T2'), handOvers.map(({ ending }) => ending)], ['neha', 'ravi', ['kept', 'kept']]);
    });

    it('is tried again when the record’s own rules refuse it now', async () => {
        await give('amit', 'T1', 'neha');
        refuses = 'It waits for an approval.';
        await giveBackWhatIsOver(undefined, new Date('2026-12-31T06:30:00Z'));
        assert.deepEqual([ownerOf('T1'), open()], ['neha', ['amit:neha']]);
        refuses = null;
        await giveBackWhatIsOver(undefined, new Date('2026-12-31T06:40:00Z'));
        assert.deepEqual([ownerOf('T1'), open()], ['amit', []]);
    });

    it('follows their days: when those are cancelled it is back at once, and the deputy hears of it', async () => {
        await give('amit', 'T1', 'neha');
        daysOut.amit = { from: '2026-12-29', to: '2027-01-02' };
        await giveBackWhatIsOver('amit', NOW);
        assert.deepEqual(handOvers[0].toDay, day('2027-01-02'));
        told = [];
        daysOut.amit = undefined;
        await giveBackWhatIsOver('amit', NOW);
        assert.equal(ownerOf('T1'), 'amit');
        assert.deepEqual(told, [{ username: 'amit', title: '1 thing is back with you' }, { username: 'neha', title: '1 thing went back to amit' }]);
    });
});
