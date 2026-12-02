import { prisma, type TransactionClient } from '../../config/prisma.js';
import { PASSWORD_POLICY_LIMITS } from './core/passwordRules.js';

/**
 * Previous passwords (admin plan SEC-01): the hashes of replaced passwords, so a new password can't be one of the last
 * N (`historyCount` of the password policy). The newest PASSWORD_HISTORY_KEEP are kept whatever the setting, so raising
 * it later covers recent passwords too. Hashes only: never a password.
 */

/** Old hashes kept per user: the most the policy can ask for. */
export const PASSWORD_HISTORY_KEEP = PASSWORD_POLICY_LIMITS.historyCount.max;

type Db = Pick<TransactionClient, 'passwordHistory'>;

/**
 * Remembers the hash being replaced and drops the ones beyond PASSWORD_HISTORY_KEEP. Run inside the transaction that
 * stores the new hash, under the user's row lock. Skipped for an Invited user (their hash is of a random secret).
 */
export async function rememberReplacedPassword(db: Db, userId: number, replacedHash: string, now: Date = new Date()): Promise<void> {
    await db.passwordHistory.create({ data: { userId, passwordHash: replacedHash, createdAt: now } });
    const keep = await db.passwordHistory.findMany({ where: { userId }, orderBy: { id: 'desc' }, take: PASSWORD_HISTORY_KEEP, select: { id: true } });
    if (keep.length < PASSWORD_HISTORY_KEEP) return;
    await db.passwordHistory.deleteMany({ where: { userId, id: { lt: keep[keep.length - 1].id } } });
}

/** The user's last `count` replaced hashes, newest first ([] when `count` is 0). */
export async function recentPasswordHashes(userId: number, count: number, db: Pick<typeof prisma, 'passwordHistory'> = prisma): Promise<string[]> {
    if (count <= 0) return [];
    const rows = await db.passwordHistory.findMany({
        where: { userId },
        orderBy: { id: 'desc' },
        take: Math.min(count, PASSWORD_HISTORY_KEEP),
        select: { passwordHash: true },
    });
    return rows.map((r) => r.passwordHash);
}

/**
 * Whether `password` matches any of `hashes` (the current hash and the remembered ones). Checked in parallel: bcrypt
 * runs on the libuv pool, so 13 hashes take about as long as a few.
 */
export async function matchesAnyHash(password: string, hashes: readonly string[], verify: (password: string, hash: string) => Promise<{ valid: boolean }>): Promise<boolean> {
    if (hashes.length === 0) return false;
    const results = await Promise.all(hashes.map((hash) => verify(password, hash).catch(() => ({ valid: false }))));
    return results.some((r) => r.valid);
}
