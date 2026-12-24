import assert from 'node:assert/strict';
import { afterEach, describe, it, mock } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { BUILT_IN_WIDGET_KEYS, BUILT_IN_WIDGETS, builtInWidgetsFor } from './dashboard.builtins.js';
import {
    isReportSource,
    keepInColumns,
    MAX_ROW_COLUMNS,
    parseWidgets,
    PLAIN_WIDGET,
    runsDefinition,
    STARTER_DASHBOARD_ID,
    STARTER_WIDGETS,
    WIDGET_SIZES,
    widgetSchema,
    widgetsSchema,
    type Widget,
    type WidgetOptions,
} from './dashboard.definition.js';
import {
    builtInOf,
    dashboardCreateSchema,
    dashboardService,
    dashboardUpdateSchema,
    hasTab,
    mayEditDashboard,
    mayOpenDashboard,
    newWidgets,
    resolveHomeId,
    widgetExportSchema,
    widgetRunSchema,
    type DashboardDto,
} from './dashboard.service.js';
import { widgetCacheKey } from './dashboard.run.js';
import { defaultPeriodOf, PERIOD_PRESETS } from './dashboard.filters.js';
import { TAB_SCOPE } from './dashboard.tabs.js';
import { screensFor } from './screens/screen.registry.js';
import { standardReports } from '../reports/report.standard.js';

/** RPT-01 (Jira CRM-322): who sees and changes a dashboard, which one the page opens on, and how widgets read. */

const asha: AuthUser = { id: 1, username: 'asha', role: 'Sales' };
const widget = (id: string, reportId = 'r1', extra: Partial<Widget> = {}): Widget => ({ ...PLAIN_WIDGET, id, source: { kind: 'saved', reportId }, view: 'chart', ...extra });
/** Leads of a report definition of the widget's own. */
const own = (id: string, columns: string[] = ['name'], extra: Partial<Widget> = {}): Widget =>
    widgetSchema.parse({ id, source: { kind: 'own', module: 'leads', definition: { kind: 'table', columns } }, view: 'list', ...extra });
/** The first thing that is wrong with something that must not be saved. */
const refusal = (result: { success: boolean; error?: { issues: { message: string }[] } }) => (result.success ? 'accepted' : result.error!.issues[0].message);

describe('dashboard access', () => {
    const personal = { scope: 'personal', owner: 'Asha', roleIdsJson: null };
    const sales = { scope: 'role', owner: 'admin', roleIdsJson: '[3,7]' };

    it('shows a personal dashboard to its owner only', () => {
        assert.equal(mayOpenDashboard(personal, asha, 3, false), true);
        assert.equal(mayOpenDashboard(personal, { ...asha, username: 'ravi' }, 3, true), false);
        assert.equal(mayEditDashboard(personal, asha, false), true);
        assert.equal(mayEditDashboard(personal, { ...asha, username: 'ravi' }, true), false);
    });

    it('shows a role dashboard to its roles and to role managers, and lets only managers change it', () => {
        assert.equal(mayOpenDashboard(sales, asha, 7, false), true);
        assert.equal(mayOpenDashboard(sales, asha, 4, false), false);
        assert.equal(mayOpenDashboard(sales, asha, null, true), true);
        assert.equal(mayEditDashboard(sales, asha, false), false);
        assert.equal(mayEditDashboard(sales, asha, true), true);
    });

    it('never shows the row of a built-in tab as a saved dashboard, not even to who manages roles', () => {
        for (const owner of ['', 'asha']) {
            const tab = { scope: TAB_SCOPE, owner, roleIdsJson: '[3]' };
            assert.equal(mayOpenDashboard(tab, asha, 3, true), false);
            assert.equal(mayEditDashboard(tab, asha, true), false);
        }
    });

    it('gives a tab to what the user made and to what was made for their role', () => {
        assert.equal(hasTab(personal, asha, 3), true);
        assert.equal(hasTab(sales, asha, 7), true);
        // Who manages roles sees every role's dashboard; only their own ones stand among their tabs.
        assert.equal(hasTab(sales, asha, 4), false);
        assert.equal(hasTab(sales, asha, null), false);
        assert.equal(hasTab(sales, { username: 'Admin' }, 4), true);
        assert.equal(hasTab({ ...sales, roleIdsJson: null }, asha, 3), false);
    });
});

