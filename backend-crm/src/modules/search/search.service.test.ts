import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { SERIES_MODULES, type SeriesModule } from '../document-series/documentSeries.format.js';
import { formConfigService, type FormConfigsPayload, type FormFieldDefinitionDto } from '../form-configs/formConfig.service.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { settingsService } from '../settings/settings.service.js';
import {
    CUSTOM_MATCH_CAP,
    GLOBAL_SEARCH_CATEGORIES,
    MAX_IDS_PER_MODULE,
    capMatches,
    matchWhere,
    searchService,
    type GlobalSearchCategory,
} from './search.service.js';
import { customFieldKey, defaultGlobalSearchSettings, type GlobalSearchSettings } from './search.settings.js';

const rows = (n: number) => Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

describe('capMatches', () => {
    it('counts every id when there are no more than the cap', () => {
        assert.deepEqual(capMatches([]), { ids: [], total: 0, more: false });
        const result = capMatches(rows(MAX_IDS_PER_MODULE));
        assert.equal(result.total, MAX_IDS_PER_MODULE);
        assert.equal(result.more, false);
        assert.equal(result.ids.length, MAX_IDS_PER_MODULE);
    });

    it('drops the extra id past the cap and flags more, keeping the order', () => {
        const result = capMatches(rows(MAX_IDS_PER_MODULE + 1));
        assert.equal(result.total, MAX_IDS_PER_MODULE);
        assert.equal(result.more, true);
        assert.equal(result.ids[0], 'r0');
        assert.equal(result.ids.at(-1), `r${MAX_IDS_PER_MODULE - 1}`);
    });
});

describe('matchWhere', () => {
    const clauses = [{ name: { contains: 'acme' } }];

    it('keeps the plain shape without custom field matches', () => {
        assert.deepEqual(matchWhere(clauses, null, []), { isDeleted: false, OR: clauses });
        assert.deepEqual(matchWhere(clauses, ['a'], []), { isDeleted: false, OR: clauses, id: { in: ['a'] } });
        assert.equal(matchWhere(clauses, [], []), null, 'the index found no record');
        assert.equal(matchWhere([], null, []), null, 'no field searches this text');
    });

    it('adds the records custom fields matched to the built-in clauses', () => {
        assert.deepEqual(matchWhere(clauses, null, ['c']), { isDeleted: false, OR: [...clauses, { id: { in: ['c'] } }] });
        assert.deepEqual(matchWhere(clauses, ['a'], ['c']), { isDeleted: false, OR: [{ id: { in: ['a'] }, OR: clauses }, { id: { in: ['c'] } }] });
        assert.deepEqual(matchWhere(clauses, [], ['c']), { isDeleted: false, OR: [{ id: { in: ['c'] } }] });
        assert.deepEqual(matchWhere([], null, ['c']), { isDeleted: false, OR: [{ id: { in: ['c'] } }] });
    });
});

// ── The search as Admin › Global Search sets it (Jira CRM-574) ──────────────

