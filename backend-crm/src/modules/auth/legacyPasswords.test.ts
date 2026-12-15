import assert from 'node:assert/strict';
import { afterEach, describe, it } from 'node:test';
import bcrypt from 'bcrypt';
import { prisma } from '../../config/prisma.js';
import { verifyPassword } from './auth.service.js';
import { hashLegacyPasswords } from './legacyPasswords.js';

/** Code review S10: plain-text passwords are hashed at start-up and never compared as text. */
const real = new Map<string, unknown>();
function stub(name: string, fake: unknown) {
    const client = prisma as unknown as Record<string, unknown>;
    if (!real.has(name)) real.set(name, client[name]);
    Object.defineProperty(client, name, { value: fake, configurable: true, writable: true });
}
afterEach(() => {
    for (const [name, value] of real) Object.defineProperty(prisma, name, { value, configurable: true, writable: true });
    real.clear();
});

const notBcrypt = (rows: { passwordHash: string }[]) => rows.filter((r) => !r.passwordHash.startsWith('$2'));

describe('legacy plain-text passwords', () => {
    it('hashes every plain-text password so the same password still signs in', async () => {
        const bcryptRow = { id: 1, passwordHash: await bcrypt.hash('Already1', 4) };
        const users = [bcryptRow, { id: 2, passwordHash: 'oldsecret' }, { id: 3, passwordHash: 'changed-meanwhile' }];
        const history = [{ id: 9, passwordHash: 'olderone' }];
        stub('user', {
            findMany: async () => notBcrypt(users).map((r) => ({ ...r })),
            updateMany: async ({ where, data }: { where: { id: number; passwordHash: string }; data: { passwordHash: string } }) => {
                const row = users.find((r) => r.id === where.id && r.passwordHash === where.passwordHash);
                // Row 3 was given a new password while the job ran: its old value no longer matches.
                if (!row || row.id === 3) return { count: 0 };
                row.passwordHash = data.passwordHash;
                return { count: 1 };
            },
        });
        stub('passwordHistory', {
            findMany: async () => notBcrypt(history).map((r) => ({ ...r })),
            update: async ({ where, data }: { where: { id: number }; data: { passwordHash: string } }) => {
                Object.assign(history.find((r) => r.id === where.id) ?? {}, data);
                return {};
            },
        });

        assert.deepEqual(await hashLegacyPasswords(), { users: 1, history: 1 });
        const user2 = users[1].passwordHash;
        assert.notEqual(user2, 'oldsecret');
        assert.equal((await verifyPassword('oldsecret', user2)).valid, true);
        assert.equal((await verifyPassword('olderone', history[0].passwordHash)).valid, true);
        assert.equal(users[2].passwordHash, 'changed-meanwhile');
    });

    it('never matches a stored value that is not a bcrypt hash', async () => {
        assert.equal((await verifyPassword('oldsecret', 'oldsecret')).valid, false);
    });
});
