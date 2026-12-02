import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { logger } from '../../config/logger.js';
import { prisma } from '../../config/prisma.js';
import { normalizeRole } from '../roles/roleDefaults.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import {
    AT_LIMIT_ACTIONS,
    DEFAULT_SESSION_RULES,
    defaultSessionPolicy,
    SESSION_RULE_LIMITS as L,
    sessionRulesFor,
    type SessionPolicy,
    type SessionRules,
} from './core/sessionRules.js';

export * from './core/sessionRules.js';

/**
 * The company's session rules (admin plan SEC-02; Admin › Sessions › Session rules): a company setting of the settings
 * registry (versioned saves, 409 on a stale screen, audited as Configuration). Applied at sign-in (the limit and the
 * longest session) and by every request (the idle timeout, session.service.ts). The rules live in core/sessionRules.ts.
 */

const int = (label: string, range: { min: number; max: number }) =>
    z
        .number({ error: `${label} must be a number.` })
        .int(`${label} must be a whole number.`)
        .min(range.min, `${label} must be at least ${range.min}.`)
        .max(range.max, `${label} can be at most ${range.max}.`);

export const sessionRulesSchema = z.object({
    maxSessions: int('Sessions at once', L.maxSessions),
    atLimit: z.enum(AT_LIMIT_ACTIONS, { error: 'Choose what happens at the limit.' }),
    idleMinutes: int('Idle timeout', L.idleMinutes),
    longestSessionHours: int('Longest session', L.longestSessionHours),
}) satisfies z.ZodType<SessionRules>;

export const sessionPolicySchema = z.object({
    everyone: sessionRulesSchema,
    roles: z.record(z.string().regex(/^[1-9][0-9]{0,9}$/, 'Unknown role.'), sessionRulesSchema),
}) satisfies z.ZodType<SessionPolicy>;

/** The built-in rules, with the server's configured session length (SESSION_TTL_SECONDS, 8 hours unless set) in whole hours. */
export function builtInSessionRules(): SessionRules {
    const hours = Math.round(ENV.SESSION_TTL_SECONDS / 3600);
    return { ...DEFAULT_SESSION_RULES, longestSessionHours: Math.min(L.longestSessionHours.max, Math.max(L.longestSessionHours.min, hours)) };
}

/** The built-in rules objects handed out (until an admin saves rules), so their sessions keep the exact configured length. */
const builtInRules = new WeakSet<SessionRules>();

function builtInSessionPolicy(): SessionPolicy {
    const policy = defaultSessionPolicy(builtInSessionRules());
    builtInRules.add(policy.everyone);
    return policy;
}

/**
 * How long a session opened under `rules` lasts, in seconds: the longest session, except under the built-in rules,
 * where it stays exactly SESSION_TTL_SECONDS (the rules hold whole hours, 1–168, so 30 minutes or 30 days would
 * otherwise change). Saving rules in Admin › Sessions applies the hours shown there.
 */
export function sessionLengthSeconds(rules: SessionRules): number {
    return builtInRules.has(rules) ? ENV.SESSION_TTL_SECONDS : rules.longestSessionHours * 3600;
}

export const SESSION_POLICY_SETTING = defineSetting<SessionPolicy>({
    key: 'security.sessionPolicy',
    area: 'users',
    label: 'Session rules',
    schema: sessionPolicySchema,
    defaultValue: builtInSessionPolicy,
});

/** The policy in force. Never throws: when it can't be read the built-in rules apply rather than failing a sign-in. */
export async function loadSessionPolicy(): Promise<SessionPolicy> {
    try {
        return await settingsService.read(SESSION_POLICY_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Session rules could not be read; using the built-in rules');
        return builtInSessionPolicy();
    }
}

/** The rules for a user with `roleName` (Users.Role): their role's own when it has them, else everyone's. Never throws. */
export async function loadSessionRules(roleName: string): Promise<SessionRules> {
    const policy = await loadSessionPolicy();
    if (Object.keys(policy.roles).length === 0) return policy.everyone;
    try {
        const key = normalizeRole(roleName);
        const roles = await prisma.role.findMany({ select: { id: true, name: true } });
        const role = roles.find((r) => normalizeRole(r.name) === key);
        return sessionRulesFor(policy, role?.id ?? null);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Roles could not be read for the session rules; using everyone’s');
        return policy.everyone;
    }
}
