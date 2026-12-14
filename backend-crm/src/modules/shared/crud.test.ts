import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { Router, type NextFunction, type Request, type Response } from 'express';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import { registerCrudRoutes, type CrudController } from './crud.js';

type Handler = (req: Request, res: Response, next: NextFunction) => unknown;
interface Layer {
    route?: { path: string; methods: Record<string, boolean>; stack: { handle: Handler }[] };
}

/** Runs the route's handlers in order as `role` until one fails or the controller is reached. */
async function call(router: Router, method: string, path: string, role: string, body: unknown = { ids: ['a'] }, params: Record<string, string> = {}): Promise<'reached' | number> {
    const layer = (router.stack as unknown as Layer[]).find((l) => l.route?.path === path && l.route.methods[method]);
    assert.ok(layer?.route, `${method} ${path}`);
    const req = { user: { id: 1, username: 'u', role }, body, params, query: {} } as unknown as Request;
    for (const { handle } of layer.route.stack) {
        let error: unknown;
        let passed = false;
        await handle(req, {} as Response, (err?: unknown) => {
            error = err;
            passed = true;
        });
        if (error) return (error as { statusCode?: number }).statusCode ?? 500;
        if (!passed) return 'reached';
    }
    return 'reached';
}

describe('registerCrudRoutes: bulk delete needs Delete and Bulk action (CRM-490)', () => {
    afterEach(() => setSnapshotForTests(null));
    const reached: Handler = () => undefined;
    const controller = { list: reached, create: reached, getById: reached, update: reached, remove: reached, bulkRemove: reached } as unknown as CrudController;

    it('refuses a role without Bulk action, keeps single delete', async () => {
        setSnapshotForTests([
            { name: 'Bulk', adminPanel: false, permissions: { leads: { view: 'all', delete: 'own', bulk: 'all' } } },
            { name: 'NoBulk', adminPanel: false, permissions: { leads: { view: 'all', delete: 'all', bulk: 'none' } } },
            { name: 'NoDelete', adminPanel: false, permissions: { leads: { view: 'all', delete: 'none', bulk: 'all' } } },
        ]);
        const router = registerCrudRoutes(Router(), controller, 'leads');
        assert.equal(await call(router, 'post', '/bulk-delete', 'Bulk'), 'reached');
        assert.equal(await call(router, 'post', '/bulk-delete', 'NoBulk'), 403);
        assert.equal(await call(router, 'post', '/bulk-delete', 'NoDelete'), 403);
        assert.equal(await call(router, 'delete', '/:id', 'NoBulk', {}, { id: '42' }), 'reached');
    });
});
