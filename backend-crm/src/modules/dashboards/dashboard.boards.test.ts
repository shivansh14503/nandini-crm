import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { settingsService } from '../settings/settings.service.js';
import { parseWidgets, PLAIN_WIDGET, widgetSchema, type Widget } from './dashboard.definition.js';
import { dashboardService, type DashboardDto } from './dashboard.service.js';
import { TAB_WIDGETS } from './dashboard.tabs.js';

/** A person's own version of what is built in (dashlets, 2026-12-23): saved, reset, refused, and saved twice at the same moment. */

const asha: AuthUser = { id: 3, username: 'asha', role: 'Sales' };
const ravi: AuthUser = { id: 4, username: 'ravi', role: 'Sales' };
const root: AuthUser = { id: 1, username: 'root', role: 'Admin' };
/** Sales is role 5: it opens Today and Sales, and leads are its own only. */
const ROLES = [
    { name: 'Sales', adminPanel: false, permissions: { leads: { view: 'own' } } },
    { name: 'Admin', adminPanel: true, permissions: {} },
];

interface BoardRow {
    id: string;
    name: string;
    scope: string;
    owner: string;
    description: null;
    roleIdsJson: string | null;
    widgetsJson: string;
    defaultPeriod: null;
    createdAt: Date;
    updatedAt: Date;
}
interface LayoutRow {
    dashboardId: string;
    owner: string;
    widgetsJson: string;
    updatedAt: Date;
}
type LayoutKey = { dashboardId_owner: { dashboardId: string; owner: string } };

let boards: BoardRow[];
let layouts: LayoutRow[];
/** How many of the next new rows another request makes first. */
let meets: number;
const real = new Map<string, unknown>();

function stub(name: string, fake: unknown): void {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}

const board = (row: Partial<BoardRow> & Pick<BoardRow, 'id' | 'scope'>): BoardRow => ({ name: row.id, owner: 'root', description: null, roleIdsJson: null, widgetsJson: '[]', defaultPeriod: null, createdAt: new Date(0), updatedAt: new Date(0), ...row });

/** Makes a new row, unless `theirs` is made at the same moment: then it is refused as the database refuses it. */
function insert<T>(rows: T[], row: T, theirs: T): void {
    if (meets === 0) {
        rows.push(row);
        return;
    }
    meets -= 1;
    rows.push(theirs);
    throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
}

beforeEach(() => {
    boards = [];
    layouts = [];
    meets = 0;
    setSnapshotForTests(ROLES);
    mock.method(settingsService, 'read', async () => ({ enabled: false }));
    const layoutOf = ({ dashboardId_owner: key }: LayoutKey) => layouts.find((row) => row.dashboardId === key.dashboardId && row.owner === key.owner) ?? null;
    stub('role', { findUnique: async () => ({ id: 5 }) });
    stub('userPreference', { findUnique: async () => null });
    stub('user', { findFirst: async () => null });
    stub('dashboard', {
        findMany: async () => boards,
        findUnique: async ({ where }: { where: { id: string } }) => boards.find((row) => row.id === where.id) ?? null,
        upsert: async ({ where, create }: { where: { id: string }; create: Pick<BoardRow, 'id' | 'scope'> }) => {
            if (!boards.some((row) => row.id === where.id)) insert(boards, board(create), board(create));
        },
        updateMany: async ({ where, data }: { where: { id: string }; data: Partial<BoardRow> }) => {
            const row = boards.find(({ id }) => id === where.id);
            if (row) Object.assign(row, data);
            return { count: Number(row !== undefined) };
        },
    });
    stub('dashboardPersonalLayout', {
        findMany: async ({ where }: { where: { owner: string; dashboardId: { in: string[] } } }) => layouts.filter((row) => row.owner === where.owner && where.dashboardId.in.includes(row.dashboardId)),
        findUnique: async ({ where }: { where: LayoutKey }) => layoutOf(where),
        create: async ({ data }: { data: LayoutRow }) => insert(layouts, data, { ...data, widgetsJson: '[]', updatedAt: new Date(1) }),
        updateMany: async ({ where: { updatedAt, ...key }, data }: { where: Omit<LayoutRow, 'widgetsJson' | 'updatedAt'> & { updatedAt?: { gte: Date; lt: Date } }; data: Partial<LayoutRow> }) => {
            const row = layoutOf({ dashboardId_owner: key });
            if (!row || (updatedAt && !(row.updatedAt >= updatedAt.gte && row.updatedAt < updatedAt.lt))) return { count: 0 };
            Object.assign(row, data);
            return { count: 1 };
        },
        deleteMany: async ({ where }: { where: { dashboardId: string; owner: string } }) => {
            layouts = layouts.filter((row) => !(row.dashboardId === where.dashboardId && row.owner === where.owner));
        },
    });
});

afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
    mock.restoreAll();
    setSnapshotForTests(null);
});

const builtIn = (id: string, widgetKey: 'today-tiles' | 'today-queue' | 'team-table' | 'deals-to-push', extra: Partial<Widget> = {}): Widget => ({ ...PLAIN_WIDGET, id, source: { kind: 'builtin', widgetKey }, view: 'list', ...extra });
const tomorrow = builtIn('mine', 'today-queue', { title: 'Tomorrow', period: { preset: 'tomorrow' } });
const ids = ({ widgets }: DashboardDto) => widgets.map(({ id }) => id);
const refusedWith = (status: number) => (err: unknown) => err instanceof HttpError && err.statusCode === status;

describe('a person’s own version of a built-in tab', () => {
    it('is what they see from then on, and nobody else', async () => {
        const saved = await dashboardService.savePersonal('today', { widgets: [tomorrow] }, asha);
        assert.deepEqual([saved.id, saved.scope, saved.name, saved.personalized, saved.canEdit, saved.tab], ['today', 'screen', 'Today', true, false, true]);
        assert.deepEqual([saved.widgets[0].title, saved.widgets[0].period, saved.widgets[0].builtin?.key], ['Tomorrow', { preset: 'tomorrow' }, 'today-queue']);
        assert.deepEqual((await dashboardService.list(asha)).boards.find(({ id }) => id === 'today'), saved);
        const his = await dashboardService.get('today', ravi);
        assert.deepEqual([his.personalized, ids(his)], [false, TAB_WIDGETS.today.map(({ id }) => id)]);
        // Its row is no saved dashboard, whoever looks.
        for (const user of [asha, root]) assert.deepEqual((await dashboardService.list(user)).dashboards.map(({ id }) => id), ['starter']);
    });

    it('goes with a reset, which makes nothing where nothing was changed', async () => {
        await dashboardService.savePersonal('sales', { widgets: [] }, asha);
        const reset = await dashboardService.resetPersonal('sales', asha);
        assert.deepEqual([reset.personalized, ids(reset)], [false, TAB_WIDGETS.sales.map(({ id }) => id)]);
        await dashboardService.resetPersonal('today', asha);
        assert.deepEqual(boards.map(({ id, scope, owner }) => [id, scope, owner]), [['sales', 'screen', '']]);
    });

    it('holds although another request made the tab’s row at the same moment', async () => {
        meets = 1;
        const saved = await dashboardService.savePersonal('today', { widgets: [tomorrow] }, asha);
        assert.deepEqual(ids(saved), ['mine']);
        assert.deepEqual([meets, boards.length, layouts.length], [0, 1, 1]);
    });

    it('is not written over by another window that hasn’t seen it', async () => {
        const start = await dashboardService.get('today', asha);
        assert.equal(start.layoutAt, null);
        const first = await dashboardService.savePersonal('today', { widgets: [tomorrow], layoutAt: start.layoutAt }, asha);
        assert.equal(first.layoutAt, layouts[0].updatedAt.toISOString());
        // The other window still shows the tab as everybody has it, or as it was one change ago.
        await assert.rejects(dashboardService.savePersonal('today', { widgets: [], layoutAt: start.layoutAt }, asha), refusedWith(409));
        layouts[0].updatedAt = new Date(5_000);
        await assert.rejects(dashboardService.savePersonal('today', { widgets: [], layoutAt: first.layoutAt }, asha), refusedWith(409));
        assert.deepEqual(ids(await dashboardService.get('today', asha)), ['mine']);
        await dashboardService.savePersonal('today', { widgets: [], layoutAt: new Date(5_000).toISOString() }, asha);
        assert.deepEqual(ids(await dashboardService.get('today', asha)), []);
        // Reset in the other window: what this one had is gone.
        await dashboardService.resetPersonal('today', asha);
        await assert.rejects(dashboardService.savePersonal('today', { widgets: [tomorrow], layoutAt: new Date(5_000).toISOString() }, asha), refusedWith(409));
        // Both of them make the first one at the same moment.
        meets = 1;
        await assert.rejects(dashboardService.savePersonal('today', { widgets: [tomorrow], layoutAt: null }, asha), refusedWith(409));
    });

    it('is refused for a tab the role doesn’t open, and with what the role doesn’t show', async () => {
        await assert.rejects(dashboardService.savePersonal('support', { widgets: [] }, asha), refusedWith(404));
        await assert.rejects(dashboardService.resetPersonal('team', asha), refusedWith(404));
        await assert.rejects(dashboardService.get('support', asha), refusedWith(404));
        await assert.rejects(dashboardService.savePersonal('today', { widgets: [builtIn('t', 'team-table')] }, asha), refusedWith(400));
        await assert.rejects(dashboardService.savePersonal('today', { widgets: [{ ...tomorrow, people: { kind: 'user', username: 'ravi' } }] }, asha), (err: unknown) => refusedWith(403)(err) && /“Tomorrow”/.test((err as Error).message));
        // Nobody changes or deletes a tab for everybody, not even once somebody has a version of it.
        await dashboardService.savePersonal('today', { widgets: [] }, asha);
        await assert.rejects(dashboardService.remove('today', root), refusedWith(404));
        await assert.rejects(dashboardService.update('today', { name: 'Mine', updatedAt: new Date(0).toISOString() }, root), refusedWith(404));
        assert.deepEqual([boards.length, layouts.length], [1, 1]);
    });

    it('keeps a dashlet that isn’t open any more, as long as it isn’t changed', async () => {
        const closed = builtIn('t', 'team-table');
        boards = [board({ id: 'today', scope: 'screen', owner: '' })];
        layouts = [{ dashboardId: 'today', owner: 'asha', widgetsJson: JSON.stringify([closed, tomorrow]), updatedAt: new Date(0) }];
        const moved = await dashboardService.savePersonal('today', { widgets: [tomorrow, { ...closed, size: 'large' }] }, asha);
        assert.deepEqual(moved.widgets.map(({ id, builtin }) => [id, builtin !== null]), [['mine', true], ['t', false]]);
    });
});

