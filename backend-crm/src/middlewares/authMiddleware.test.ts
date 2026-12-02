import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { setSnapshotForTests } from '../modules/roles/roleRegistry.js';
import { HttpError } from '../utils/httpError.js';
import { requireAdmin, requireAdminArea } from './authMiddleware.js';

/** The admin route guards (SEC-10): one admin area per admin page, or any area for the few shared routes. */

const roles = [
    { name: 'HR', adminPanel: true, adminAreas: ['users'], permissions: {} },
    { name: 'Admin', adminPanel: true, permissions: {} },
    { name: 'Sales', adminPanel: false, permissions: {} },
];

/** Runs a middleware for a user with `role` (none = signed out) and returns what it passed to `next`. */
function run(middleware: (req: Request, res: Response, next: (err?: unknown) => void) => void, role?: string): unknown {
    let passed: unknown = 'not called';
    const req = { user: role ? { id: 1, username: 'palak', role } : undefined } as unknown as Request;
    middleware(req, {} as Response, (err?: unknown) => {
        passed = err;
    });
    return passed;
}

const status = (outcome: unknown) => (outcome instanceof HttpError ? outcome.statusCode : outcome);

describe('requireAdminArea', () => {
    afterEach(() => setSnapshotForTests(null));

    it('lets in roles holding the area, and full admins', () => {
        setSnapshotForTests(roles);
        assert.equal(run(requireAdminArea('users'), 'HR'), undefined);
        assert.equal(run(requireAdminArea('monitoring'), 'Admin'), undefined);
        assert.equal(run(requireAdminArea('company'), 'Super Admin'), undefined);
    });

    it('refuses other areas with 403, and lets in a holder of any of several areas', () => {
        setSnapshotForTests(roles);
        const refused = run(requireAdminArea('company'), 'HR');
        assert.equal(status(refused), 403);
        assert.equal((refused as HttpError).message, "You don't have access to this part of Admin.");
        assert.equal(status(run(requireAdminArea('company'), 'Sales')), 403);
        assert.equal(run(requireAdminArea('customization', 'users'), 'HR'), undefined);
    });

    it('answers 401 without a signed-in user', () => {
        assert.equal(status(run(requireAdminArea('users'))), 401);
    });
});

describe('requireAdmin (any admin area)', () => {
    afterEach(() => setSnapshotForTests(null));

    it('lets in any role holding at least one area', () => {
        setSnapshotForTests(roles);
        assert.equal(run(requireAdmin, 'HR'), undefined);
        assert.equal(run(requireAdmin, 'Admin'), undefined);
        assert.equal(status(run(requireAdmin, 'Sales')), 403);
    });
});