describe('home dashboard', () => {
    const screens = [{ key: 'today' }, { key: 'sales' }] as const;
    const rows = [
        { id: 'mine', scope: 'personal', roleIdsJson: null },
        { id: 'other-role', scope: 'role', roleIdsJson: '[9]' },
        { id: 'of-sales', scope: 'role', roleIdsJson: '[3]' },
    ];

    it('opens on the chosen screen or dashboard while the user can still open it', () => {
        assert.equal(resolveHomeId('mine', rows, 3, screens), 'mine');
        assert.equal(resolveHomeId('sales', rows, 3, screens), 'sales');
        // Their role lost the Support tab since.
        assert.equal(resolveHomeId('support', rows, 3, screens), 'of-sales');
    });

    it('falls back to the first dashboard of the role, then Today', () => {
        assert.equal(resolveHomeId('deleted', rows, 3, screens), 'of-sales');
        assert.equal(resolveHomeId(null, rows, 3, screens), 'of-sales');
        assert.equal(resolveHomeId(null, rows, 5, screens), 'today');
        assert.equal(resolveHomeId(null, rows, null, screens), 'today');
    });

    it('takes someone who chose the built-in dashboard to Today, whatever their role has', () => {
        assert.equal(resolveHomeId(STARTER_DASHBOARD_ID, rows, 3, screens), 'today');
    });
});

