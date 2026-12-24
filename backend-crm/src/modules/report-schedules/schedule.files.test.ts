import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { Prisma } from '../../generated/prisma/client.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import type { ConditionRule } from '../conditions/core/conditions.js';
import type { ScheduledWidget } from '../dashboards/dashboard.service.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { getPdfRenderer } from '../pdf/renderer/puppeteerRenderer.js';
import { reportDefinitionSchema, type ReportModule } from '../reports/report.definition.js';
import { REPORT_QUERIES } from '../reports/report.queries.js';
import { BUILT_IN_FORM_CONFIGS } from '../reports/report.testing.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { canAccessRecord } from '../shared/accessControl.js';
import type { ReportScope } from '../shared/listQuery/listEngine.js';
import { DASHBOARD_LIST_ROWS } from './schedule.core.js';
import { buildRecipientFile } from './schedule.files.js';

/** The file a scheduled email carries of a dashboard: each reader's own records and days, and in words what isn't theirs to look at. */

/** Ravi reports to Asha. Their role shows them everybody's leads, and no tickets. */
const asha: AuthUser = { id: 1, username: 'asha', role: 'all' };
const ravi: AuthUser = { id: 2, username: 'ravi', role: 'all' };

interface Lead {
    id: string;
    name: string;
    assignedTo: string;
    createdAt: string;
}
const lead = (name: string, assignedTo: string, createdAt: string): Lead => ({ id: name, name, assignedTo, createdAt });
let leads: Lead[];

