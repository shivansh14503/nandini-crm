import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { customer360, customerTimeline } from './customer360.service.js';

/**
 * Whose records a 360 reads: each part goes by the viewer's own rights, and what a role doesn't open isn't even asked for. The
 * database only writes the questions down; all it finds is the organization.
 */

interface Question {
    /** `sql`, or a model's method (`ticket.findMany`). */
    of: string;
    text: string;
    values: unknown[];
}
let asked: Question[] = [];

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function put(name: string, value: unknown) {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value, configurable: true, writable: true });
}
const ORGANIZATION = { id: 'G1', organizationName: 'Suvarna Polymers', assignedTo: 'amit', createdBy: 'amit', createdAt: new Date('2022-08-01T06:30:00Z'), accountStatus: 'Active' };
const NOTHING: Readonly<Record<string, unknown>> = { findMany: [], groupBy: [], count: 0, aggregate: { _sum: {}, _min: {}, _max: {}, _count: { _all: 0 } } };
const modelOnPaper = (model: string) =>
    new Proxy(
        {},
        {
            get: (_, method: string) => async (args: unknown) => {
                asked.push({ of: `${model}.${method}`, text: JSON.stringify(args), values: [] });
                return model === 'organization' ? (method === 'findMany' ? [ORGANIZATION] : ORGANIZATION) : (NOTHING[method] ?? null);
            },
        },
    );

const MODULES = ['opportunities', 'quotations', 'contracts', 'tickets', 'activities', 'development-projects', 'contacts', 'leads'];
const role = (name: string, modules: readonly string[], view: string, organizations = 'all') => ({ name, adminPanel: false, permissions: { organizations: { view: organizations }, ...Object.fromEntries(modules.map((module) => [module, { view }])) } });
const as = (name: string): AuthUser => ({ id: 1, username: 'neha', role: name });
const NOW = new Date('2026-12-26T06:30:00Z');

beforeEach(() => {
    asked = [];
    setSnapshotForTests([role('All', MODULES, 'all'), role('Own', MODULES, 'own'), role('Support', ['tickets', 'contracts', 'activities', 'contacts'], 'all'), role('Organizations', [], 'none'), role('Not theirs', MODULES, 'all', 'own')]);
    for (const name of Object.keys(Prisma.ModelName)) put(`${name[0].toLowerCase()}${name.slice(1)}`, modelOnPaper(`${name[0].toLowerCase()}${name.slice(1)}`));
    put('$queryRaw', async (sql: Prisma.Sql) => {
        asked.push({ of: 'sql', text: sql.sql.replace(/\s+/g, ' '), values: [...sql.values] });
        return [];
    });
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    mock.method(cacheService, 'getOrSet', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(cacheService, 'getOrSetGuarded', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

describe('who opens a 360', () => {
    it('is whoever opens the organization', async () => {
        for (const name of ['All', 'Own', 'Support', 'Organizations']) await customer360('G1', as(name), NOW);
        await assert.rejects(customer360('G1', as('Not theirs'), NOW), { statusCode: 403 });
        await assert.rejects(customerTimeline('G1', {}, as('Not theirs'), NOW), { statusCode: 403 });
    });
});

describe('what a role opens', () => {
    it('is all there is on the page', async () => {
        const { numbers, contracts, serials, people, pending, partial } = await customer360('G1', as('Organizations'), NOW);
        assert.deepEqual([numbers.business, numbers.contracts, numbers.deals, numbers.tickets, contracts, serials, people, partial], [null, null, null, null, null, null, null, false]);
        assert.deepEqual(pending, { ours: [], theirs: [] });
        const every = await customer360('G1', as('All'), NOW);
        for (const part of [every.numbers.business, every.numbers.contracts, every.numbers.deals, every.numbers.tickets, every.contracts, every.serials, every.people]) assert.notEqual(part, null);
    });

    it('has no money for a role that opens no deals', async () => {
        const { numbers } = await customer360('G1', as('Support'), NOW);
        assert.deepEqual([numbers.business, numbers.deals, numbers.contracts], [null, null, { running: 0, yearly: null, visits: null }]);
    });

    it('doesn’t look for what to sell, or for deals won, for a role that opens no deals', async () => {
        const about = (words: string) => asked.some(({ of, text }) => of === 'sql' && text.includes(words));
        assert.equal((await customer360('G1', as('Support'), NOW)).notBought, null);
        assert.equal(about('productCategory'), false);
        assert.equal(asked.some(({ of, text }) => of === 'opportunity.findMany' && text.includes('closedWonAt')), false);
        await customer360('G1', as('All'), NOW);
        assert.equal(about('productCategory'), true);
    });

    it('says when it is only a part of the records', async () => {
        assert.equal((await customer360('G1', as('Own'), NOW)).partial, true);
        assert.equal((await customer360('G1', as('All'), NOW)).partial, false);
    });
});

describe('the timeline', () => {
    const TABLES: Readonly<Record<string, string>> = { Opportunity: 'opportunities', Quotation: 'quotations', Contract: 'contracts', Ticket: 'tickets', Activity: 'activities', DevelopmentProject: 'development-projects', Contact: 'contacts', Lead: 'leads' };
    const eventsAsked = async (name: string) => {
        asked = [];
        await customerTimeline('G1', {}, as(name), NOW);
        return asked.find(({ of, text }) => of === 'sql' && text.includes('AS [e] ([event]'))!;
    };
    const tablesIn = (text: string) => Object.keys(TABLES).filter((table) => new RegExp(`\\[dbo\\]\\.\\[${table}\\]`).test(text));

    it('reads the records of the modules the role opens, and of no others', async () => {
        assert.deepEqual(tablesIn((await eventsAsked('All')).text), Object.keys(TABLES));
        assert.deepEqual(tablesIn((await eventsAsked('Support')).text), ['Contract', 'Ticket', 'Activity', 'Contact']);
        assert.deepEqual(tablesIn((await eventsAsked('Organizations')).text), []);
    });

    it('keeps each of them to the viewer’s own where the role does', async () => {
        const arms = (text: string) => text.split(' UNION ALL ').filter((arm) => tablesIn(arm).length > 0);
        const own = await eventsAsked('Own');
        assert.ok(arms(own.text).length > 10);
        for (const arm of arms(own.text)) assert.match(arm, /\[assignedTo\]/, arm);
        assert.ok(own.values.includes('neha'));
        const all = await eventsAsked('All');
        for (const arm of arms(all.text)) assert.doesNotMatch(arm, /\[assignedTo\]/, arm);
    });

    it('answers at most 100 at a time, of a kind it knows', async () => {
        await assert.rejects(customerTimeline('G1', { limit: '101' }, as('All'), NOW));
        await assert.rejects(customerTimeline('G1', { kind: 'gossip' }, as('All'), NOW));
        assert.deepEqual((await customerTimeline('G1', { kind: 'ticket', limit: '100' }, as('All'), NOW)).counts, { all: 0, talk: 0, email: 0, ticket: 0, deal: 0, project: 0 });
    });
});