describe('widgets', () => {
    it('reads saved widgets, defaulting size and clearing an empty title', () => {
        const [w] = parseWidgets(JSON.stringify([{ id: 'a', source: { kind: 'standard', reportId: 'tickets-by-status' }, view: 'number', title: '' }]));
        assert.equal(w.size, 'medium');
        assert.equal(w.title, null);
        assert.deepEqual(parseWidgets('not json'), []);
        assert.deepEqual(parseWidgets('{"id":"a"}'), []);
        assert.deepEqual(parseWidgets('[{"id":"a"}]'), []);
    });

    it('leaves out a saved widget that no longer reads, and keeps the others', () => {
        const saved = [widget('a'), { ...widget('b'), source: { kind: 'builtin', widgetKey: 'taken-out' } }, null, widget('a', 'r9'), widget('c')];
        assert.deepEqual(
            parseWidgets(JSON.stringify(saved)).map((w) => w.id),
            ['a', 'c'],
        );
    });

    it('closes the column a widget goes from, and stands the first one under nothing', () => {
        const under = (id: string) => ({ ...widget(id), under: true });
        const places = (widgets: { id: string; under: boolean }[]) => widgets.map((w) => `${w.under ? '^' : ''}${w.id}`);
        const board = [widget('a'), under('b'), under('c'), widget('d'), under('e')];
        const without = (...ids: string[]) => places(keepInColumns(board, (w) => !ids.includes(w.id)));
        assert.deepEqual(without(), ['a', '^b', '^c', 'd', '^e']);
        assert.deepEqual(without('b'), ['a', '^c', 'd', '^e']);
        assert.deepEqual(without('a'), ['b', '^c', 'd', '^e']);
        assert.deepEqual(without('a', 'b', 'd'), ['c', 'e']);
        assert.deepEqual(places(widgetsSchema.parse([under('b'), under('c')])), ['b', '^c']);
        // One the library doesn't have any more goes the same way.
        const saved = [widget('a'), { ...widget('gone'), source: { kind: 'builtin', widgetKey: 'taken-out' } }, under('b'), under('c')];
        assert.deepEqual(places(parseWidgets(JSON.stringify(saved))), ['a', 'b', '^c']);
    });

    it('rejects repeated widget ids and unknown views', () => {
        assert.equal(widgetsSchema.safeParse([widget('a'), widget('a')]).success, false);
        assert.equal(widgetsSchema.safeParse([{ ...widget('a'), view: 'gauge' }]).success, false);
        assert.equal(dashboardCreateSchema.safeParse({ name: '  ', widgets: [] }).success, false);
        assert.equal(dashboardCreateSchema.parse({ name: 'Mine' }).scope, 'personal');
    });

    it('checks only widgets a change adds or repoints', () => {
        const before = [widget('a', 'r1'), widget('b', 'r2')];
        const next = [widget('b', 'r2', { size: 'large' }), widget('a', 'r9'), widget('c', 'r3')];
        assert.deepEqual(
            newWidgets(next, before).map((w) => w.id),
            ['a', 'c'],
        );
    });

    it('checks one again when its records, its conditions or its people change, not when it only looks different', () => {
        const options = (extra: Partial<WidgetOptions>): WidgetOptions => ({ parts: null, measure: null, conditions: {}, columns: {}, ...extra });
        const planned = { leads: { match: 'all' as const, conditions: [{ field: 'status', op: 'in' as const, values: ['New'] }] } };
        const before = [widget('a'), own('b')];
        const changed = (next: Widget) => newWidgets([next], before).length === 1;
        for (const extra of [{ title: 'Mine' }, { size: 'large' }, { under: true }, { view: 'list' }, { period: { preset: 'tomorrow' } }, { rows: 5 }, { followsPeriod: false }, { options: options({ parts: ['late'], columns: { leads: ['mobile'] } }) }] as Partial<Widget>[]) {
            assert.equal(changed(widget('a', 'r1', extra)), false, JSON.stringify(extra));
        }
        assert.equal(changed(widget('a', 'r1', { people: { kind: 'user', username: 'ravi' } })), true);
        assert.equal(changed(widget('a', 'r1', { options: options({ conditions: planned }) })), true);
        assert.equal(changed(own('b', ['name'])), false);
        assert.equal(changed(own('b', ['name', 'mobile'])), true);
    });

    it('holds records of its own by a report definition', () => {
        const { source } = own('a', ['name', 'mobile', 'name']);
        assert.ok(source.kind === 'own' && source.definition.kind === 'table');
        assert.deepEqual([source.module, source.definition.columns, source.definition.conditions], ['leads', ['name', 'mobile'], null]);
        assert.deepEqual([runsDefinition(source), isReportSource(source)], [true, false]);
        // It reads back as it was saved.
        assert.deepEqual(parseWidgets(JSON.stringify([own('a')])), [own('a')]);
        const save = (part: object) => refusal(widgetsSchema.safeParse([{ ...own('a'), source: { ...own('a').source, ...part } }]));
        assert.equal(save({ definition: { kind: 'summary', groups: [{ fieldKey: 'status' }] } }), 'accepted');
        assert.match(save({ module: 'documents' }), /Module must be one of/);
        assert.equal(save({ definition: { kind: 'table', columns: [] } }), 'Pick at least one column.');
        assert.notEqual(save({ definition: undefined }), 'accepted');
        assert.notEqual(save({ definition: { kind: 'summary', groups: ['status', 'leadSource', 'city'].map((fieldKey) => ({ fieldKey })) } }), 'accepted');
    });

    it('keeps what was set on a built-in widget, without conditions that hold for everything', () => {
        const set = (options: object) => widgetSchema.safeParse({ id: 'a', source: { kind: 'builtin', widgetKey: 'ticket-queue' }, view: 'list', options });
        const late = { match: 'all', conditions: [{ field: 'ticketPriority', op: 'in', values: ['High'] }] };
        assert.deepEqual(set({ conditions: { tickets: late, leads: { match: 'any', conditions: [] } } }).data?.options, { parts: null, measure: null, conditions: { tickets: late }, columns: {} });
        assert.deepEqual(set({ parts: ['late', 'open'], measure: 'won', columns: { tickets: ['source'] } }).data?.options, { parts: ['late', 'open'], measure: 'won', conditions: {}, columns: { tickets: ['source'] } });
        assert.equal(set({ conditions: { shoes: late } }).success, false);
        assert.equal(set({ columns: { shoes: ['size'] } }).success, false);
        assert.equal(refusal(set({ parts: [] })), 'Pick at least one thing to show.');
        assert.match(refusal(set({ columns: { tickets: Array.from({ length: MAX_ROW_COLUMNS + 1 }, (_, i) => `c${i}`) } })), /at most 8 more columns/);
    });

    it('has a time, people and rows of its own, or none', () => {
        const set = (extra: object) => widgetSchema.safeParse({ ...widget('a'), ...extra });
        for (const preset of PERIOD_PRESETS.filter((p) => p !== 'custom')) assert.equal(set({ period: { preset } }).success, true, preset);
        assert.equal(refusal(set({ period: { preset: 'custom', from: '2026-12-24' } })), 'Pick both dates of the period.');
        assert.deepEqual(set({ people: { kind: 'user', username: ' ravi ' } }).data?.people, { kind: 'user', username: 'ravi' });
        assert.equal(set({ people: { kind: 'user' } }).success, false);
        assert.equal(refusal(set({ rows: 0 })), 'A list shows at least 1 row.');
        assert.equal(refusal(set({ rows: 51 })), 'A list shows at most 50 rows.');
        assert.equal(set({ rows: 50 }).success, true);
    });

    it('starts the starter dashboard on standard reports that exist', () => {
        const ids = new Set(standardReports('2026-12-08').map((r) => r.id));
        for (const { source } of STARTER_WIDGETS) {
            assert.ok(source.kind === 'standard');
            assert.ok(ids.has(source.reportId), `${source.reportId} is not a standard report`);
        }
        assert.equal(widgetsSchema.safeParse(STARTER_WIDGETS).success, true);
    });

    it('caches results per user and role, under the dashboard keys every record write drops', () => {
        const definition = standardReports('2026-12-08')[0].definition;
        const key = widgetCacheKey(asha, 'opportunities', definition, 'chart');
        assert.ok(key.startsWith('cache:dashboard:widget:asha:Sales:'));
        assert.notEqual(key, widgetCacheKey({ ...asha, role: 'Admin' }, 'opportunities', definition, 'chart'));
        assert.notEqual(key, widgetCacheKey(asha, 'opportunities', definition, 'number'));
        // What the page narrows the widget to is part of the key: this month's figure is never last month's.
        const december = widgetCacheKey(asha, 'opportunities', definition, 'chart', [{ field: 'createdAt', op: 'between', value: '2026-12-01', value2: '2026-12-31' }]);
        assert.notEqual(key, december);
        assert.notEqual(december, widgetCacheKey(asha, 'opportunities', definition, 'chart', [{ field: 'createdAt', op: 'between', value: '2026-11-01', value2: '2026-11-30' }]));
        // A list of five is no answer for a list of fifty.
        assert.notEqual(widgetCacheKey(asha, 'opportunities', definition, 'list', [], 5), widgetCacheKey(asha, 'opportunities', definition, 'list', [], 50));
    });

    it('runs a widget for everyone and all time unless the page says otherwise', () => {
        const run = widgetRunSchema.parse({ source: { kind: 'standard', reportId: 'pipeline-by-stage' }, view: 'number' });
        assert.deepEqual(run.people, { kind: 'everyone' });
        assert.deepEqual(run.period, { preset: 'all' });
        assert.equal(run.followsPeriod, true);
        assert.equal(widgetRunSchema.safeParse({ ...run, people: { kind: 'user' } }).success, false);
        assert.equal(widgetRunSchema.safeParse({ ...run, period: { preset: 'custom', from: '2026-12-01' } }).success, false);
        assert.deepEqual([run.rows, run.fresh, run.ownPeriod], [10, false, false]);
    });

    it('runs records of a widget’s own too, up to fifty rows, and sends them as a file', () => {
        const { source } = own('a');
        assert.equal(widgetRunSchema.safeParse({ source, view: 'list', rows: 50, period: { preset: 'tomorrow' }, ownPeriod: true, periodField: 'createdAt', fresh: true }).success, true);
        assert.equal(widgetRunSchema.safeParse({ source, view: 'list', rows: 51 }).success, false);
        assert.equal(widgetExportSchema.parse({ source, view: 'list' }).format, 'xlsx');
        assert.equal(widgetExportSchema.safeParse({ source, view: 'list', format: 'docx' }).success, false);
        assert.equal(widgetExportSchema.safeParse({ source: { kind: 'builtin', widgetKey: 'ticket-queue' }, view: 'list' }).success, false);
    });

    it('reads a widget saved before it could have settings of its own as one that has none', () => {
        const saved = parseWidgets(JSON.stringify([{ id: 'a', source: { kind: 'saved', reportId: 'r1' }, view: 'number', title: null, size: 'small' }]));
        assert.deepEqual(saved, [widget('a', 'r1', { view: 'number', size: 'small' })]);
        const [followed] = parseWidgets(JSON.stringify([{ id: 'a', source: { kind: 'builtin', widgetKey: 'ticket-queue' }, view: 'list', followsPeriod: false, periodField: ' closeDate ', locked: true }]));
        assert.deepEqual([followed.followsPeriod, followed.periodField, followed.locked, followed.period, followed.options], [false, 'closeDate', true, null, null]);
    });

    it('opens a dashboard on a period counted from today only', () => {
        assert.equal(dashboardCreateSchema.parse({ name: 'Sales' }).defaultPeriod, null);
        assert.equal(dashboardCreateSchema.parse({ name: 'Sales', defaultPeriod: 'this_quarter' }).defaultPeriod, 'this_quarter');
        // All time is "no default"; two fixed dates would go stale; days ahead are for a dashlet.
        for (const preset of ['all', 'custom', 'next_year', 'tomorrow', 'next_month', 'yesterday']) assert.equal(dashboardCreateSchema.safeParse({ name: 'Sales', defaultPeriod: preset }).success, false);
        const change = { updatedAt: '2026-12-17T05:00:00.000Z' };
        assert.equal(dashboardUpdateSchema.parse(change).defaultPeriod, undefined);
        assert.equal(dashboardUpdateSchema.parse({ ...change, defaultPeriod: null }).defaultPeriod, null);
        assert.equal(defaultPeriodOf('last_30_days'), 'last_30_days');
        assert.equal(defaultPeriodOf('custom'), null);
        assert.equal(defaultPeriodOf(null), null);
    });
});

