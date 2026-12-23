import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { recordLinkFor } from '../form-configs/recordLinkFields.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { ReportScope } from '../shared/listQuery/listEngine.js';
import { LINKED_IDS } from '../shared/listQuery/relatedSql.js';
import { REPORT_QUERIES } from './report.queries.js';
import { reportService } from './report.service.js';
import { BUILT_IN_FORM_CONFIGS } from './report.testing.js';

/** The fields a dashlet adds to rows it found itself: what a table report writes about those records. */

/** The built-in forms, their linking fields as the server sends them. */
const configs = {
    ...BUILT_IN_FORM_CONFIGS,
    fieldsByModule: Object.fromEntries(Object.entries(BUILT_IN_FORM_CONFIGS.fieldsByModule).map(([module, fields]) => [module, fields.map((field) => ({ ...field, recordLink: recordLinkFor(field) }))])),
} as FormConfigsPayload;

const user: AuthUser = { id: 1, username: 'neha', role: 'Sales' };
const COLUMNS = ['endDate', 'gone', 'rel.organizationName.billingCity', 'rel.activities:relatedTo.subject', 'contractValue', 'rel.nowhere.name'];

const client = prisma as unknown as Record<string, unknown>;
const real = { user: client.user, country: client.country };
let pages: (ReportScope & { limit: number })[] = [];
let linked: string[][] = [];

beforeEach(() => {
    [pages, linked] = [[], []];
    setSnapshotForTests([
        { name: 'Sales', adminPanel: false, permissions: { contracts: { view: 'own' }, organizations: { view: 'own' }, activities: { view: 'own' } } },
        { name: 'Contracts only', adminPanel: false, permissions: { contracts: { view: 'own' } } },
    ]);
    mock.method(formConfigService, 'getAllConfigs', async () => configs);
    for (const name of ['user', 'country']) Object.defineProperty(client, name, { value: { findMany: async () => [] }, configurable: true, writable: true });
    for (const module of ['organizations', 'activities'] as const) mock.method(REPORT_QUERIES[module], 'relatedSource', async () => ({ fields: new Map(), labels: new Map() }));
    mock.method(REPORT_QUERIES.contracts, 'fullPage', async (scope: ReportScope & { limit: number }) => {
        pages.push(scope);
        // The third one isn't the viewer's to list.
        return {
            data: [
                { id: 'C1', endDate: '2026-12-31', contractValue: 5000, [LINKED_IDS]: { organizationName: 'O1' } },
                { id: 'c2', endDate: null, contractValue: null, [LINKED_IDS]: { organizationName: 'o2' } },
            ],
            total: 2,
            page: 1,
            limit: 3,
        };
    });
    // Nor is the second contract's organization.
    mock.method(REPORT_QUERIES.organizations, 'fullRows', async ({ ids }: { ids: string[] }) => (linked.push(ids), [{ id: 'o1', billingCity: 'Pune' }]));
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of Object.entries(real)) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    setSnapshotForTests(null);
});

describe('the cells of records somebody else found', () => {
    it('are the asked columns in order, as a report writes them, with the linked records’ fields', async () => {
        const cells = await reportService.cells('contracts', COLUMNS, ['c1', 'c2', 'c3'], user);
        assert.deepEqual([...cells.keys()], ['c1', 'c2']);
        assert.deepEqual(
            cells.get('c1')!.map(({ key, type, text }) => [key, type, text]),
            [
                ['endDate', 'date', '31-Dec-2026'],
                ['rel.organizationName.billingCity', 'text', 'Pune'],
                ['contractValue', 'amount', '5000.00'],
            ],
        );
        assert.deepEqual(cells.get('c1')![1].label, 'Organization › Billing City');
        // What is empty, and what the viewer may not see, is empty; its column stays.
        assert.deepEqual(cells.get('c2')!.map(({ text }) => text), ['', '', '']);
    });

    it('are read of those records only, one row for each: no column of a module many of whose records link to one', async () => {
        await reportService.cells('contracts', COLUMNS, ['c1', 'c2', 'c3'], user);
        assert.deepEqual(
            pages.map(({ ids, shown, limit }) => [ids, shown, limit]),
            [[['c1', 'c2', 'c3'], ['organizationName'], 3]],
        );
        assert.deepEqual(linked, [['O1', 'o2']]);
    });

    it('leave out the columns of a module the viewer’s role doesn’t show', async () => {
        const cells = await reportService.cells('contracts', COLUMNS, ['c1'], { ...user, role: 'Contracts only' });
        assert.deepEqual(cells.get('c1')!.map(({ key }) => key), ['endDate', 'contractValue']);
        assert.deepEqual(linked, []);
    });

    it('are none, and nothing is read, without a column, a record or a column that is still there', async () => {
        for (const [columns, ids] of [[[], ['c1']], [['endDate'], []], [['gone', 'rel.nowhere.name'], ['c1']]]) assert.equal((await reportService.cells('contracts', columns, ids, user)).size, 0);
        assert.equal(pages.length, 0);
    });
});
