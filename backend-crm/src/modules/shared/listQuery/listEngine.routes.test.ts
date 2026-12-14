import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { setSnapshotForTests } from '../../roles/roleRegistry.js';
import type { AuthUser } from '../../../types/user.types.js';
import type { AccessAction } from '../accessControl.js';
import { registerListQueryRoutes } from './listEngine.js';

type Layer = { route?: { path: string; methods: Record<string, boolean>; stack: { handle: (req: Request, res: Response, next: NextFunction) => unknown }[] } };

/** Fake list queries that note the scope each call asked for. */
function fakeQueries() {
    const calls: { name: string; action: AccessAction | undefined }[] = [];
    const page = { data: [], total: 0, page: 1, limit: 50 };
    const queries = {
        query: async (_body: unknown, _user: AuthUser, action?: AccessAction) => (calls.push({ name: 'query', action }), page),
        summary: async (_body: unknown, _user: AuthUser, action?: AccessAction) => (calls.push({ name: 'summary', action }), {} as never),
        exportRows: async () => ({ data: [], total: 0, truncated: false, limit: 0, limitedBy: null }),
        ids: async () => ({ ids: [], total: 0, truncated: false }),
        count: async () => ({ total: 0 }),
        rows: async () => (calls.push({ name: 'rows', action: undefined }), []),
        resolve: async () => (calls.push({ name: 'resolve', action: undefined }), []),
        canResolve: true,
        hasRecentViews: true,
        lookupRecent: async () => (calls.push({ name: 'recent', action: undefined }), { data: [], total: 0 }),
        picked: async () => ({ recorded: false }),
    };
    return { queries, calls };
}

/** Runs the POST route `path` for `user`: its status (200 or the guard's error status) after the handlers. */
async function post(router: Router, path: string, user: AuthUser): Promise<number> {
    const layer = (router.stack as unknown as Layer[]).find((l) => l.route?.path === path && l.route.methods.post);
    assert.ok(layer?.route, `POST ${path} is mounted`);
    const req = { user, body: {} } as unknown as Request;
    let status = 200;
    const res = { status: () => res, json: () => res, setHeader: () => res } as unknown as Response;
    for (const { handle } of layer.route.stack) {
        let passed = false;
        let failure: unknown;
        await handle(req, res, (err?: unknown) => {
            passed = !err;
            failure = err;
        });
        if (failure) {
            status = (failure as { statusCode?: number }).statusCode ?? 500;
            break;
        }
        if (!passed) break;
    }
    return status;
}

const user = (role: string): AuthUser => ({ id: 1, username: 'palak', role });

describe('list engine routes: record pickers without the list (CRM-494)', () => {
    afterEach(() => setSnapshotForTests([]));

    it('lets a role with View None but Create / Edit use the pickers, never the list', async () => {
        setSnapshotForTests([
            { name: 'Picker', adminPanel: false, permissions: { organizations: { view: 'none', create: 'all', edit: 'own' } } },
        ]);
        const router = Router();
        const { queries, calls } = fakeQueries();
        registerListQueryRoutes(router, 'organizations', queries);
        const u = user('Picker');
        assert.equal(await post(router, '/query', u), 403);
        assert.equal(await post(router, '/summary', u), 403);
        assert.equal(await post(router, '/lookup', u), 200);
        assert.equal(await post(router, '/lookup/summary', u), 200);
        assert.equal(await post(router, '/rows', u), 200);
        assert.equal(await post(router, '/resolve', u), 200);
        assert.equal(await post(router, '/lookup/recent', u), 200);
        assert.equal(await post(router, '/lookup/picked', u), 200);
        // The picker pages and counts run at the scope records open at.
        assert.deepEqual(
            calls.filter((c) => c.name === 'query' || c.name === 'summary'),
            [
                { name: 'query', action: 'view' },
                { name: 'summary', action: 'view' },
            ],
        );
    });

    it('keeps every picker shut when the role has no right on the module', async () => {
        setSnapshotForTests([{ name: 'Off', adminPanel: false, permissions: { organizations: { view: 'none', create: 'none', edit: 'none', delete: 'none' } } }]);
        const router = Router();
        registerListQueryRoutes(router, 'organizations', fakeQueries().queries);
        for (const path of ['/lookup', '/lookup/summary', '/lookup/recent', '/lookup/picked', '/rows', '/resolve']) assert.equal(await post(router, path, user('Off')), 403, path);
    });
});