const MODELS: Record<string, GlobalSearchCategory> = {
    lead: 'leads',
    opportunity: 'opportunities',
    quotation: 'quotations',
    organization: 'organizations',
    contact: 'contacts',
    ticket: 'tickets',
    contract: 'contracts',
    product: 'products',
};

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown) {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

interface Read {
    module: GlobalSearchCategory;
    where: Record<string, unknown>;
    take?: number;
    select: Record<string, unknown>;
}

let settings: GlobalSearchSettings;
let shownSeries: SeriesModule[];
let reads: Read[];
let sqls: Prisma.Sql[];
/** Display rows each module's table returns. */
let tableRows: Partial<Record<GlobalSearchCategory, Record<string, unknown>[]>>;
let customMatches: string[];
let formFields: Partial<Record<GlobalSearchCategory, Partial<FormFieldDefinitionDto>[]>>;

const viewAll: AuthUser = { id: 8, username: 'ravi', role: 'Everything' };
const noTickets: AuthUser = { id: 9, username: 'meena', role: 'No tickets' };
const allAt = () => Object.fromEntries(GLOBAL_SEARCH_CATEGORIES.map((m) => [m, { view: 'all', create: 'all', edit: 'none', delete: 'none' }]));

beforeEach(() => {
    settings = defaultGlobalSearchSettings();
    shownSeries = [...SERIES_MODULES];
    reads = [];
    sqls = [];
    tableRows = {};
    customMatches = [];
    formFields = {};
    setSnapshotForTests([
        { name: 'Everything', adminPanel: false, permissions: allAt() },
        { name: 'No tickets', adminPanel: false, permissions: { ...allAt(), tickets: { view: 'none', create: 'none', edit: 'none', delete: 'none' } } },
    ]);
    mock.method(cacheService, 'getOrSetGuarded', async (_key: string, _ttl: number, fetcher: () => Promise<unknown>) => fetcher());
    mock.method(settingsService, 'read', async () => settings);
    mock.method(formConfigService, 'getAllConfigs', async () => ({
        fieldsByModule: Object.fromEntries(
            GLOBAL_SEARCH_CATEGORIES.map((m) => [m, (formFields[m] ?? []).map((f) => ({ isSystem: false, isDeleted: false, isActive: true, ...f }))]),
        ),
    }) as unknown as FormConfigsPayload);
    stub('documentSeries', { findMany: async () => shownSeries.map((module) => ({ module })) });
    stub('$queryRaw', async (sql: Prisma.Sql) => {
        sqls.push(sql);
        if (sql.sql.includes('CustomFieldValue')) return customMatches.map((id) => ({ id }));
        // The index never helps here: the plain read runs.
        if (sql.sql.includes('COUNT(*)')) return [{ gram: 'xxx', n: 1_000_000 }];
        return [];
    });
    for (const [model, module] of Object.entries(MODELS)) {
        stub(model, {
            findMany: async (args: Omit<Read, 'module'>) => {
                reads.push({ module, ...args });
                return args.select.id && Object.keys(args.select).length === 1 ? [] : (tableRows[module] ?? []);
            },
        });
    }
});

afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

const displayReads = (module: GlobalSearchCategory) => reads.filter((r) => r.module === module && Object.keys(r.select).length > 1);

describe('global search settings in force', () => {
    it('searches only the modules switched on, and lists them in the admin\'s order', async () => {
        settings.order = [...settings.order].reverse();
        settings.tickets.enabled = false;
        const response = await searchService.searchAll({ q: 'acme' });
        assert.deepEqual(response.modules, [...GLOBAL_SEARCH_CATEGORIES].reverse().filter((m) => m !== 'tickets'));
        assert.ok(!reads.some((r) => r.module === 'tickets'), 'a module switched off is not read');
        assert.deepEqual(response.results.tickets, []);
    });

    it('lists the modules for a blank search too', async () => {
        settings.contracts.enabled = false;
        const response = await searchService.searchAll({ q: '' });
        assert.ok(!response.modules.includes('contracts'));
        assert.equal(reads.length, 0);
    });

    it('shows each module\'s own number of suggestions, unless a limit is asked for', async () => {
        settings.leads.suggestions = 6;
        await searchService.searchAll({ q: 'acme' });
        assert.equal(displayReads('leads')[0].take, 6);
        assert.equal(displayReads('contacts')[0].take, 3);
        reads = [];
        await searchService.searchAll({ q: 'acme', limit: '2' });
        assert.equal(displayReads('leads')[0].take, 2);
    });

    it('matches only the fields switched on', async () => {
        settings.leads.fields = settings.leads.fields.map((f) => ({ ...f, enabled: f.key === 'name' }));
        await searchService.searchAll({ q: 'acme' });
        assert.deepEqual(displayReads('leads')[0].where, { isDeleted: false, OR: [{ name: { contains: 'acme' } }] });
    });

    it('does not read a module whose fields switched on cannot match the text', async () => {
        settings.products.fields = settings.products.fields.map((f) => ({ ...f, enabled: f.key === 'hsnCode' }));
        await searchService.searchAll({ q: 'acme' });
        assert.equal(displayReads('products').length, 0);
    });

    it('adds the records a custom field matched, with the field as the match shown', async () => {
        formFields.leads = [{ id: 'f1', fieldKey: 'region', label: 'Region', fieldType: 'text' }];
        settings.leads.fields.push({ key: customFieldKey('f1'), enabled: true });
        customMatches = ['c9'];
        tableRows.leads = [{ id: 'c9', name: 'Ravi', organizationName: 'Bright Ltd', leadCode: 'LD-1', customDataJson: '{"region":"Pune West"}', emailAddress: [] }];
        const response = await searchService.searchAll({ q: 'pune' });
        const [custom] = sqls.filter((sql) => sql.sql.includes('CustomFieldValue'));
        assert.ok(custom, 'custom fields are read from their copy');
        assert.deepEqual(custom.values.slice(0, 3), [CUSTOM_MATCH_CAP, 'Lead', 'region']);
        assert.ok(custom.values.includes('%pune%'));
        const [read] = displayReads('leads');
        assert.deepEqual((read.where.OR as unknown[]).at(-1), { id: { in: ['c9'] } });
        assert.equal(read.select.customDataJson, true);
        assert.deepEqual(response.results.leads[0].match, { label: 'Region', value: 'Pune West' });
    });

    it('matches a custom phone field by the number\'s last 10 digits', async () => {
        formFields.contacts = [{ id: 'f2', fieldKey: 'home_phone', label: 'Home Phone', fieldType: 'phone' }];
        settings.contacts.fields.push({ key: customFieldKey('f2'), enabled: true });
        await searchService.searchAll({ q: '+91 98112 34567' });
        const [custom] = sqls.filter((sql) => sql.sql.includes('CustomFieldValue'));
        assert.ok(custom.values.includes('%9811234567%'));
    });

    it('skips a custom field that was deleted or can no longer be searched', async () => {
        formFields.leads = [
            { id: 'gone', fieldKey: 'old', label: 'Old', fieldType: 'text', isDeleted: true },
            { id: 'date', fieldKey: 'renewal', label: 'Renewal', fieldType: 'date' },
        ];
        settings.leads.fields.push({ key: customFieldKey('gone'), enabled: true }, { key: customFieldKey('date'), enabled: true });
        await searchService.searchAll({ q: 'acme' });
        assert.ok(!sqls.some((sql) => sql.sql.includes('CustomFieldValue')));
    });

    it('builds the title and subtitle from the fields the admin chose', async () => {
        settings.organizations.title = 'tradeName';
        settings.organizations.subtitle = ['billingCity', 'gstNumber'];
        tableRows.organizations = [
            { id: 'o1', organizationName: 'Acme Industries', tradeName: 'Acme', billingCity: 'Pune', gstNumber: '27AAACR1234A1Z5', corporateEmails: [] },
            { id: 'o2', organizationName: 'Acme Two', tradeName: null, billingCity: null, gstNumber: null, corporateEmails: [] },
        ];
        const response = await searchService.searchAll({ q: 'acme' });
        assert.deepEqual(
            response.results.organizations.map((r) => [r.title, r.subtitle]),
            [
                ['Acme', 'Pune • 27AAACR1234A1Z5'],
                ['Acme Two', ''],
            ],
            'an empty title field falls back to the built-in title',
        );
    });

    it('names the match by its Form Builder label', async () => {
        formFields.leads = [{ id: 'b1', fieldKey: 'tradeName', label: 'Brand Name', fieldType: 'text', isSystem: true }];
        tableRows.leads = [{ id: 'l1', name: 'Ravi', organizationName: 'Bright Ltd', tradeName: 'Acme', emailAddress: [] }];
        const response = await searchService.searchAll({ q: 'acme' });
        assert.deepEqual(response.results.leads[0].match, { label: 'Brand Name', value: 'Acme' });
    });

    it('leaves modules the role cannot view out of the list', async () => {
        const response = await searchService.search({ q: 'acme' }, noTickets);
        assert.ok(!response.modules.includes('tickets'));
        assert.ok(response.modules.includes('leads'));
    });
});

describe('what the search box searches (GET /api/search/settings)', () => {
    it('lists the modules on and viewable, in order, with the labels of their fields on', async () => {
        settings.order = ['contacts', ...settings.order.filter((m) => m !== 'contacts')];
        settings.products.enabled = false;
        formFields.contacts = [
            { id: 'b1', fieldKey: 'name', label: 'Contact Name', fieldType: 'text', isSystem: true },
            { id: 'f1', fieldKey: 'nick', label: 'Nickname', fieldType: 'text' },
        ];
        settings.contacts.fields = [{ key: customFieldKey('f1'), enabled: true }, ...settings.contacts.fields];
        shownSeries = shownSeries.filter((m) => m !== 'contact');
        const summary = await searchService.summary(noTickets);
        assert.deepEqual(
            summary.modules.map((m) => m.module),
            ['contacts', 'leads', 'opportunities', 'quotations', 'organizations', 'contracts'],
        );
        const contacts = summary.modules[0].fields;
        assert.equal(contacts[0], 'Nickname');
        assert.ok(contacts.includes('Contact Name'));
        assert.ok(!contacts.includes('Contact No.'), 'record numbers hidden by Document Series are not searched');
        assert.ok(!contacts.includes('Designation'), 'fields switched off are not listed');
    });

    it('lists every module for a role that views them all', async () => {
        const summary = await searchService.summary(viewAll);
        assert.deepEqual(
            summary.modules.map((m) => m.module),
            [...GLOBAL_SEARCH_CATEGORIES],
        );
    });
});
