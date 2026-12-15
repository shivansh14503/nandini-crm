import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { contractService } from '../contracts/contract.service.js';
import { leadService } from '../leads/lead.service.js';
import { organizationService } from '../organizations/organization.service.js';
import { productService } from '../products/product.service.js';
import { quotationService } from '../quotations/quotation.service.js';
import { ticketService } from '../tickets/ticket.service.js';
import { GLOBAL_SEARCH_CATEGORIES, searchService, type GlobalSearchCategory } from './search.service.js';

/**
 * Global search's results page (POST /api/search/records) loads only records the user may open: a View Own user gets
 * nothing back for someone else's id (code review S1, Dec 14).
 */

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown) {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

/** Each scope query's SQL, and the ids the database "keeps" for it. */
let sqls: Prisma.Sql[] = [];
let visible: string[] = [];

const MODULES = GLOBAL_SEARCH_CATEGORIES;
const allAt = (level: 'own' | 'all') => Object.fromEntries(MODULES.map((m) => [m, { view: level, create: 'all', edit: 'none', delete: 'none' }]));

const viewOwn: AuthUser = { id: 7, username: 'palak', role: 'Own' };
const viewAll: AuthUser = { id: 8, username: 'ravi', role: 'Everything' };
const noTickets: AuthUser = { id: 9, username: 'meena', role: 'No tickets' };

/** The loaders that take a service method (the others are functions of their list query files). */
const SERVICE_LOADERS: Partial<Record<GlobalSearchCategory, [Record<string, unknown>, string]>> = {
    leads: [leadService, 'listByIds'],
    quotations: [quotationService, 'listByIds'],
    organizations: [organizationService, 'listByIds'],
    tickets: [ticketService, 'listByIds'],
    contracts: [contractService, 'listByIds'],
    products: [productService, 'listByIds'],
};

let loaded: string[][] = [];

beforeEach(() => {
    sqls = [];
    visible = [];
    loaded = [];
    setSnapshotForTests([
        { name: 'Own', adminPanel: false, permissions: allAt('own') },
        { name: 'Everything', adminPanel: false, permissions: allAt('all') },
        { name: 'No tickets', adminPanel: false, permissions: { ...allAt('all'), tickets: { view: 'none', create: 'none', edit: 'none', delete: 'none' } } },
    ]);
    stub('$queryRaw', async (sql: Prisma.Sql) => {
        sqls.push(sql);
        return visible.map((id) => ({ id }));
    });
    // Loading by id must only ever see the ids the scope kept: any other read of a record table fails the test.
    for (const model of ['lead', 'opportunity', 'quotation', 'organization', 'contact', 'ticket', 'contract', 'product']) {
        stub(model, {
            findMany: async () => {
                throw new Error(`unexpected ${model}.findMany`);
            },
        });
    }
    for (const [service, method] of Object.values(SERVICE_LOADERS)) {
        mock.method(service as Record<string, (...args: unknown[]) => unknown>, method, async (ids: string[]) => {
            loaded.push(ids);
            return ids.map((id) => ({ id }));
        });
    }
});

afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

describe('search records: row-level access (S1)', () => {
    for (const module of MODULES) {
        it(`${module}: a View Own user gets nothing back for someone else's ids`, async () => {
            visible = [];
            const rows = await searchService.records({ module, ids: ['theirs-1', 'theirs-2'] }, viewOwn);
            assert.deepEqual(rows, []);
            assert.deepEqual(loaded, [], 'nothing is loaded');
            assert.equal(sqls.length, 1, 'one scope query');
        });
    }

    for (const module of Object.keys(SERVICE_LOADERS) as GlobalSearchCategory[]) {
        it(`${module}: loads only the ids the user may open, in the order asked`, async () => {
            visible = ['mine-2', 'mine-1'];
            const rows = await searchService.records({ module, ids: ['mine-1', 'theirs', 'mine-2'] }, viewOwn);
            assert.deepEqual(loaded, [['mine-1', 'mine-2']]);
            assert.deepEqual(rows.map((r) => r.id), ['mine-1', 'mine-2']);
        });
    }

    for (const module of MODULES.filter((m) => m !== 'products')) {
        it(`${module}: the scope query keeps a View Own user to their own records`, async () => {
            await searchService.records({ module, ids: ['x'] }, viewOwn);
            const sql = sqls[0].sql;
            assert.match(sql, /\[assignedTo\] (=|IN) /);
            assert.match(sql, /\[createdBy\] (=|IN) /);
            assert.match(sql, /\[isDeleted\] = 0/);
        });
    }

    it('products have no owner, so every live product stays visible', async () => {
        await searchService.records({ module: 'products', ids: ['x'] }, viewOwn);
        assert.doesNotMatch(sqls[0].sql, /\[assignedTo\]/);
    });

    it('a role with View All is not limited by owner', async () => {
        visible = ['a', 'b'];
        const rows = await searchService.records({ module: 'leads', ids: ['a', 'b'] }, viewAll);
        assert.doesNotMatch(sqls[0].sql, /\[assignedTo\]/);
        assert.deepEqual(rows.map((r) => r.id), ['a', 'b']);
    });

    it('tickets also open through the user\'s helpdesk team', async () => {
        setSnapshotForTests(
            [{ name: 'Own', adminPanel: false, permissions: allAt('own') }],
            [],
            [],
            [],
            [['palak', { member: [3], lead: [] }]],
        );
        await searchService.records({ module: 'tickets', ids: ['x'] }, viewOwn);
        assert.match(sqls[0].sql, /\[teamId\] IN \(\?\)/);
    });

    it('still answers 403 for a module the role cannot view at all', async () => {
        await assert.rejects(
            searchService.records({ module: 'tickets', ids: ['x'] }, noTickets),
            (err: unknown) => err instanceof HttpError && err.statusCode === 403,
        );
        assert.equal(sqls.length, 0);
    });
});
