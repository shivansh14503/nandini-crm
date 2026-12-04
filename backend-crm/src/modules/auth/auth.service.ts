import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import bcrypt from 'bcrypt';
import { StatusCodes } from 'http-status-codes';
import { prisma } from '../../config/prisma.js';
import { logger } from '../../config/logger.js';
import { loginRateLimit } from '../../middlewares/rateLimiter.js';
import { HttpError } from '../../utils/httpError.js';
import { auditService } from '../../services/audit.service.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { AUTH_ME_SELECT, toAuthMeDto, type AuthMeDto } from '../profile/profile.dto.js';
import { accountLocked, afterFailedLogin, getLockoutPolicy, isLocked, LOCKOUT_CLEARED } from './accountLockout.js';
import { isPasswordExpired, loadPasswordPolicy, passwordPolicyIssue, reusedPasswordMessage } from './passwordPolicy.js';
import { matchesAnyHash, recentPasswordHashes, rememberReplacedPassword } from './passwordHistory.js';
import { loadSessionRules } from './sessionPolicy.js';
import { assertSessionAllowed, openSession } from './sessionStart.js';
import { sessionService, type SessionMetadata } from './session.service.js';
import { tokenService } from './token.service.js';
import { noteFailedSignIn } from '../security-alerts/securityAlert.signals.js';
import type { ChangePasswordInput, LoginInput } from './auth.validator.js';
import type { AuthSession, AuthUser, Impersonator } from '../../types/user.types.js';

const BCRYPT_ROUNDS = 12;
const BCRYPT_HASH_PATTERN = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/;
const INVALID_CREDENTIALS = 'Invalid username or password';

// Compared against when the username doesn't exist, so response time doesn't reveal which usernames are valid.
let dummyHashPromise: Promise<string> | undefined;
const dummyHash = () => (dummyHashPromise ??= bcrypt.hash(randomUUID(), BCRYPT_ROUNDS));

export function hashPassword(plain: string): Promise<string> {
    return bcrypt.hash(plain, BCRYPT_ROUNDS);
}

/** Constant-time comparison for legacy plain-text passwords (hashing first equalizes the lengths). */
function plainTextMatches(candidate: string, stored: string): boolean {
    const a = createHash('sha256').update(candidate).digest();
    const b = createHash('sha256').update(stored).digest();
    return timingSafeEqual(a, b);
}

export const isBcryptHash = (stored: string): boolean => BCRYPT_HASH_PATTERN.test(stored);

/** What password history keeps for a replaced stored value: the hash itself, or a bcrypt hash of a legacy plain-text value. */
export async function historyHashOf(stored: string): Promise<string> {
    return isBcryptHash(stored) ? stored : hashPassword(stored);
}

/**
 * Whether `password` is the current one (`currentHash`) or one of the user's last `historyCount` passwords (SEC-01).
 * `currentHash` null skips it (an Invited user's hash is of a random secret).
 */
export async function isReusedPassword(userId: number, password: string, currentHash: string | null, historyCount: number): Promise<boolean> {
    const hashes = [...(currentHash ? [currentHash] : []), ...(await recentPasswordHashes(userId, historyCount))];
    return matchesAnyHash(password, hashes, verifyPassword);
}

/** Checks a password against the stored value; `needsRehash` flags legacy plain-text rows to migrate to bcrypt. */
export async function verifyPassword(candidate: string, stored: string): Promise<{ valid: boolean; needsRehash: boolean }> {
    if (BCRYPT_HASH_PATTERN.test(stored)) {
        return { valid: await bcrypt.compare(candidate, stored), needsRehash: false };
    }
    const valid = plainTextMatches(candidate, stored);
    return { valid, needsRehash: valid };
}

export interface LoginResult {
    /** The same shape as GET /api/auth/me, so the navbar shows the name and photo right after sign-in. */
    user: AuthMeDto;
    token: string;
    /** How long the token (and so the cookie) lasts: the longest session of the user's session rules (SEC-02). */
    maxAgeMs: number;
}

/**
 * The password was right but has expired (password policy `expiryDays`, SEC-01): no session is opened. The token is a
 * 15-minute set-password link (`/set-password?token=…`) where the user chooses a new password, which signs them in.
 */
export interface PasswordExpiredResult {
    passwordExpired: true;
    setPasswordToken: string;
}

export interface ChangePasswordResult {
    passwordChangedAt: string;
    /**
     * How many of the user's other sessions were signed out, or null when they could not be (Redis unavailable or
     * failing): the password is changed, but the user should sign out other sessions again from My Profile.
     */
    signedOutSessions: number | null;
}

const SESSION_ENDED = 'Your account was not found. Please sign in again.';

