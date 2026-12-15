import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { hashPassword, isBcryptHash } from './auth.service.js';

/**
 * Plain-text passwords from before bcrypt (code review S10). The first CRM stored passwords as text in Users.Password;
 * they used to be re-hashed only at that user's next sign-in, so an account nobody used again kept a readable
 * password in the database and every backup. At start-up every stored value that isn't a bcrypt hash is replaced by
 * the bcrypt hash of that value, so the same password keeps working and no text is left. Password history gets the
 * same treatment. Once nothing is left it costs one quick query per table, so it simply runs at every start.
 *
 * A row changed meanwhile (a password set at the same moment) is left alone: the update matches the old value only.
 */
export async function hashLegacyPasswords(): Promise<{ users: number; history: number }> {
    const notBcrypt = { NOT: { passwordHash: { startsWith: '$2' } } };
    let users = 0;
    for (const row of await prisma.user.findMany({ where: notBcrypt, select: { id: true, passwordHash: true } })) {
        if (isBcryptHash(row.passwordHash)) continue;
        const { count } = await prisma.user.updateMany({
            where: { id: row.id, passwordHash: row.passwordHash },
            data: { passwordHash: await hashPassword(row.passwordHash) },
        });
        users += count;
    }
    let history = 0;
    for (const row of await prisma.passwordHistory.findMany({ where: notBcrypt, select: { id: true, passwordHash: true } })) {
        if (isBcryptHash(row.passwordHash)) continue;
        await prisma.passwordHistory.update({ where: { id: row.id }, data: { passwordHash: await hashPassword(row.passwordHash) } });
        history += 1;
    }
    return { users, history };
}

/** Start-up wrapper: logs what it hashed; a failure is logged and tried again at the next start. */
export async function hashLegacyPasswordsSafely(): Promise<void> {
    try {
        const { users, history } = await hashLegacyPasswords();
        if (users > 0 || history > 0) logger.info({ users, history }, 'Hashed plain-text passwords left from before bcrypt');
    } catch (err) {
        logger.error({ err: (err as Error).message }, 'Could not hash plain-text passwords; those users cannot sign in until it succeeds (retried at the next start)');
    }
}
