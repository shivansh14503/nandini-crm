/**
 * Session rules (admin plan SEC-02, docs/system-design.md › Sessions and concurrent sign-in): how many sessions a person
 * may have at once, what happens at the limit, the idle timeout and the longest session, for everyone and per role
 * (Admin › Sessions › Session rules). Pure and dependency-free; the frontend gets an exact copy
 * (frontend-crm/src/lib/auth-rules, `npm run sync:auth-rules`).
 */

/** What a new sign-in does when the person already has the most sessions allowed. */
export const AT_LIMIT_ACTIONS = ['signOutOldest', 'refuse'] as const;
export type AtLimitAction = (typeof AT_LIMIT_ACTIONS)[number];

export const AT_LIMIT_LABELS: Readonly<Record<AtLimitAction, string>> = {
    signOutOldest: 'Sign out the oldest session',
    refuse: 'Refuse the new sign-in',
};

/** Bounds of the admin's choices. */
export const SESSION_RULE_LIMITS = {
    /** 0 = no limit. */
    maxSessions: { min: 0, max: 20 },
    /** 0 = no idle timeout. */
    idleMinutes: { min: 0, max: 1440 },
    longestSessionHours: { min: 1, max: 168 },
} as const;

export interface SessionRules {
    /** Sessions one person may have at once (devices / browsers); 0 = no limit. */
    maxSessions: number;
    atLimit: AtLimitAction;
    /** A session with no request for this long ends; 0 = never. */
    idleMinutes: number;
    /** A session ends this long after sign-in, however active (the sign-in token lasts this long). */
    longestSessionHours: number;
}

/** The company setting `security.sessionPolicy`: rules for everyone, and roles with their own (by Roles.id). */
export interface SessionPolicy {
    everyone: SessionRules;
    /** Role id (as text) → that role's own rules. A role that isn't here follows `everyone`. */
    roles: Record<string, SessionRules>;
}

/** Before an admin saves rules: exactly what the CRM always did (no limit, no idle timeout, 8-hour sessions). */
export const DEFAULT_SESSION_RULES: Readonly<SessionRules> = Object.freeze({
    maxSessions: 0,
    atLimit: 'signOutOldest',
    idleMinutes: 0,
    longestSessionHours: 8,
});

export const defaultSessionPolicy = (everyone: SessionRules = DEFAULT_SESSION_RULES): SessionPolicy => ({ everyone: { ...everyone }, roles: {} });

/** The rules that apply to a role (its own, else everyone's). */
export function sessionRulesFor(policy: SessionPolicy, roleId: number | string | null | undefined): SessionRules {
    if (roleId === null || roleId === undefined) return policy.everyone;
    return policy.roles[String(roleId)] ?? policy.everyone;
}

/** A session as the limit sees it. */
export interface LiveSession {
    jti: string;
    /** ISO sign-in time; unknown sorts as the oldest. */
    createdAt: string | null;
}

/** What to do about the limit when `newJti` signs in, given every live session of the person (the new one included). */
export interface SessionLimitPlan {
    /** Refuse the new sign-in (atLimit = refuse and the person was already at the limit). */
    refuse: boolean;
    /** Sessions to sign out, oldest first (never the new one). */
    signOut: string[];
}

/** Newest sign-in first; an unknown sign-in time counts as the oldest; ties by id so every caller ranks alike. */
function newestFirst(a: LiveSession, b: LiveSession): number {
    if (a.createdAt === b.createdAt) return b.jti.localeCompare(a.jti);
    if (!a.createdAt) return 1;
    if (!b.createdAt) return -1;
    return b.createdAt.localeCompare(a.createdAt);
}

/**
 * The limit applied to a sign-in: `sessions` is every live session including the new one (`newJti`). Under
 * `signOutOldest` the newest sign-ins win: the `maxSessions` newest are kept and the rest go (never the new one itself,
 * which a sign-in at the same moment that is newer still signs out, so two sign-ins together still end at the limit).
 * Under `refuse` the new one is refused when the others already reach the limit (two sign-ins at the same moment may
 * both get in; the next sign-in counts them).
 */
export function planSessionLimit(sessions: readonly LiveSession[], newJti: string, rules: SessionRules): SessionLimitPlan {
    const others = sessions.filter((s) => s.jti !== newJti);
    if (rules.maxSessions <= 0 || others.length < rules.maxSessions) return { refuse: false, signOut: [] };
    if (rules.atLimit === 'refuse') return { refuse: true, signOut: [] };
    const kept = new Set([...sessions].sort(newestFirst).slice(0, rules.maxSessions).map((s) => s.jti));
    const signOut = others.filter((s) => !kept.has(s.jti)).sort((a, b) => newestFirst(b, a));
    return { refuse: false, signOut: signOut.map((s) => s.jti) };
}

/**
 * How often a request refreshes its session's "last active" time and idle expiry: once a minute, or a quarter of a short
 * idle timeout, so a session in use never expires between refreshes.
 */
export function sessionTouchIntervalMs(idleMinutes: number): number {
    return idleMinutes > 0 ? Math.min(60_000, (idleMinutes * 60_000) / 4) : 60_000;
}

/**
 * How long the session key should live from `now`: until the session's end (`endsAt`), or `idleMinutes` from now when
 * that comes first. 0 or less = the session is over.
 */
export function sessionTtlMs(now: number, endsAt: number, idleMinutes: number): number {
    const toEnd = endsAt - now;
    return idleMinutes > 0 ? Math.min(toEnd, idleMinutes * 60_000) : toEnd;
}

/** Whether a request should refresh a session last seen at `lastSeenAt` (ISO, or null when never recorded). */
export function shouldTouchSession(lastSeenAt: string | null | undefined, idleMinutes: number, now: number): boolean {
    if (!lastSeenAt) return true;
    const seen = Date.parse(lastSeenAt);
    return Number.isNaN(seen) || now - seen >= sessionTouchIntervalMs(idleMinutes);
}

/** The sentence shown when a sign-in is refused at the limit. */
export function sessionLimitMessage(maxSessions: number): string {
    return `You’re already signed in on ${maxSessions === 1 ? 'another device' : `${maxSessions} devices`}, the most allowed. Sign out there first, or ask your administrator to sign you out.`;
}
