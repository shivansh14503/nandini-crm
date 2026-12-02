/**
 * Reading a Redis session row (`session:{userId}:{jti}` → JSON `{ ip?, userAgent?, createdAt, lastSeenAt?, endsAt?,
 * idleMinutes?, impersonatorId?, impersonatorUsername?, impersonatorJti? }`) back into a record. Rows written before the
 * session rules (SEC-02) have only the first three; only "Sign in as" sessions (SEC-11c) have the impersonator fields.
 * Pure (no Redis here) so it can be unit tested; session.service.ts does the SCAN / GET / PTTL.
 */

/** Redis key of one tracked session. */
export const sessionKey = (userId: number, jti: string) => `session:${userId}:${jti}`;

/** SCAN pattern matching every session of a user. */
export const sessionKeyPattern = (userId: number) => `session:${userId}:*`;

/** SCAN pattern matching every session of everyone (Admin › Sessions › Who's signed in). */
export const ALL_SESSIONS_PATTERN = 'session:*';

/** The user id in a session key, or null when the key isn't one. */
export function userIdOfSessionKey(key: string): number | null {
    const match = /^session:([1-9][0-9]{0,9}):./.exec(key);
    return match ? Number(match[1]) : null;
}

/** What a session row stores (JSON). */
export interface StoredSession {
    ip?: string;
    userAgent?: string;
    /** ISO sign-in time. */
    createdAt: string;
    /** ISO time of the last request (refreshed at most once a minute). */
    lastSeenAt?: string;
    /** ISO time the session ends however active (the longest session; the token expires then too). */
    endsAt?: string;
    /** Idle timeout of the session's rules at sign-in; 0 = none. */
    idleMinutes?: number;
    /** "Sign in as" (SEC-11c): the admin who opened this session as the user, and the admin's own session. */
    impersonatorId?: number;
    impersonatorUsername?: string;
    impersonatorJti?: string;
}

/** One tracked session as stored, with its expiry. */
export interface SessionRecord {
    /** The JWT id (last part of the key). */
    jti: string;
    ip: string | null;
    userAgent: string | null;
    /** ISO time of the sign-in, null when the row doesn't say. */
    createdAt: string | null;
    /** ISO time the session (and its JWT) expires, null when the key has no expiry. */
    expiresAt: string | null;
    /** ISO time of the last request seen (to the minute), null for rows from before it was kept. */
    lastSeenAt: string | null;
    /** ISO time the session ends however active, null for rows from before it was kept. */
    endsAt: string | null;
    /** Idle timeout in minutes (0 = none). */
    idleMinutes: number;
    /**
     * Set only on a "Sign in as" session (SEC-11c): the admin who opened it as the user (id, username) and the admin's
     * own session. Such a session never counts towards the user's session limit.
     */
    impersonatorId?: number;
    impersonatorUsername?: string;
    impersonatorJti?: string;
}

/** Whether a session counts towards its user's session limit: an admin's "Sign in as" session never does (SEC-11c). */
export const countsTowardSessionLimit = (record: Pick<SessionRecord, 'impersonatorId'>): boolean => record.impersonatorId === undefined;

/** Longest User-Agent kept (matches AuditLog.userAgent); longer ones are cut. */
const MAX_USER_AGENT = 400;

const textOrNull = (value: unknown, max = 100): string | null => (typeof value === 'string' && value.trim() ? value.trim().slice(0, max) : null);

function isoOrNull(value: unknown): string | null {
    if (typeof value !== 'string') return null;
    const time = Date.parse(value);
    return Number.isNaN(time) ? null : new Date(time).toISOString();
}

/**
 * The record behind one session key, or null when the key is gone (expired or revoked between SCAN and GET:
 * `value` null or `ttlMs` -2). A value that isn't the expected JSON still counts as a session (it authenticates),
 * just with no details. `ttlMs` is the key's PTTL: -1 = no expiry.
 */
export function parseSessionRecord(key: string, value: string | null, ttlMs: number, now: Date = new Date()): SessionRecord | null {
    if (value === null || ttlMs === -2) return null;
    const jti = key.split(':').slice(2).join(':');
    if (!jti) return null;

    let stored: Record<string, unknown> = {};
    try {
        const parsed: unknown = JSON.parse(value);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) stored = parsed as Record<string, unknown>;
    } catch {
        // Not JSON: keep the session, without details.
    }

    const record: SessionRecord = {
        jti,
        ip: textOrNull(stored.ip, 64),
        userAgent: textOrNull(stored.userAgent, MAX_USER_AGENT),
        createdAt: isoOrNull(stored.createdAt),
        expiresAt: ttlMs > 0 ? new Date(now.getTime() + ttlMs).toISOString() : null,
        lastSeenAt: isoOrNull(stored.lastSeenAt),
        endsAt: isoOrNull(stored.endsAt),
        idleMinutes: typeof stored.idleMinutes === 'number' && Number.isInteger(stored.idleMinutes) && stored.idleMinutes > 0 ? stored.idleMinutes : 0,
    };
    const impersonatorId = stored.impersonatorId;
    if (typeof impersonatorId === 'number' && Number.isInteger(impersonatorId) && impersonatorId > 0) {
        record.impersonatorId = impersonatorId;
        record.impersonatorUsername = textOrNull(stored.impersonatorUsername, 50) ?? `#${impersonatorId}`;
        const impersonatorJti = textOrNull(stored.impersonatorJti, 100);
        if (impersonatorJti) record.impersonatorJti = impersonatorJti;
    }
    return record;
}