/** Scheduled emails (RPT-04): what of a dashboard a file can carry, and with which time, people and rows. */
describe('a dashboard sent on a schedule', () => {
    afterEach(() => {
        setSnapshotForTests(null);
        mock.restoreAll();
    });

    const widgetsOf = async (widgets: Widget[]) => {
        setSnapshotForTests([{ name: 'Sales', adminPanel: false, permissions: { activities: { view: 'own' }, leads: { view: 'own' } } }]);
        mock.method(dashboardService, 'get', async () => ({ name: 'My board', widgets }) as unknown as DashboardDto);
        return (await dashboardService.scheduleWidgets('mine', asha)).widgets;
    };

    it('carries the time, the people and the rows of a dashlet', async () => {
        const followUps = widget('a', '', { source: { kind: 'standard', reportId: 'follow-ups-due' }, title: 'Tomorrow', period: { preset: 'tomorrow' }, people: { kind: 'me' } });
        const leads = own('b', ['name'], { rows: 40, periodField: 'createdAt' });
        const [first, second] = await widgetsOf([followUps, leads]);
        assert.equal(first.title, 'Tomorrow');
        assert.equal(first.report?.module, 'activities');
        assert.deepEqual(first.filters, { people: { kind: 'me' }, period: { preset: 'tomorrow' }, ownPeriod: true, followsPeriod: true, periodField: null });
        // Without a time and people of its own it shows everything the reader can see, whatever the page was narrowed to.
        assert.deepEqual([second.title, second.rows, second.report?.name], ['Leads', 40, 'Leads']);
        assert.deepEqual(second.filters, { people: { kind: 'everyone' }, period: { preset: 'all' }, ownPeriod: false, followsPeriod: true, periodField: 'createdAt' });
    });

    it('leaves out what draws itself, and says so of what the owner can’t open', async () => {
        const [only, ...rest] = await widgetsOf([
            widget('a', '', { source: { kind: 'builtin', widgetKey: 'today-queue' } }),
            widget('b', '', { source: { kind: 'standard', reportId: 'tickets-by-status' }, title: 'Tickets' }),
        ]);
        assert.deepEqual([only.title, only.report, rest.length], ['Tickets', null, 0]);
    });

    it('is no built-in tab', async () => {
        await assert.rejects(dashboardService.scheduleWidgets('today', asha), (err: unknown) => (err as { statusCode?: number }).statusCode === 404);
    });
});

