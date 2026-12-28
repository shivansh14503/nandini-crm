import assert from 'node:assert/strict';
import { after, afterEach, before, beforeEach, describe, it, mock } from 'node:test';
import type { Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { looksAfterPeople } from '../roles/hierarchy.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { employees, exportEmployees } from './employee360.list.js';
import { openEmployee, seesEmployees } from './employee360.people.js';
import { remindEmployee } from './employee360.remind.js';
import { employee360 } from './employee360.service.js';

/** Who opens whose page, and what a page tells of records its viewer may not open. The database on paper has two late tickets of Amit's. */

const NOW = new Date('2026-12-28T06:30:00Z');
const ALL = { view: 'all', list: 'all' };
const ROLES = [
    { name: 'Super Admin', adminPanel: true, permissions: {} },
    { name: 'Office', adminPanel: true, adminAreas: ['users'], permissions: { tickets: ALL } },
    { name: 'Dropdowns', adminPanel: true, adminAreas: ['dropdowns'], permissions: { tickets: ALL } },
    { name: 'Sales', adminPanel: false, permissions: { tickets: { view: 'own', list: 'own' } } },
];
const PEOPLE = [
    { id: 1, username: 'root', role: 'Super Admin' },
    { id: 2, username: 'office', role: 'Office' },
    { id: 3, username: 'govind', role: 'Sales' },
    { id: 4, username: 'Amit', role: 'Sales' },
    { id: 5, username: 'neha', role: 'Sales' },
    { id: 6, username: 'fields', role: 'Dropdowns' },
];
const as = (username: string): AuthUser => PEOPLE.find((one) => one.username === username)!;

const userRow = (person: (typeof PEOPLE)[number]) => ({ ...person, fullName: person.username, department: 'Sales', jobTitle: null, phone: null, email: null, createdAt: NOW, onLeave: false, reportsTo: null, photo: null, preference: null });
const ticket = (id: string) => ({ id, ticketStatus: 'Open', dueDate: new Date('2026-12-20T10:00:00Z'), organizationId: 'G1', organizationName: 'Suvarna Polymers', assignedTo: 'amit', ticketSubject: `Subject of ${id}`, problemReported: '', contact: 'Sunita Rao' });
const ROWS: Readonly<Record<string, unknown[]>> = { user: PEOPLE.map(userRow), ticket: [ticket('T1'), ticket('T2')] };
const rowsOf = (model: string, ids: unknown[] | undefined) => (ROWS[model] ?? []).filter((row) => !ids || ids.includes((row as { id: unknown }).id));
/** The tickets the viewer may open. */
let visible: string[] = [];

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function put(name: string, value: unknown) {
    real.set(name, client[name]);
    Object.defineProperty(client, name, { value, configurable: true, writable: true });
}

before(() => {
    for (const name of Object.keys(Prisma.ModelName)) {
        const model = `${name[0].toLowerCase()}${name.slice(1)}`;
        put(model, new Proxy({}, { get: (_, method: string) => async (args?: { where?: { id?: { in?: unknown[] } } }) => (method === 'findMany' ? rowsOf(model, args?.where?.id?.in) : method === 'groupBy' ? [] : null) }));
    }
    put('$queryRaw', async (sql: Prisma.Sql) => (/^SELECT \S+ AS \[id\] FROM \[dbo\]\.\[Ticket\]/.test(sql.sql) ? visible.map((id) => ({ id })) : []));
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    mock.method(cacheService, 'getOrSet', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(cacheService, 'getOrSetGuarded', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
});
after(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
});
beforeEach(() => setSnapshotForTests(ROLES, [], [], [['govind', ['Amit', 'neha']]], [], PEOPLE));
afterEach(() => setSnapshotForTests(null));

const refused = { statusCode: 403 };

describe('whose page somebody opens', () => {
    const opens = (username: string) => PEOPLE.map((one) => one.username).filter(seesEmployees(as(username)));

    it('is that of the people who report to them, of everybody for who manages users, and never of somebody above', () => {
        assert.deepEqual(opens('govind'), ['Amit', 'neha']);
        assert.deepEqual(opens('Amit'), []);
        assert.deepEqual(opens('fields'), []);
        assert.deepEqual(opens('office'), ['govind', 'Amit', 'neha', 'fields']);
        assert.deepEqual(opens('root'), ['office', 'govind', 'Amit', 'neha', 'fields']);
        setSnapshotForTests(ROLES, [], [], [['govind', ['Amit', 'neha', 'office']]], [], PEOPLE);
        assert.deepEqual(opens('office'), ['Amit', 'neha', 'fields']);
    });

    it('is nobody’s but a Super Admin’s to choose while it isn’t known who is above whom', () => {
        setSnapshotForTests(null);
        assert.deepEqual(opens('office'), []);
        assert.equal(opens('root').length, 5);
    });

    it('is always their own', () => {
        const everybody = PEOPLE.map((one) => ({ ...one, name: one.username })) as never;
        assert.equal(openEmployee(everybody, 'AMIT', as('Amit')).id, 4);
        assert.throws(() => openEmployee(everybody, 'neha', as('Amit')), refused);
        assert.throws(() => openEmployee(everybody, 'gone', as('root')), { statusCode: 404 });
        assert.throws(() => openEmployee(everybody, 'gone', as('Amit')), refused);
    });

    it('is told to the menu by whether they look after people', () => {
        assert.deepEqual(PEOPLE.filter(looksAfterPeople).map(({ username }) => username), ['root', 'office', 'govind']);
    });
});

describe('the page of an employee', () => {
    it('counts all of their work, and names only what the viewer may open', async () => {
        visible = ['T1'];
        const { self, work, reasons } = await employee360('amit', as('govind'), NOW);
        assert.equal(self, false);
        assert.deepEqual([work.counts.all, work.counts.late], [2, 2]);
        assert.deepEqual(work.rows.map(({ id, open, title, organization, contact, action }) => ({ id, open, title, organization: organization?.name ?? null, contact, action })), [
            { id: 'T1', open: true, title: 'Subject of T1', organization: 'Suvarna Polymers', contact: 'Sunita Rao', action: 'remind' },
            { id: 'T2', open: false, title: null, organization: null, contact: null, action: 'remind' },
        ]);
        assert.deepEqual(reasons, [{ kind: 'late', count: 2 }]);
    });

    it('has nothing of Pulse and no reminders when it is their own', async () => {
        visible = ['T1', 'T2'];
        const { self, activity, work, can } = await employee360('Amit', as('Amit'), NOW);
        assert.ok(self && activity === null && !can.setGoals);
        assert.deepEqual(work.rows.map(({ action }) => action), ['open', 'open']);
    });

    it('is refused to a colleague', async () => {
        await assert.rejects(employee360('Amit', as('neha'), NOW), refused);
    });
});

describe('the list of employees', () => {
    it('holds whose pages the viewer opens, and is refused to who opens none', async () => {
        const names = async (username: string, query: unknown = {}) => (await employees(query, as(username), NOW)).rows.map(({ person }) => person.username);
        assert.deepEqual(await names('govind'), ['Amit', 'neha']);
        assert.deepEqual(await names('office'), ['Amit', 'fields', 'govind', 'neha']);
        assert.deepEqual(await names('office', { team: 'govind' }), ['Amit', 'govind', 'neha']);
        await assert.rejects(names('Amit'), refused);
    });

    it('is exported only with the right to export', async () => {
        assert.equal((await employees({}, as('govind'), NOW)).can.export, false);
        await assert.rejects(exportEmployees({} as Response, {}, as('govind'), NOW), refused);
    });
});

describe('Remind', () => {
    it('is about a late thing of theirs, never to oneself or to who doesn’t report to them', async () => {
        const about = (id: string) => ({ module: 'tickets', id });
        await assert.rejects(remindEmployee('Amit', about('T1'), as('Amit'), NOW), { statusCode: 400 });
        await assert.rejects(remindEmployee('Amit', about('T1'), as('neha'), NOW), refused);
        await assert.rejects(remindEmployee('neha', about('T1'), as('govind'), NOW), { statusCode: 400 });
        await assert.rejects(remindEmployee('Amit', about('T9'), as('govind'), NOW), { statusCode: 400 });
        await assert.rejects(remindEmployee('Amit', { module: 'users', id: '1' }, as('govind'), NOW));
    });
});
