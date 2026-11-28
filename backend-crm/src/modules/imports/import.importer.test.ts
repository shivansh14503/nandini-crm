import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import { prisma } from '../../config/prisma.js';
import { setSnapshotForTests } from '../roles/roleRegistry.js';
import type { AuthUser } from '../../types/user.types.js';
import { currentImporter } from './import.processor.js';

/** `currentImporter` over a User double on the real Prisma client (restored after each test). */
type UserRow = { username: string; role: string; isActive: boolean } | null;
let real: unknown;
function stubUser(row: UserRow): void {
    real ??= Reflect.get(prisma, 'user');
    Object.defineProperty(prisma, 'user', { value: { findUnique: async () => row }, configurable: true, writable: true });
}

const importer: AuthUser = { id: 9, username: 'ravi', role: 'Importer' };
const role = (name: string, leads: Record<string, string>) => ({ name, adminPanel: false, permissions: { leads } });

describe('currentImporter (queued and running imports read their importer again)', () => {
    afterEach(() => {
        if (real !== undefined) Object.defineProperty(prisma, 'user', { value: real, configurable: true, writable: true });
        real = undefined;
        setSnapshotForTests(null);
    });

    it('goes on with the current username and role while the user may still import', async () => {
        setSnapshotForTests([role('Importer', { view: 'own', create: 'all', import: 'all' }), role('Lead', { view: 'all', create: 'all', import: 'all' })]);
        stubUser({ username: 'Ravi', role: 'Lead', isActive: true });
        assert.deepEqual(await currentImporter('leads', importer), { user: { id: 9, username: 'Ravi', role: 'Lead' } });
    });

    it('stops for a deactivated or deleted user', async () => {
        setSnapshotForTests([role('Importer', { view: 'own', create: 'all', import: 'all' })]);
        stubUser({ username: 'ravi', role: 'Importer', isActive: false });
        assert.match((await currentImporter('leads', importer) as { reason: string }).reason, /no longer active/);
        stubUser(null);
        assert.ok('reason' in (await currentImporter('leads', importer)));
    });

    it("stops when the role lost the module's Import or Create", async () => {
        setSnapshotForTests([role('Importer', { view: 'own', create: 'all', import: 'none' }), role('NoCreate', { view: 'own', create: 'none', import: 'all' })]);
        stubUser({ username: 'ravi', role: 'Importer', isActive: true });
        assert.match((await currentImporter('leads', importer) as { reason: string }).reason, /import Leads/);
        stubUser({ username: 'ravi', role: 'NoCreate', isActive: true });
        assert.match((await currentImporter('leads', importer) as { reason: string }).reason, /create Leads/);
    });
});