/** Widget library (Jira CRM-594): built-in widgets beside the report widgets, and who may use them. */
describe('widget library', () => {
    afterEach(() => setSnapshotForTests(null));

    const builtIn = (id: string, widgetKey: string) => ({ id, source: { kind: 'builtin', widgetKey }, view: 'list', title: null, size: 'small' });
    const ROLES = [
        { name: 'Sales', adminPanel: false, permissions: { leads: { view: 'own' }, contracts: { view: 'all' } } },
        { name: 'Support', adminPanel: false, permissions: { tickets: { view: 'group' } } },
        { name: 'Nobody', adminPanel: false, permissions: { leads: { view: 'none', create: 'all' } } },
        { name: 'Off', adminPanel: false, permissions: {} },
        { name: 'Lead', adminPanel: false, permissions: { opportunities: { view: 'all' }, activities: { view: 'group' } } },
        { name: 'Monitor', adminPanel: true, adminAreas: ['monitoring'], permissions: {} },
        { name: 'People', adminPanel: true, adminAreas: ['users'], permissions: {} },
        { name: 'Boss', adminPanel: true, permissions: {} },
    ];
    const keysFor = (role: string, approvals: boolean) => builtInWidgetsFor({ role }, { approvals }).map((w) => w.key);

    it('saves a built-in widget by its key and refuses a key the library does not have', () => {
        assert.equal(widgetsSchema.safeParse([builtIn('a', 'today-schedule'), widget('b')]).success, true);
        assert.equal(refusal(widgetsSchema.safeParse([builtIn('a', 'made-up')])), 'This dashlet is not in the library.');
        assert.equal(widgetsSchema.safeParse([{ ...builtIn('a', 'today-schedule'), source: { kind: 'builtin', reportId: 'r1' } }]).success, false);
    });

    it('lists every key once, with a default width a widget can have', () => {
        assert.deepEqual(BUILT_IN_WIDGETS.map((w) => w.key).sort(), [...BUILT_IN_WIDGET_KEYS].sort());
        assert.equal(new Set(BUILT_IN_WIDGET_KEYS).size, BUILT_IN_WIDGET_KEYS.length);
        for (const w of BUILT_IN_WIDGETS) assert.ok(WIDGET_SIZES.includes(w.defaultSize), `${w.key} has an unknown width`);
    });

    it('takes the two-thirds width', () => {
        assert.equal(widgetSchema.parse({ ...widget('a'), size: 'wide' }).size, 'wide');
        assert.equal(widgetSchema.safeParse({ ...widget('a'), size: 'huge' }).success, false);
    });

    it('offers a widget only to roles that list its module, and approvals only while they are on', () => {
        setSnapshotForTests(ROLES);
        // Everybody has a day, whatever their role lists: they can be invited to a meeting.
        const day = ['today-tiles', 'today-queue', 'next-up', 'week-ahead'];
        const agenda = [...day, 'my-goals', 'today-schedule', 'overdue-work'];
        const sales = [
            ...['my-renewals', 'needs-attention', 'recently-opened', 'monthly-goals', 'sales-trend', 'sales-sources', 'sales-people', 'sales-categories', 'lead-sources'],
            ...['renewal-tiles', 'contract-renewals', 'renewal-calendar', 'renewal-people'],
        ];
        assert.deepEqual(keysFor('Sales', true), [...agenda, 'approvals-waiting', ...sales]);
        assert.deepEqual(keysFor('Sales', false), [...agenda, ...sales]);
        assert.deepEqual(keysFor('Support', false), [
            ...day,
            ...['my-tickets', 'needs-attention', 'recently-opened', 'ticket-tiles', 'ticket-queue', 'ticket-load', 'ticket-trend', 'ticket-topics', 'team-tiles', 'team-table', 'team-workload'],
        ]);
        // No list, but leads still open on their page (View none, Create all): the records opened last are theirs to see.
        assert.deepEqual(keysFor('Nobody', false), [...day, 'recently-opened']);
        assert.deepEqual(keysFor('Off', false), day);
    });

    it('offers the team widgets to roles that see other people’s records in a module the board reads (CRM-598)', () => {
        setSnapshotForTests(ROLES);
        // Sales sees only their own leads: nobody to put beside them. Contracts are in neither board.
        assert.equal(keysFor('Sales', false).some((key) => key.startsWith('team-')), false);
        assert.deepEqual(keysFor('Support', false).filter((key) => key.startsWith('team-')), ['team-tiles', 'team-table', 'team-workload']);
        assert.deepEqual(keysFor('Lead', false).filter((key) => key.startsWith('team-')), ['team-tiles', 'team-table', 'team-leaderboard', 'team-workload']);
    });

    it('offers the pipeline to roles that list opportunities (CRM-599)', () => {
        setSnapshotForTests(ROLES);
        assert.equal(keysFor('Lead', false).includes('sales-pipeline'), true);
        assert.equal(keysFor('Sales', false).includes('sales-pipeline'), false);
    });

    it('offers won and billed with opportunities, and Needs attention to a role one of its kinds is for (CRM-670)', () => {
        setSnapshotForTests(ROLES);
        assert.equal(keysFor('Lead', false).includes('won-and-billed'), true);
        assert.equal(keysFor('Sales', false).includes('won-and-billed'), false);
        assert.equal(keysFor('Off', false).includes('needs-attention'), false);
        // An approval can wait on anyone while approvals are on.
        assert.equal(keysFor('Off', true).includes('needs-attention'), true);
    });

    it('offers monthly goals to roles that list a module a goal counts (CRM-606)', () => {
        setSnapshotForTests(ROLES);
        assert.equal(keysFor('Sales', false).includes('monthly-goals'), true);
        assert.equal(keysFor('Lead', false).includes('monthly-goals'), true);
        assert.equal(keysFor('Support', false).includes('monthly-goals'), false);
    });

    it('offers the admin widgets to the admins of their area only (CRM-598)', () => {
        setSnapshotForTests(ROLES);
        const adminKeys = (role: string) => keysFor(role, false).filter((key) => key === 'system-health' || key === 'signed-in-now');
        assert.deepEqual(adminKeys('Lead'), []);
        assert.deepEqual(adminKeys('Monitor'), ['system-health']);
        assert.deepEqual(adminKeys('People'), ['signed-in-now']);
        assert.deepEqual(adminKeys('Boss'), ['system-health', 'signed-in-now']);
    });

    it('offers a widget only to a role that opens the tab it is read from', () => {
        setSnapshotForTests(ROLES);
        // Those that stand on a tab are in dashboard.tabs.test.ts; these are offered in the library only.
        const tabOf: Partial<Record<(typeof BUILT_IN_WIDGET_KEYS)[number], string>> = { 'lead-sources': 'sales', 'product-categories': 'sales', 'team-leaderboard': 'team', 'team-workload': 'team' };
        for (const { name } of ROLES) {
            const open = screensFor({ role: name }).map((screen) => screen.key as string);
            for (const key of keysFor(name, true)) assert.ok(!tabOf[key] || open.includes(tabOf[key]), `${name} may add ${key} but doesn't open ${tabOf[key]}`);
        }
    });

    it('resolves a built-in widget for the viewer, and not one they may not use', () => {
        setSnapshotForTests(ROLES);
        const tickets = { kind: 'builtin', widgetKey: 'my-tickets' } as const;
        assert.equal(builtInOf(tickets, { role: 'Support' }, { approvals: false })?.name, 'My open tickets');
        assert.equal(builtInOf(tickets, { role: 'Sales' }, { approvals: false }), null);
        assert.equal(builtInOf({ kind: 'saved', reportId: 'r1' }, { role: 'Support' }, { approvals: false }), null);
    });

    it('checks a built-in widget a change adds, and runs reports only', () => {
        const before = [widget('a', 'r1')];
        const next = [widget('a', 'r1'), widget('b', '', { source: { kind: 'builtin', widgetKey: 'overdue-work' } })];
        assert.deepEqual(
            newWidgets(next, before).map((w) => w.id),
            ['b'],
        );
        assert.equal(widgetRunSchema.safeParse({ source: { kind: 'builtin', widgetKey: 'overdue-work' }, view: 'list' }).success, false);
    });
});