describe('a role dashboard as one of its people has it', () => {
    beforeEach(() => {
        const widgets = [builtIn('tiles', 'today-tiles', { locked: true }), builtIn('queue', 'today-queue')];
        boards = [board({ id: 'floor', scope: 'role', roleIdsJson: '[5]', widgetsJson: JSON.stringify(widgets) })];
    });

    it('keeps its locked dashlets, and is the dashboard itself for who may change it', async () => {
        const mine = await dashboardService.savePersonal('floor', { widgets: [tomorrow] }, asha);
        assert.deepEqual([ids(mine), mine.personalized, mine.widgets[0].locked], [['tiles', 'mine'], true, true]);
        await assert.rejects(dashboardService.savePersonal('floor', { widgets: [] }, root), refusedWith(400));
        // The dashboard has a row of its own: nothing is made for it.
        assert.equal(boards.length, 1);
    });
});

/** Conditions can name customers. Neither Asha's role nor the admin's lists opportunities. */
describe('a dashlet its viewer can’t open', () => {
    const conditions = { match: 'all' as const, conditions: [{ field: 'organizationName', op: 'contains' as const, value: 'Saumyak' }] };
    const closed = [
        widgetSchema.parse({ id: 'own', view: 'list', source: { kind: 'own', module: 'opportunities', definition: { kind: 'table', columns: ['organizationName'], conditions } } }),
        builtIn('push', 'deals-to-push', { options: { parts: ['quiet'], measure: null, conditions: { opportunities: conditions }, columns: {} } }),
    ];
    const says = (answer: unknown) => /Saumyak/.test(JSON.stringify(answer));
    /** The board as the page sends it back once its first dashlet was moved to the end. */
    const moved = ({ widgets: [first, ...rest] }: DashboardDto) => JSON.parse(JSON.stringify([...rest, first]));

    it('comes without what was set on it, and keeps it when they save the board', async () => {
        boards = [board({ id: 'today', scope: 'screen', owner: '' })];
        layouts = [{ dashboardId: 'today', owner: 'asha', widgetsJson: JSON.stringify([...closed, tomorrow]), updatedAt: new Date(0) }];
        const mine = await dashboardService.get('today', asha);
        assert.deepEqual([ids(mine), says(mine), says(await dashboardService.list(asha))], [['own', 'push', 'mine'], false, false]);
        const saved = await dashboardService.savePersonal('today', { widgets: moved(mine), layoutAt: mine.layoutAt }, asha);
        assert.equal(says(saved), false);
        assert.deepEqual(parseWidgets(layouts[0].widgetsJson), [closed[1], tomorrow, closed[0]]);
    });

    it('stays as it was made on a role dashboard, for one of its people and for everybody', async () => {
        boards = [board({ id: 'floor', scope: 'role', roleIdsJson: '[5]', widgetsJson: JSON.stringify(closed) })];
        const [hers, everybodys] = [await dashboardService.get('floor', asha), await dashboardService.get('floor', root)];
        assert.deepEqual([says(hers), says(everybodys)], [false, false]);
        await dashboardService.savePersonal('floor', { widgets: moved(hers), layoutAt: null }, asha);
        await dashboardService.update('floor', { widgets: moved(everybodys), updatedAt: everybodys.updatedAt }, root);
        for (const { widgetsJson } of [layouts[0], boards[0]]) assert.deepEqual(parseWidgets(widgetsJson), [closed[1], closed[0]]);
    });
});
