import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { isRedisReady, redis } from '../../config/redis.js';
import { sessionTtlMs, shouldTouchSession } from './core/sessionRules.js';
import {
    ALL_SESSIONS_PATTERN,
    parseSessionRecord,
    sessionKey,
    sessionKeyPattern,
    userIdOfSessionKey,
    type SessionRecord,
    type StoredSession,
} from './sessionRecord.js';

export type { SessionRecord } from './sessionRecord.js';

const SCAN_BATCH_SIZE = 200;
/** Most sessions one user's list returns (a user rarely has more than a handful; this only bounds a runaway). */
const MAX_LISTED_SESSIONS = 200;
/** Most sessions Admin › Sessions › Who's signed in lists (the answer says when there were more). */
export const MAX_ALL_SESSIONS = 2000;

/** How a session is opened: its longest life and idle timeout (the session rules at sign-in, SEC-02). */
export interface SessionOptions {
    /** Seconds until the session ends however active (the token lasts as long). Default SESSION_TTL_SECONDS. */
    ttlSeconds?: number;
    /** Minutes without a request after which it ends; 0 = never (default). */
    idleMinutes?: number;
}

/** A session of anyone (Who's signed in). */
export interface UserSessionRecord extends SessionRecord {
    userId: number;
}

export interface SessionMetadata {
    ip?: string;
    userAgent?: string;
    /** "Sign in as" (SEC-11c): the admin who opens the session as the user, and the admin's own session. */
    impersonatorId?: number;
    impersonatorUsername?: string;
    impersonatorJti?: string;
}

/** Every key matching `pattern`, one SCAN batch at a time (never KEYS, so Redis is never blocked). */
async function* keyBatches(pattern: string): AsyncGenerator<string[]> {
    let cursor = '0';
    do {
        const [next, keys] = await redis.scan(cursor, 'MATCH', pattern, 'COUNT', SCAN_BATCH_SIZE);
        cursor = next;
        if (keys.length > 0) yield keys;
    } while (cursor !== '0');
}

/** Every session key of a user. */
const sessionKeyBatches = (userId: number) => keyBatches(sessionKeyPattern(userId));

/** GET + PTTL of `keys` in one round trip, read back into records (keys gone in between are skipped). */
async function readRecords(keys: readonly string[], now: Date): Promise<{ key: string; record: SessionRecord }[]> {
    const pipeline = redis.pipeline();
    for (const key of keys) pipeline.get(key).pttl(key);
    const results = (await pipeline.exec()) ?? [];
    const out: { key: string; record: SessionRecord }[] = [];
    keys.forEach((key, index) => {
        const [getError, value] = results[index * 2] ?? [];
        const [ttlError, ttl] = results[index * 2 + 1] ?? [];
        if (getError || ttlError) return;
        const record = parseSessionRecord(key, typeof value === 'string' ? value : null, Number(ttl), now);
        if (record) out.push({ key, record });
    });
    return out;
}

function parseStored(value: string): StoredSession | null {
    try {
        const parsed: unknown = JSON.parse(value);
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as StoredSession) : null;
    } catch {
        return null;
    }
}

/**
 * Redis-tracked login sessions (`session:{userId}:{jti}`), expiring with the JWT. A session that is
 * tracked but missing from Redis has been revoked (logout, a password change, "Sign out" on My Profile).
 */