const client = prisma as unknown as Record<string, unknown>;
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown): void {
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

/** What the list engine keeps: the leads the reader lists that pass every test on top of the report. */
const kept = ({ narrow = [] }: ReportScope, reader: AuthUser): Lead[] =>
    leads.filter((row) => {
        const passes = ({ field, op, value = '', value2 = '', values = [] }: ConditionRule) => {
            const held = row[field as keyof Lead];
            return op === 'in' ? values.includes(held) : value <= held && held <= value2;
        };
        return canAccessRecord(reader, { ...row, createdBy: 'root' }, 'leads', 'list') && narrow.every(passes);
    });

/** What the reader's file says, dashlet by dashlet. */
let printed: string[];

beforeEach(() => {
    leads = [lead('Kiran', 'asha', '2026-03-02'), lead('Uma', 'asha', '2026-04-02'), lead('Farhan', 'ravi', '2026-03-03'), lead('Zoya', 'divya', '2026-03-04')];
    printed = [];
    setSnapshotForTests(['all', 'own'].map((view) => ({ name: view, adminPanel: false, permissions: { leads: { view } } })), [], [], [['asha', ['ravi']]]);
    for (const name of Object.keys(Prisma.ModelName)) stub(`${name[0].toLowerCase()}${name.slice(1)}`, new Proxy({}, { get: (_, method) => async () => (method === 'findMany' ? [] : null) }));
    stub('user', { findMany: async () => [{ username: 'asha', fullName: 'Asha Rao' }, { username: 'ravi', fullName: 'Ravi Kumar' }] });
    stub('$queryRaw', async () => []);
    mock.method(formConfigService, 'getAllConfigs', async () => BUILT_IN_FORM_CONFIGS);
    for (const read of ['getOrSet', 'getOrSetGuarded'] as const) mock.method(cacheService, read, async (_key: string, _seconds: number, load: () => Promise<unknown>) => load());
    mock.method(REPORT_QUERIES.leads, 'prepareExportFile', async ({ format }: { format: 'xlsx' }, reader: AuthUser, scope: ReportScope) => {
        const rows = kept(scope, reader);
        return { formModule: 'leads', ids: rows.map(({ id }) => id), total: rows.length, limitedBy: null, selection: 'view', options: { format }, rowsFor: async (ids: string[]) => rows.filter(({ id }) => ids.includes(id)) };
    });
    mock.method(REPORT_QUERIES.leads, 'aggregate', async (scope: ReportScope, reader: AuthUser) => {
        const owners = kept(scope, reader).map(({ assignedTo }) => assignedTo);
        const rows = [...new Set(owners)].map((owner) => ({ keys: [owner], count: owners.filter((name) => name === owner).length, values: [] }));
        return { rows, total: { count: owners.length, values: [] }, truncated: false };
    });
    mock.method(getPdfRenderer(), 'renderPdf', async ({ html }: { html: string }) => {
        printed = html.split('<section>').slice(1).map((section) => section.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
        return Buffer.from('%PDF');
    });
});
afterEach(() => {
    mock.restoreAll();
    for (const [name, value] of real) Object.defineProperty(client, name, { value, configurable: true, writable: true });
    real.clear();
    setSnapshotForTests(null);
});

/** A list of leads by name, everybody's of all time until it says otherwise. */
const dashlet = ({ module = 'leads', columns = ['name'], filters, ...extra }: Partial<Omit<ScheduledWidget, 'filters'>> & { module?: ReportModule; columns?: string[]; filters?: Partial<ScheduledWidget['filters']> } = {}): ScheduledWidget => ({
    title: 'New leads',
    view: 'list',
    report: { name: 'Leads', module, definition: reportDefinitionSchema.parse({ kind: 'table', columns, chartBy: { fieldKey: 'assignedTo' } }) },
    rows: null,
    filters: { people: { kind: 'everyone' }, period: { preset: 'all' }, followsPeriod: true, ...filters },
    ...extra,
});
/** The reader's own, of the first ten days of March. */
const mine = { people: { kind: 'me' }, period: { preset: 'custom', from: '2026-03-01', to: '2026-03-10' }, ownPeriod: true } as const;

async function fileFor(reader: AuthUser, ...widgets: ScheduledWidget[]) {
    const file = await buildRecipientFile({ kind: 'dashboard', name: 'Monday', widgets }, 'pdf', reader);
    assert.ok(file.ok);
    return file;
}

describe('a dashboard sent by email', () => {
    it('holds each reader’s own records of a dashlet’s own days, as a list, a number and a chart', async () => {
        const widgets = (['list', 'number', 'chart'] as const).map((view) => dashlet({ view, filters: mine }));
        const holds = async (reader: AuthUser, name: string, theirs: string) => {
            await fileFor(reader, ...widgets);
            assert.deepEqual(printed, [`Name ${theirs}`, '1 record', `Records by Assigned to ${name} 1`].map((words) => `New leads · ${name} · 01 Mar 2026 – 10 Mar 2026 by Date Created ${words}`));
        };
        await holds(asha, 'Asha Rao', 'Kiran');
        await holds(ravi, 'Ravi Kumar', 'Farhan');
    });

    it('holds their team’s, or everything they list, where a dashlet says so', async () => {
        const widgets = [dashlet({ filters: { people: { kind: 'team' } } }), dashlet(), dashlet({ view: 'number' })];
        await fileFor(asha, ...widgets);
        assert.deepEqual(printed, ['New leads · Asha Rao and their team Name Kiran Uma Farhan', 'New leads Name Kiran Uma Farhan Zoya', 'New leads 4 records']);
        await fileFor({ ...ravi, role: 'own' }, ...widgets);
        assert.deepEqual(printed, ['New leads · Ravi Kumar and their team Name Farhan', 'New leads Name Farhan', 'New leads 1 record']);
    });

    it('lists as many rows as the dashlet does, or as many as an email holds', async () => {
        leads = Array.from({ length: DASHBOARD_LIST_ROWS + 5 }, (_, i) => lead(`Lead-${i}`, 'asha', '2026-03-02'));
        await fileFor(asha, dashlet(), dashlet({ rows: 3 }));
        assert.deepEqual(printed.map((text) => text.match(/Lead-/g)?.length), [DASHBOARD_LIST_ROWS, 3]);
    });

    it('says in words what the reader may not look at or can’t be run, and holds the rest', async () => {
        const { empty, details } = await fileFor(
            ravi,
            dashlet({ title: 'Tickets', module: 'tickets' }),
            dashlet({ title: 'Asha’s', filters: { people: { kind: 'user', username: 'asha' } } }),
            dashlet({ title: 'Deleted', report: null }),
            dashlet({ title: 'Shoes', columns: ['shoeSize'] }),
            dashlet({ title: 'Mine', filters: { people: { kind: 'me' } } }),
        );
        assert.deepEqual(printed, [
            'Tickets Not included: you can’t view Tickets.',
            'Asha’s Not included: it is about somebody whose numbers aren’t open to you.',
            'Deleted What this dashlet shows was deleted, or isn’t open to the dashboard’s owner any more.',
            'Shoes Could not run this dashlet’s report: None of the report’s columns are on the form any more. Pick the columns again.',
            'Mine · Ravi Kumar Name Farhan',
        ]);
        assert.deepEqual([empty, details], [false, 'Monday (PDF, 5 dashlets).']);
    });

    it('doesn’t repeat what the database said', async () => {
        const logged = mock.method(logger, 'error', () => undefined);
        mock.method(REPORT_QUERIES.leads, 'prepareExportFile', async () => {
            throw new Error('Invalid `prisma.$queryRaw()` invocation: Raw query failed.');
        });
        await fileFor(ravi, dashlet());
        assert.deepEqual([printed, logged.mock.callCount()], [['New leads Could not run this dashlet’s report.'], 1]);
    });

    it('is empty when none of its dashlets found a record', async () => {
        assert.equal((await fileFor(ravi, dashlet({ module: 'tickets' }), dashlet({ filters: { period: { preset: 'custom', from: '2026-02-01', to: '2026-02-02' } } }))).empty, true);
    });
});
