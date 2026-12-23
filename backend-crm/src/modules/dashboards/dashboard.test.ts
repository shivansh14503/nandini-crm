import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { AuthUser } from '../../types/user.types.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { BUILT_IN_WIDGET_KEYS, BUILT_IN_WIDGETS, builtInWidgetsFor } from './dashboard.builtins.js';
import { parseWidgets, STARTER_DASHBOARD_ID, STARTER_WIDGETS, WIDGET_SIZES, widgetSchema, widgetsSchema, type Widget } from './dashboard.definition.js';
import { builtInOf, dashboardCreateSchema, dashboardUpdateSchema, mayEditDashboard, mayOpenDashboard, newWidgets, resolveHomeId, widgetRunSchema } from './dashboard.service.js';
import { widgetCacheKey } from './dashboard.run.js';
import { defaultPeriodOf } from './dashboard.filters.js';
import { screensFor } from './screens/screen.registry.js';
import { standardReports } from '../reports/report.standard.js';

/** RPT-01 (Jira CRM-322): who sees and changes a dashboard, which one the page opens on, and how widgets read. */

const asha: AuthUser = { id: 1, username: 'asha', role: 'Sales' };
const widget = (id: string, reportId = 'r1', extra: Partial<Widget> = {}): Widget => ({
    id,
    source: { kind: 'saved', reportId },
    view: 'chart',
    title: null,
    size: 'medium',
    followsPeriod: true,
    periodField: null,
    locked: false,
    ...extra,
});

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

    it('starts the starter dashboard on standard reports that exist', () => {
        const ids = new Set(standardReports('2026-12-08').map((r) => r.id));
        for (const w of STARTER_WIDGETS) {
            assert.equal(w.source.kind, 'standard');
            assert.ok(ids.has(w.source.reportId), `${w.source.reportId} is not a standard report`);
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
    });

    it('runs a widget for everyone and all time unless the page says otherwise', () => {
        const run = widgetRunSchema.parse({ source: { kind: 'standard', reportId: 'pipeline-by-stage' }, view: 'number' });
        assert.deepEqual(run.people, { kind: 'everyone' });
        assert.deepEqual(run.period, { preset: 'all' });
        assert.equal(run.followsPeriod, true);
        assert.equal(widgetRunSchema.safeParse({ ...run, people: { kind: 'user' } }).success, false);
        assert.equal(widgetRunSchema.safeParse({ ...run, period: { preset: 'custom', from: '2026-12-01' } }).success, false);
    });

    it('keeps a widget saved before periods following the period, by the automatic date', () => {
        const saved = parseWidgets(JSON.stringify([{ id: 'a', source: { kind: 'saved', reportId: 'r1' }, view: 'number', title: null, size: 'small' }]));
        assert.deepEqual([saved[0].followsPeriod, saved[0].periodField], [true, null]);
        assert.equal(widgetSchema.parse({ ...widget('a'), followsPeriod: false, periodField: ' closeDate ' }).periodField, 'closeDate');
        assert.equal(saved[0].locked, false);
    });

    it('opens a dashboard on a period counted from today only', () => {
        assert.equal(dashboardCreateSchema.parse({ name: 'Sales' }).defaultPeriod, null);
        assert.equal(dashboardCreateSchema.parse({ name: 'Sales', defaultPeriod: 'this_quarter' }).defaultPeriod, 'this_quarter');
        // All time is "no default"; two fixed dates would go stale.
        for (const preset of ['all', 'custom', 'next_year']) assert.equal(dashboardCreateSchema.safeParse({ name: 'Sales', defaultPeriod: preset }).success, false);
        const change = { updatedAt: '2026-12-17T05:00:00.000Z' };
        assert.equal(dashboardUpdateSchema.parse(change).defaultPeriod, undefined);
        assert.equal(dashboardUpdateSchema.parse({ ...change, defaultPeriod: null }).defaultPeriod, null);
        assert.equal(defaultPeriodOf('last_30_days'), 'last_30_days');
        assert.equal(defaultPeriodOf('custom'), null);
        assert.equal(defaultPeriodOf(null), null);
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
        assert.equal(widgetsSchema.safeParse([builtIn('a', 'made-up')]).success, false);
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
        const sales = ['my-renewals', 'needs-attention', 'recently-opened', 'monthly-goals', 'sales-trend', 'lead-sources', 'contract-renewals', 'renewal-calendar'];
        assert.deepEqual(keysFor('Sales', true), ['today-schedule', 'overdue-work', 'approvals-waiting', ...sales]);
        assert.deepEqual(keysFor('Sales', false), ['today-schedule', 'overdue-work', ...sales]);
        assert.deepEqual(keysFor('Support', false), ['my-tickets', 'needs-attention', 'recently-opened', 'ticket-queue', 'ticket-trend', 'ticket-topics', 'team-workload']);
        // No list, but leads still open on their page (View none, Create all): the records opened last are theirs to see.
        assert.deepEqual(keysFor('Nobody', false), ['recently-opened']);
        assert.deepEqual(keysFor('Off', false), []);
    });

    it('offers the team widgets to roles that see other people’s records in a module the board reads (CRM-598)', () => {
        setSnapshotForTests(ROLES);
        // Sales sees only their own leads: nobody to put beside them. Contracts are in neither board.
        assert.equal(keysFor('Sales', false).some((key) => key.startsWith('team-')), false);
        assert.deepEqual(keysFor('Support', false).filter((key) => key.startsWith('team-')), ['team-workload']);
        assert.deepEqual(keysFor('Lead', false).filter((key) => key.startsWith('team-')), ['team-leaderboard', 'team-workload']);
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

    it('offers a widget only to a role that opens the screen it is read from', () => {
        setSnapshotForTests(ROLES);
        const screenOf: Partial<Record<(typeof BUILT_IN_WIDGET_KEYS)[number], string>> = {
            'sales-trend': 'sales',
            'sales-pipeline': 'sales',
            'deals-to-push': 'sales',
            'lead-sources': 'sales',
            'product-categories': 'sales',
            'contract-renewals': 'renewals',
            'renewal-calendar': 'renewals',
            'won-and-billed': 'renewals',
            'ticket-queue': 'support',
            'ticket-trend': 'support',
            'ticket-topics': 'support',
            'team-leaderboard': 'team',
            'team-workload': 'team',
        };
        for (const { name } of ROLES) {
            const open = screensFor({ role: name }).map((screen) => screen.key as string);
            for (const key of keysFor(name, true)) assert.ok(!screenOf[key] || open.includes(screenOf[key]), `${name} may add ${key} but doesn't open ${screenOf[key]}`);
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
        const next = [widget('a', 'r1'), builtIn('b', 'overdue-work') as Widget];
        assert.deepEqual(
            newWidgets(next, before).map((w) => w.id),
            ['b'],
        );
        assert.equal(widgetRunSchema.safeParse({ source: { kind: 'builtin', widgetKey: 'overdue-work' }, view: 'list' }).success, false);
    });
});
