import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { Response } from 'express';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { auditService } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { ConditionRule } from '../conditions/core/conditions.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { getPdfRenderer } from '../pdf/renderer/puppeteerRenderer.js';
import type { ReportDefinition } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import { REPORT_FILE_FORMATS, reportService } from '../reports/report.service.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { ReportScope } from '../shared/listQuery/listEngine.js';
import type { Widget } from './dashboard.definition.js';
import { dashboardService, type DashboardDto } from './dashboard.service.js';

/** How a dashlet with a report runs: whose records of which days the report is asked for, how many of them, what its file holds, and what can't be saved. */

/** Ravi reports to her. Her role shows her everybody's records of these modules, and none of tickets. */
const meera: AuthUser = { id: 1, username: 'meera', role: 'Sales' };
const ROLES = [
    { name: 'Sales', adminPanel: false, permissions: Object.fromEntries(['leads', 'contracts', 'products'].map((module) => [module, { view: 'all', export: 'all' }])) },
    { name: 'No files', adminPanel: false, permissions: { leads: { view: 'all' } } },
];

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown): void {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

/** The reports that were run: the definition and rows, as whom, and the tests on top of the report's own conditions. */
let runs: { definition: ReportDefinition; limit: number; user: AuthUser; narrow: readonly ConditionRule[] }[];
/** The cached results that were asked for: their key, and whether they were to be read again. */
let cached: { key: string; refresh: boolean }[];

beforeEach(() => {
    [runs, cached] = [[], []];
    setSnapshotForTests(ROLES, [], [], [['meera', ['ravi']]]);
    // A database without anything in it, but for a record Ravi and Uma share.
    for (const name of Object.keys(Prisma.ModelName)) stub(`${name[0].toLowerCase()}${name.slice(1)}`, new Proxy({}, { get: (_, method) => async () => (method === 'findMany' ? [] : null) }));
    stub('$queryRaw', async () => [{ assignedTo: 'Ravi, uma' }, { assignedTo: 'uma, farhan' }]);
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    mock.method(cacheService, 'getOrSet', async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(cacheService, 'getOrSetGuarded', async (key: string, _seconds: number, load: () => Promise<unknown>, { refresh = false }: { refresh?: boolean } = {}) => {
        if (key.startsWith('cache:dashboard:widget:')) cached.push({ key, refresh });
        return load();
    });
    mock.method(reportService, 'run', async ({ definition, limit }: { definition: ReportDefinition; limit: number }, user: AuthUser, narrow: readonly ConditionRule[]) => {
        runs.push({ definition, limit, user, narrow });
        return { kind: 'table', columns: [], rows: [], total: runs.length, page: 1, limit };
    });
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

const named = { match: 'all', conditions: [{ field: 'name', op: 'contains', value: 'Rao' }] };
const ownList = (module: string, extra: object = {}) => ({ kind: 'own', module, definition: { kind: 'table', columns: ['createdAt'], ...extra } });
const standard = (reportId: string) => ({ kind: 'standard', reportId });
/** Ten days that are over, and the ten before them. */
const DAYS = { preset: 'custom', from: '2026-03-01', to: '2026-03-10' };
const during = (field: string, value = '2026-03-01', value2 = '2026-03-10'): ConditionRule => ({ field, op: 'between', value, value2 });
const ofMeera: ConditionRule = { field: 'assignedTo', op: 'in', values: ['meera'] };
const narrowed = () => runs.map(({ narrow }) => narrow);
const refusedWith = (status: number, words?: RegExp) => (err: unknown) => err instanceof HttpError && err.statusCode === status && (words?.test(err.message) ?? true);

describe('a dashlet with a report', () => {
    it('is run for the people and the days it is asked for, on top of the report’s own conditions', async () => {
        const { filters } = await dashboardService.runWidget({ source: ownList('leads', { conditions: named }), view: 'list', people: { kind: 'team' }, period: DAYS }, meera);
        // Her team's records are those they share with somebody else, too.
        assert.deepEqual(narrowed(), [[{ field: 'assignedTo', op: 'in', values: ['meera', 'ravi', 'Ravi, uma'] }, during('createdAt')]]);
        assert.deepEqual([runs[0].definition.conditions, runs[0].user], [named, meera]);
        assert.deepEqual(filters, { people: true, period: { from: '2026-03-01', to: '2026-03-10', field: 'createdAt', label: 'Date Created', replaces: false } });
    });

    it('is run as it is when nothing is asked, or when it doesn’t follow the page’s time', async () => {
        for (const body of [{}, { period: DAYS, followsPeriod: false }]) assert.deepEqual((await dashboardService.runWidget({ source: ownList('leads'), view: 'list', ...body }, meera)).filters, { people: false, period: null });
        assert.deepEqual(narrowed(), [[], []]);
    });

    it('goes by the date it was told to, and shows everybody’s records where they have no owner', async () => {
        await dashboardService.runWidget({ source: ownList('contracts'), view: 'list', period: DAYS, periodField: 'startDate' }, meera);
        const { filters } = await dashboardService.runWidget({ source: ownList('products'), view: 'list', people: { kind: 'me' }, period: DAYS }, meera);
        assert.deepEqual(narrowed(), [[during('startDate')], [during('createdAt')]]);
        assert.equal(filters.people, false);
    });

    it('leaves the dates a report keeps alone, unless the time was picked for this very dashlet', async () => {
        const renewals = { source: standard('contract-renewals'), view: 'list', people: { kind: 'me' }, period: DAYS };
        const page = await dashboardService.runWidget(renewals, meera);
        const own = await dashboardService.runWidget({ ...renewals, ownPeriod: true }, meera);
        assert.deepEqual(narrowed(), [[ofMeera], [ofMeera, during('endDate')]]);
        assert.deepEqual([page.filters.period, own.filters.period?.field], [null, 'endDate']);
        // Its own days then take the place of the report's next 90, instead of leaving what is in both.
        const daysKept = runs.map(({ definition }) => JSON.stringify(definition.conditions ?? null).includes('endDate'));
        assert.deepEqual([daysKept, own.filters.period?.replaces], [[true, false], true]);
    });

    it('reads the rows it lists, ten unless it says how many, and one for a number', async () => {
        for (const body of [{ view: 'list' }, { view: 'list', rows: 40 }, { view: 'number', rows: 40 }]) await dashboardService.runWidget({ source: ownList('leads'), ...body }, meera);
        assert.deepEqual(runs.map(({ limit }) => limit), [10, 40, 1]);
        assert.equal(new Set(cached.map(({ key }) => key)).size, 3);
    });

    it('is read again on Refresh, and kept under the same key', async () => {
        const body = { source: ownList('leads'), view: 'number', period: DAYS };
        await dashboardService.runWidget(body, meera);
        await dashboardService.runWidget({ ...body, fresh: true }, meera);
        // Both of a number's results: these days, and the ones before.
        assert.deepEqual(cached.map(({ refresh }) => refresh), [false, false, true, true]);
        assert.deepEqual(cached.slice(2).map(({ key }) => key), cached.slice(0, 2).map(({ key }) => key));
    });

    it('holds a number against the days before, and nothing else', async () => {
        const run = (view: string, period: object = DAYS) => dashboardService.runWidget({ source: ownList('leads'), view, people: { kind: 'me' }, period }, meera);
        const { result, previous } = await run('number');
        assert.deepEqual(narrowed(), [[ofMeera, during('createdAt')], [ofMeera, during('createdAt', '2026-02-19', '2026-02-28')]]);
        assert.deepEqual([result.total, previous?.from, previous?.to, previous?.result.total], [1, '2026-02-19', '2026-02-28', 2]);
        runs = [];
        for (const [view, period] of [['list', DAYS], ['chart', DAYS], ['number', { preset: 'all' }], ['number', { preset: 'tomorrow' }]] as const) assert.equal((await run(view, period)).previous, null, view);
        assert.equal(runs.length, 4);
    });

    it('plots what the report’s “Chart by” counts', async () => {
        const source = ownList('leads', { chartBy: { fieldKey: 'leadSource' } });
        for (const view of ['chart', 'list']) await dashboardService.runWidget({ source, view }, meera);
        assert.deepEqual(runs.map(({ definition }) => (definition.kind === 'summary' ? definition.groups : definition.columns)), [[{ fieldKey: 'leadSource' }], ['createdAt']]);
    });

    it('is not run for somebody who may not see its records, or not the picked person’s', async () => {
        const ask = (body: object) => dashboardService.runWidget({ source: ownList('leads'), view: 'list', ...body }, meera);
        await assert.rejects(ask({ source: ownList('tickets') }), refusedWith(404, /role doesn’t show/));
        await assert.rejects(ask({ source: standard('tickets-by-status') }), refusedWith(404, /not shared with you/));
        await assert.rejects(ask({ people: { kind: 'user', username: 'farhan' } }), refusedWith(403));
        assert.equal(runs.length, 0);
        await ask({ people: { kind: 'user', username: 'ravi' } });
        assert.equal(runs.length, 1);
    });
});

describe('the file of a dashlet', () => {
    /** The tests the list engine got on top of the report's conditions, for every file that was made. */
    let asked: (readonly ConditionRule[] | undefined)[];
    beforeEach(() => {
        asked = [];
        // Nobody waits for what an export tells the audit log and the security alerts: it stops here, before it reads anything.
        mock.method(auditService, 'enqueue', () => new Promise(() => undefined));
        mock.method(getPdfRenderer(), 'renderPdf', async ({ html }: { html: string }) => Buffer.from(html));
        mock.method(REPORT_QUERIES.leads, 'prepareExportFile', async ({ format }: { format: 'csv' | 'xlsx' }, _user: AuthUser, { narrow }: ReportScope) => {
            asked.push(narrow);
            return { formModule: 'leads', ids: ['l1'], total: 1, limitedBy: null, selection: 'view', options: { format }, rowsFor: async () => [{ id: 'l1', name: 'Asha Rao' }] };
        });
        mock.method(REPORT_QUERIES.leads, 'aggregate', async ({ narrow }: ReportScope) => {
            asked.push(narrow);
            return { rows: [{ keys: ['Website'], count: 7, values: [] }], total: { count: 7, values: [] }, truncated: false };
        });
    });

    /** What is sent: the file's name and what is in it. */
    async function sent(body: object, user = meera): Promise<{ name: string; text: string }> {
        const file = { name: '', text: '' };
        const res = {
            setHeader: () => res,
            type: () => res,
            attachment: (name: string) => ((file.name = name), res),
            send: (data: Buffer) => (file.text = data.toString()),
            download: (path: string, name: string, _options: object, done: () => void) => (Object.assign(file, { name, text: readFileSync(path, 'utf8') }), done()),
        };
        await dashboardService.exportWidget(res as unknown as Response, { source: ownList('leads', { columns: ['name'], chartBy: { fieldKey: 'leadSource' } }), view: 'list', people: { kind: 'me' }, period: DAYS, ...body }, user);
        return file;
    }

    for (const format of REPORT_FILE_FORMATS) {
        it(`holds the same people’s records of the same days, as a list and as what its chart counts: ${format}`, async () => {
            const [list, chart] = [await sent({ format }), await sent({ format, view: 'chart' })];
            assert.deepEqual(asked, [[ofMeera, during('createdAt')], [ofMeera, during('createdAt')]]);
            // An Excel file is packed: its words can't be read here.
            if (format !== 'xlsx') assert.deepEqual([/Asha Rao/.test(list.text), /Website.*7/s.test(chart.text)], [true, true]);
        });
    }

    it('is called what the dashlet is called, or else its report', async () => {
        const names = [await sent({ format: 'csv', name: 'New this week' }), await sent({ format: 'csv' })].map(({ name }) => name.replace(/\d{4}-\d\d-\d\d/, 'day'));
        assert.deepEqual(names, ['New this week-day.csv', 'Leads-day.csv']);
    });

    it('is for who may export the records, of people they may look at', async () => {
        await assert.rejects(sent({}, { ...meera, role: 'No files' }), refusedWith(403));
        await assert.rejects(sent({ people: { kind: 'user', username: 'farhan' } }), refusedWith(403));
        await assert.rejects(sent({ source: ownList('tickets') }), refusedWith(404));
        assert.deepEqual(asked, []);
    });
});

describe('a dashlet that is saved', () => {
    /** The dashboards that were made. */
    let made: unknown[];
    beforeEach(() => {
        made = [];
        stub('dashboard', { create: async ({ data }: { data: object }) => (made.push(data), { id: 'new' }) });
        mock.method(dashboardService, 'get', async () => ({}) as DashboardDto);
    });
    const save = (widget: Partial<Record<keyof Widget, unknown>>) => dashboardService.create({ name: 'Mine', widgets: [{ id: 'w', view: 'list', title: 'Hot leads', ...widget }] }, meera);

    it('can’t show what the form doesn’t have', async () => {
        const asks = (extra: object) => save({ source: ownList('leads', extra) });
        await assert.rejects(asks({ columns: ['name', 'shoeSize'] }), refusedWith(400, /^“Hot leads”: .*shoeSize/));
        await assert.rejects(asks({ conditions: { match: 'all', conditions: [{ field: 'shoeSize', op: 'in', values: ['44'] }] } }), refusedWith(400, /^“Hot leads”: /));
        assert.equal(made.length, 0);
        await asks({ columns: ['name'], conditions: named });
        assert.equal(made.length, 1);
    });

    it('can’t count a built-in one’s records by a condition that can’t be tested', async () => {
        const asks = (conditions: object[]) => save({ source: { kind: 'builtin', widgetKey: 'lead-sources' }, options: { conditions: { leads: { match: 'all', conditions } } } });
        await assert.rejects(asks([{ field: 'shoeSize', op: 'in', values: ['44'] }]), refusedWith(400, /^“Hot leads”: /));
        await assert.rejects(asks([{ field: 'name', op: 'contains', value: '' }]), refusedWith(400, /^“Hot leads”: /));
        assert.equal(made.length, 0);
        await asks(named.conditions);
        assert.equal(made.length, 1);
    });
});