const accountInactive = () =>
    new HttpError('This account has been deactivated. Contact your administrator.', StatusCodes.FORBIDDEN, { code: 'ACCOUNT_INACTIVE' });

/**
 * The password typed was right, but the account is still Invited (it never set a password from its link: a user who
 * still had a temporary password when those were retired). Only said after a correct password, like ACCOUNT_INACTIVE.
 */
const invitePending = () =>
    new HttpError(
        'Your account isn’t set up yet. Use the link in your invite email to set your password, or ask your administrator to send a new invite.',
        StatusCodes.FORBIDDEN,
        { code: 'INVITE_PENDING' },
    );

const wrongPassword = () => {
    const message = 'Current password is incorrect.';
    return new HttpError(message, StatusCodes.BAD_REQUEST, { code: 'WRONG_PASSWORD', errors: [{ message, path: ['currentPassword'] }] });
};

/**
 * Counts a wrong password against the account (accountLockout.ts) under the user's row lock, so wrong passwords typed at
 * the same moment are all counted. Returns when the account is locked until if this one locked it (audited once as
 * ACCOUNT_LOCKED), else null. A database failure is logged and doesn't change the answer (the per-address limit still
 * applies).
 */
async function recordWrongPassword(user: { id: number; username: string; role: string }, ip: string | undefined): Promise<Date | null> {
    try {
        const policy = await getLockoutPolicy();
        return await runInTransaction(async (tx) => {
            await acquireLocks(tx, [`user:id:${user.id}`]);
            const now = new Date();
            const state = await tx.user.findUnique({
                where: { id: user.id },
                select: { failedLoginCount: true, lastFailedLoginAt: true, lockedUntil: true },
            });
            if (!state) return null;
            // Locked by a wrong password typed at the same moment: already counted and audited there.
            if (isLocked(state.lockedUntil, now)) return state.lockedUntil;
            const outcome = afterFailedLogin(state, policy, now);
            await tx.user.update({ where: { id: user.id }, data: outcome.next });
            if (!outcome.locked) return null;
            await auditService.record(tx, {
                entityType: 'User',
                entityId: String(user.id),
                action: 'ACCOUNT_LOCKED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: {
                    ip,
                    failedAttempts: outcome.attempts,
                    lockMinutes: policy.lockMinutes,
                    lockedUntil: outcome.next.lockedUntil?.toISOString() ?? null,
                },
            });
            return outcome.next.lockedUntil;
        });
    } catch (err) {
        logger.warn({ err: (err as Error).message, userId: user.id }, 'Could not count a wrong password towards account lockout');
        return null;
    }
}

