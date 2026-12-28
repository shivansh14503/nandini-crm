import assert from 'node:assert/strict';
import { after, before, describe, it, mock } from 'node:test';
import type { Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { customerHealth, exportCustomerHealth } from './customer360.healthList.js';

/** Whose customers the health list holds, and what a role sees of them. The database on paper has two customers, both without a talk for years. */

const NOW = new Date('2026-12-26T06:30:00Z');
const ADDED = new Date('2022-08-01T06:30:00Z');
const organization = (id: string, assignedTo: string) => ({ id, organizationName: `Customer ${id}`, assignedTo, createdBy: assignedTo, createdAt: ADDED, accountStatus: 'Active' });
const contractOf = (organizationId: string, assignedTo: string) => ({ id: `C${organizationId}`, organizationId, assignedTo, createdBy: assignedTo, contractTitle: 'Tally AMC', tallySerialNo: null, contractValue: 12000, startDate: new Date('2025-12-15T00:00:00Z'), endDate: new Date('2026-12-14T00:00:00Z'), allocatedVisits: null });
const ROWS: Readonly<Record<string, unknown[]>> = {
    organization: [organization('G1', 'amit'), organization('G2', 'neha')],
    contract: [contractOf('G1', 'amit'), contractOf('G2', 'neha')],
};

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function put(name: string, value: unknown) {
    real.set(name, client[name]);
    Object.defineProperty(client, name, { value, configurable: true, writable: true });
}

const role = (name: string, organizations: Record<string, unknown>, others: Record<string, unknown> = {}) => ({ name, adminPanel: false, permissions: { organizations, ...others } });
const as = (name: string): AuthUser => ({ id: 1, username: 'neha', role: name });
const ALL = { view: 'all' };

before(() => {
    setSnapshotForTests([
        role('All', { view: 'all', export: 'all' }, { contracts: ALL, opportunities: ALL, tickets: ALL }),
        role('Own', { view: 'own' }, { contracts: ALL, opportunities: ALL, tickets: ALL }),
        role('Support', ALL, { contracts: ALL, tickets: ALL }),
        role('Organizations', ALL),
        role('Hidden', { view: 'none', edit: 'all' }),
    ]);
    for (const name of Object.keys(Prisma.ModelName)) {
        const model = `${name[0].toLowerCase()}${name.slice(1)}`;
        put(model, new Proxy({}, { get: (_, method: string) => async () => (method === 'findMany' ? (ROWS[model] ?? []) : null) }));
    }
    put('$queryRaw', async (sql: Prisma.Sql) => (sql.sql.includes('[firstWon]') ? ['G1', 'G2'].map((id) => ({ id, firstWon: ADDED, lastWon: ADDED, firstContract: null })) : []));
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    mock.method(cacheService, 'getOrSet', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(cacheService, 'getOrSetGuarded', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
});
after(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    setSnapshotForTests(null);
});

describe('the Customer health list', () => {
    it('holds the customers of the viewer’s organization list', async () => {
        const ids = async (name: string) => (await customerHealth({}, as(name), NOW)).rows.map(({ id }) => id);
        assert.deepEqual(await ids('All'), ['G1', 'G2']);
        assert.deepEqual(await ids('Own'), ['G2']);
        await assert.rejects(customerHealth({}, as('Hidden'), NOW), { statusCode: 403 });
    });

    it('says the same of a customer to everybody, with only what their role opens beside it', async () => {
        const seen = async (name: string) => {
            const { rows, atRisk, ending, months } = await customerHealth({}, as(name), NOW);
            const [{ level, reasons, yearly, nextEnd, tickets }] = rows;
            return { level, why: reasons.map(({ text }) => text), yearly, end: nextEnd?.day, tickets, atRisk, ending: ending !== null, months: months !== null };
        };
        assert.deepEqual(await seen('All'), { level: 'risk', why: ['Tally AMC ended 12 days ago', 'No talk logged yet'], yearly: 12000, end: '2026-12-14', tickets: { open: 0, late: 0 }, atRisk: 24000, ending: true, months: true });
        assert.deepEqual(await seen('Support'), { level: 'risk', why: ['Tally AMC ended 12 days ago', 'No talk logged yet'], yearly: null, end: '2026-12-14', tickets: { open: 0, late: 0 }, atRisk: null, ending: true, months: true });
        assert.deepEqual(await seen('Organizations'), { level: 'risk', why: ['A contract ended 12 days ago', 'No talk logged yet'], yearly: null, end: undefined, tickets: null, atRisk: null, ending: false, months: false });
    });

    it('is narrowed to an owner, a level and a reason', async () => {
        const mine = await customerHealth({ owner: 'NEHA' }, as('All'), NOW);
        assert.deepEqual([mine.total, mine.found, mine.rows[0].id, mine.owners.length, mine.people.length], [1, 1, 'G2', 2, 2]);
        assert.equal((await customerHealth({ level: 'good' }, as('All'), NOW)).found, 0);
        assert.equal((await customerHealth({ why: 'ended' }, as('All'), NOW)).found, 2);
        assert.equal((await customerHealth({ why: 'quote' }, as('All'), NOW)).found, 0);
        const second = await customerHealth({ offset: '1', limit: '1' }, as('All'), NOW);
        assert.deepEqual([second.rows.map(({ id }) => id), second.found], [['G2'], 2]);
        await assert.rejects(customerHealth({ limit: '101' }, as('All'), NOW));
        await assert.rejects(customerHealth({ level: 'fine' }, as('All'), NOW));
    });

    it('is exported only with the right to export organizations', async () => {
        assert.equal((await customerHealth({}, as('All'), NOW)).can.export, true);
        assert.equal((await customerHealth({}, as('Support'), NOW)).can.export, false);
        await assert.rejects(exportCustomerHealth({} as Response, {}, as('Support'), NOW), { statusCode: 403 });
    });
});