export const sessionService = {
    /**
     * Records a new session that ends `ttlSeconds` after sign-in, or after `idleMinutes` without a request; returns false
     * (untracked) when Redis is unavailable.
     */
    async create(userId: number, jti: string, metadata: SessionMetadata, options: SessionOptions = {}): Promise<boolean> {
        if (!isRedisReady()) return false;
        try {
            const now = Date.now();
            const ttlSeconds = options.ttlSeconds ?? ENV.SESSION_TTL_SECONDS;
            const idleMinutes = options.idleMinutes ?? 0;
            const endsAt = now + ttlSeconds * 1000;
            const stored: StoredSession = {
                ...metadata,
                createdAt: new Date(now).toISOString(),
                lastSeenAt: new Date(now).toISOString(),
                endsAt: new Date(endsAt).toISOString(),
                idleMinutes,
            };
            await redis.set(sessionKey(userId, jti), JSON.stringify(stored), 'PX', sessionTtlMs(now, endsAt, idleMinutes));
            return true;
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId }, 'Could not record session; continuing untracked');
            return false;
        }
    },

    /**
     * True if active, false if revoked, expired or idle too long, null when Redis can't be asked (callers then trust the
     * JWT). Also the session's heartbeat: at most once a minute it records the request as "last active" and, under an
     * idle timeout, pushes the expiry back (never past the session's end). The write only updates a key that still
     * exists (XX), so a session signed out meanwhile stays signed out. `touch: false` (a request the app sent on its
     * own while nobody used the page, `X-CRM-Idle`) only checks: it neither counts as activity nor moves the expiry.
     */
    async isActive(userId: number, jti: string, { touch = true }: { touch?: boolean } = {}): Promise<boolean | null> {
        if (!isRedisReady()) return null;
        const key = sessionKey(userId, jti);
        try {
            const [[getError, value] = [], [ttlError, ttl] = []] = (await redis.pipeline().get(key).pttl(key).exec()) ?? [];
            if (getError || ttlError) throw getError ?? ttlError;
            if (typeof value !== 'string' || Number(ttl) === -2) return false;
            const stored = parseStored(value);
            const now = Date.now();
            const idleMinutes = typeof stored?.idleMinutes === 'number' && stored.idleMinutes > 0 ? stored.idleMinutes : 0;
            if (touch && stored && shouldTouchSession(stored.lastSeenAt, idleMinutes, now)) {
                const endsAt = stored.endsAt ? Date.parse(stored.endsAt) : NaN;
                // Rows from before the session rules have no end time: keep their expiry as it is.
                const nextTtl = Number.isNaN(endsAt) ? Number(ttl) : sessionTtlMs(now, endsAt, idleMinutes);
                if (Number.isNaN(endsAt) && nextTtl <= 0) return true; // no expiry at all (-1): leave it
                if (nextTtl <= 0) {
                    await redis.del(key);
                    return false;
                }
                await redis.set(key, JSON.stringify({ ...stored, lastSeenAt: new Date(now).toISOString() }), 'PX', nextTtl, 'XX');
            }
            return true;
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId }, 'Session lookup failed; trusting token');
            return null;
        }
    },

    /**
     * One session's record (sign-in time, end, idle timeout, "Sign in as" admin), without counting as activity. null
     * when the session has ended or Redis can't be asked (callers check `isRedisReady()` first when that matters).
     */
    async get(userId: number, jti: string): Promise<SessionRecord | null> {
        if (!isRedisReady()) return null;
        try {
            const [record] = await readRecords([sessionKey(userId, jti)], new Date());
            return record?.record ?? null;
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId }, 'Session lookup failed');
            return null;
        }
    },

    async revoke(userId: number, jti: string): Promise<void> {
        if (!isRedisReady()) return;
        await redis.del(sessionKey(userId, jti)).catch((err: Error) => {
            logger.warn({ err: err.message, userId }, 'Session revoke failed');
        });
    },

    /**
     * Ends one session of a user ("Sign out" on a row of My Profile › Security). True when it was signed out, false
     * when there was no such session, null when Redis can't be asked.
     */
    async revokeOne(userId: number, jti: string): Promise<boolean | null> {
        if (!isRedisReady()) return null;
        try {
            return (await redis.del(sessionKey(userId, jti))) > 0;
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId }, 'Session revoke failed');
            return null;
        }
    },

    /**
     * Ends every tracked session of a user (Admin › Users: deactivation, a password reset, a role change). Returns how
     * many were ended, or null when Redis can't be asked or failed partway (some may still be signed in).
     */
    async revokeAll(userId: number): Promise<number | null> {
        if (!isRedisReady()) return null;
        let revoked = 0;
        try {
            for await (const keys of sessionKeyBatches(userId)) revoked += await redis.unlink(...keys);
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId, revoked }, 'Revoking all sessions failed');
            return null;
        }
        return revoked;
    },

    /**
     * Ends every tracked session of a user except `keepJti` (the request's own session): after a password change and
     * for "Sign out of all other sessions". Returns how many were ended, or null when Redis can't be asked or failed
     * partway (some sessions may still be signed in, so callers must not report success).
     */
    async revokeAllExcept(userId: number, keepJti: string): Promise<number | null> {
        if (!isRedisReady()) return null;
        const keep = sessionKey(userId, keepJti);
        let revoked = 0;
        try {
            for await (const keys of sessionKeyBatches(userId)) {
                const others = keys.filter((key) => key !== keep);
                if (others.length > 0) revoked += await redis.unlink(...others);
            }
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId, revoked }, 'Revoking other sessions failed');
            return null;
        }
        return revoked;
    },

    /**
     * Every tracked session of a user with its sign-in details and expiry (unsorted), or null when Redis can't be
     * asked. Rows that vanish between SCAN and GET are skipped; a row that isn't valid JSON is listed without details.
     */
    async list(userId: number): Promise<SessionRecord[] | null> {
        if (!isRedisReady()) return null;
        try {
            const records: SessionRecord[] = [];
            const seen = new Set<string>();
            for await (const batch of sessionKeyBatches(userId)) {
                // SCAN may return a key more than once.
                const keys = batch.filter((key) => !seen.has(key) && seen.add(key));
                if (keys.length === 0) continue;
                for (const { record } of await readRecords(keys, new Date())) records.push(record);
                if (records.length >= MAX_LISTED_SESSIONS) break;
            }
            return records.slice(0, MAX_LISTED_SESSIONS);
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId }, 'Listing sessions failed');
            return null;
        }
    },

    /**
     * Every tracked session of everyone (Admin › Sessions › Who's signed in), at most MAX_ALL_SESSIONS (`more` says
     * there were others), or null when Redis can't be asked.
     */
    async listAll(): Promise<{ sessions: UserSessionRecord[]; more: boolean } | null> {
        if (!isRedisReady()) return null;
        try {
            const sessions: UserSessionRecord[] = [];
            const seen = new Set<string>();
            for await (const batch of keyBatches(ALL_SESSIONS_PATTERN)) {
                const keys = batch.filter((key) => userIdOfSessionKey(key) !== null && !seen.has(key) && seen.add(key));
                if (keys.length === 0) continue;
                for (const { key, record } of await readRecords(keys, new Date())) sessions.push({ ...record, userId: userIdOfSessionKey(key)! });
                if (sessions.length > MAX_ALL_SESSIONS) return { sessions: sessions.slice(0, MAX_ALL_SESSIONS), more: true };
            }
            return { sessions, more: false };
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Listing everyone’s sessions failed');
            return null;
        }
    },

    /** Ends the given sessions of a user (the oldest ones at the session limit). Returns how many ended, null on failure. */
    async revokeMany(userId: number, jtis: readonly string[]): Promise<number | null> {
        if (jtis.length === 0) return 0;
        if (!isRedisReady()) return null;
        try {
            return await redis.unlink(...jtis.map((jti) => sessionKey(userId, jti)));
        } catch (err) {
            logger.warn({ err: (err as Error).message, userId }, 'Signing out sessions failed');
            return null;
        }
    },
};