export const authService = {
    async loginUser(credentials: LoginInput, context: SessionMetadata = {}): Promise<LoginResult | PasswordExpiredResult> {
        const user = await prisma.user.findUnique({ where: { username: credentials.username }, include: { photo: { select: { id: true } } } });

        if (!user) {
            await bcrypt.compare(credentials.password, await dummyHash());
            await loginRateLimit.recordFailure(context.ip);
            // Security alerts (SEC-12) count it per IP, though the audit log leaves unknown usernames out.
            void noteFailedSignIn(context.ip, null);
            throw new HttpError(INVALID_CREDENTIALS, StatusCodes.UNAUTHORIZED, { code: 'INVALID_CREDENTIALS' });
        }

        // Locked after too many wrong passwords (accountLockout.ts): refused without checking the password, so guessing
        // can't go on while it lasts. The dummy compare keeps the answer as slow as a real check.
        const now = new Date();
        if (isLocked(user.lockedUntil, now)) {
            await bcrypt.compare(credentials.password, await dummyHash());
            await loginRateLimit.recordFailure(context.ip);
            void noteFailedSignIn(context.ip, user.username);
            void auditService.enqueue({
                entityType: 'User',
                entityId: String(user.id),
                action: 'LOGIN_FAILED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: { ip: context.ip, reason: 'Account locked' },
            });
            throw accountLocked(user.lockedUntil, now);
        }

        const { valid, needsRehash } = await verifyPassword(credentials.password, user.passwordHash);
        if (!valid) {
            await loginRateLimit.recordFailure(context.ip);
            void noteFailedSignIn(context.ip, user.username);
            // Failures for unknown usernames aren't audited: anyone could flood the log with made-up names.
            void auditService.enqueue({
                entityType: 'User',
                entityId: String(user.id),
                action: 'LOGIN_FAILED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: { ip: context.ip, reason: 'Wrong password' },
            });
            const lockedUntil = await recordWrongPassword(user, context.ip);
            if (lockedUntil) throw accountLocked(lockedUntil);
            throw new HttpError(INVALID_CREDENTIALS, StatusCodes.UNAUTHORIZED, { code: 'INVALID_CREDENTIALS' });
        }

        // Only revealed after a correct password, so it doesn't help username enumeration.
        if (!user.isActive) {
            void auditService.enqueue({
                entityType: 'User',
                entityId: String(user.id),
                action: 'LOGIN_FAILED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: { ip: context.ip, reason: 'Account deactivated' },
            });
            throw accountInactive();
        }

        if (user.invitePending) {
            void auditService.enqueue({
                entityType: 'User',
                entityId: String(user.id),
                action: 'LOGIN_FAILED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: { ip: context.ip, reason: 'Invite not accepted yet' },
            });
            throw invitePending();
        }

        // Expired (SEC-01): only said after a correct password, like the answers above. No session: a 15-minute
        // set-password link instead, where choosing a new password signs the user in.
        const policy = await loadPasswordPolicy();
        if (isPasswordExpired(user.passwordChangedAt ?? user.createdAt, policy.expiryDays, now)) {
            const { inviteService } = await import('./invite.service.js');
            const setPasswordToken = await inviteService.issueExpiredPasswordLink(user.id, user.passwordHash, now);
            // Changed or deactivated while the password was being checked (as the session re-check below).
            if (!setPasswordToken) throw new HttpError(INVALID_CREDENTIALS, StatusCodes.UNAUTHORIZED, { code: 'INVALID_CREDENTIALS' });
            await prisma.user.update({ where: { id: user.id }, data: LOCKOUT_CLEARED });
            await loginRateLimit.reset(context.ip);
            void auditService.enqueue({
                entityType: 'User',
                entityId: String(user.id),
                action: 'LOGIN_FAILED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: { ip: context.ip, reason: 'Password expired: asked to choose a new one', expiryDays: policy.expiryDays },
            });
            return { passwordExpired: true, setPasswordToken };
        }

        // The session limit (SEC-02): a role that refuses new sign-ins at the limit says so here, before anything is written.
        const sessionRules = await loadSessionRules(user.role);
        try {
            await assertSessionAllowed(user.id, sessionRules);
        } catch (err) {
            void auditService.enqueue({
                entityType: 'User',
                entityId: String(user.id),
                action: 'LOGIN_FAILED',
                changedBy: user.username,
                actor: { id: user.id, role: user.role },
                changes: { ip: context.ip, reason: 'Session limit reached', maxSessions: sessionRules.maxSessions },
            });
            throw err;
        }

        const rehashed = needsRehash ? await hashPassword(credentials.password) : null;
        await prisma.user.update({
            where: { id: user.id },
            // A successful sign-in ends the run of wrong passwords.
            data: { lastLoginAt: new Date(), ...LOCKOUT_CLEARED, ...(rehashed ? { passwordHash: rehashed } : {}) },
        });
        if (needsRehash) logger.info({ userId: user.id }, 'Migrated legacy plain-text password to bcrypt');

        await loginRateLimit.reset(context.ip);

        const authUser: AuthUser = { id: user.id, username: user.username, role: user.role };
        const { jti, tracked, ttlSeconds, signedOut } = await openSession(user.id, context, sessionRules);
        // Read again after the session exists: a deactivation or a password set from a link that committed while the
        // password was being checked ran its revokeAll before this session was recorded, so it is caught here instead.
        // One that commits after this read revokes the session itself (its revokeAll runs after its commit).
        const fresh = await prisma.user.findUnique({ where: { id: user.id }, select: { isActive: true, passwordHash: true } });
        if (!fresh || !fresh.isActive || fresh.passwordHash !== (rehashed ?? user.passwordHash)) {
            if (tracked) await sessionService.revoke(user.id, jti);
            if (fresh && !fresh.isActive) throw accountInactive();
            throw new HttpError(INVALID_CREDENTIALS, StatusCodes.UNAUTHORIZED, { code: 'INVALID_CREDENTIALS' });
        }
        void auditService.enqueue({
            entityType: 'User',
            entityId: String(user.id),
            action: 'LOGIN',
            changedBy: user.username,
            actor: { id: user.id, role: user.role, sessionId: jti },
            changes: { ip: context.ip, ...(signedOut ? { signedOutOldest: signedOut } : {}) },
        });

        // The token carries only { id, username, role }; the response user also has the name and photo (as /me).
        return { user: toAuthMeDto(user), token: tokenService.generateToken(authUser, { jti, tracked }, ttlSeconds), maxAgeMs: ttlSeconds * 1000 };
    },

    /**
     * GET /api/auth/me: the signed-in user read from the database (name and photo for the navbar), and the admin behind
     * a "Sign in as" session (`impersonator`, SEC-11c) with their name.
     */
    async me(userId: number, impersonator?: Impersonator): Promise<AuthMeDto> {
        const [row, admin] = await Promise.all([
            prisma.user.findUnique({ where: { id: userId }, select: AUTH_ME_SELECT }),
            impersonator ? prisma.user.findUnique({ where: { id: impersonator.id }, select: { fullName: true } }) : null,
        ]);
        if (!row) throw HttpError.unauthorized(SESSION_ENDED);
        return toAuthMeDto(
            row,
            impersonator ? { id: impersonator.id, username: impersonator.username, name: admin?.fullName?.trim() || impersonator.username } : null,
        );
    },

    /**
     * POST /api/auth/change-password (My Profile › Security). Checks the current password (bcrypt or a legacy plain-text
     * row), the company's password rules and remembered passwords (SEC-01), remembers the replaced hash, revokes the
     * user's outstanding set-password links, stores the new bcrypt hash with `passwordChangedAt`, audits PASSWORD_CHANGE (no
     * password in the entry), then signs out every other session of the user, keeping this one.
     * 403 ACCOUNT_INACTIVE for a deactivated user (nothing is changed).
     */
    async changePassword(user: AuthUser, session: AuthSession, input: ChangePasswordInput): Promise<ChangePasswordResult> {
        const row = await prisma.user.findUnique({
            where: { id: user.id },
            select: { id: true, username: true, isActive: true, passwordHash: true, passwordChangedAt: true },
        });
        if (!row) throw HttpError.unauthorized(SESSION_ENDED);
        // A deactivated user whose session outlived the deactivation (Redis down, an untracked token) must not change it.
        if (!row.isActive) throw accountInactive();

        const { valid } = await verifyPassword(input.currentPassword, row.passwordHash);
        if (!valid) throw wrongPassword();
        const policy = await loadPasswordPolicy();
        const issue =
            passwordPolicyIssue(input.newPassword, { username: row.username, currentPassword: input.currentPassword }, policy) ??
            ((await isReusedPassword(row.id, input.newPassword, null, policy.historyCount)) ? reusedPasswordMessage(policy.historyCount) : null);
        if (issue) {
            throw new HttpError(issue, StatusCodes.BAD_REQUEST, { code: 'WEAK_PASSWORD', errors: [{ message: issue, path: ['newPassword'] }] });
        }

        // Hashed before the transaction: bcrypt takes ~a quarter second and needs no row lock.
        const passwordHash = await hashPassword(input.newPassword);
        const passwordChangedAt = new Date();
        await runInTransaction(async (tx) => {
            // The same per-user lock as profile writes: two concurrent changes from the old password must not both win.
            await acquireLocks(tx, [`user:id:${row.id}`]);
            const current = await tx.user.findUnique({ where: { id: row.id }, select: { isActive: true, passwordHash: true, passwordChangedAt: true } });
            if (!current) throw HttpError.unauthorized(SESSION_ENDED);
            if (!current.isActive) throw accountInactive();
            // Changed since it was checked above (another change, or a legacy row rehashed at sign-in): check again.
            if (current.passwordHash !== row.passwordHash && !(await verifyPassword(input.currentPassword, current.passwordHash)).valid) {
                throw wrongPassword();
            }
            await rememberReplacedPassword(tx, row.id, await historyHashOf(current.passwordHash), passwordChangedAt);
            // Set-password links issued for the old password (a reset, or one handed out at sign-in for an expired
            // password to whoever typed it) must not outlive it.
            await tx.userInvite.updateMany({ where: { userId: row.id, usedAt: null, revokedAt: null }, data: { revokedAt: passwordChangedAt } });
            await tx.user.update({ where: { id: row.id }, data: { passwordHash, passwordChangedAt } });
            await auditService.record(tx, {
                entityType: 'User',
                entityId: String(row.id),
                action: 'PASSWORD_CHANGE',
                changedBy: row.username,
                changes: { passwordChangedAt: { from: current.passwordChangedAt?.toISOString() ?? null, to: passwordChangedAt.toISOString() } },
            });
        });

        // After the commit: a stolen session must not outlive the password it was opened with. The request's own
        // session stays signed in (untracked sessions aren't in Redis, so there is nothing to keep). null tells the
        // user the others could not be signed out, rather than reporting 0 as if there were none.
        const signedOutSessions = await sessionService.revokeAllExcept(row.id, session.jti);
        return { passwordChangedAt: passwordChangedAt.toISOString(), signedOutSessions };
    },

    async logout(user: AuthUser, session: AuthSession): Promise<void> {
        if (session.tracked) await sessionService.revoke(user.id, session.jti);
        void auditService.enqueue({ entityType: 'User', entityId: String(user.id), action: 'LOGOUT', changedBy: user.username });
    },
};
