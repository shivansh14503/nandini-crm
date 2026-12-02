import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { defineSetting } from '../settings/settings.registry.js';
import { settingsService } from '../settings/settings.service.js';
import { defaultPasswordPolicy, PASSWORD_POLICY_LIMITS as L, type PasswordPolicy } from './core/passwordRules.js';

export * from './core/passwordRules.js';

/**
 * The company's password and sign-in policy (admin plan SEC-01; Admin › Password & Sign-in): a company setting of the
 * settings registry, so saves are versioned (409 on a stale screen) and audited as Configuration. The rules
 * themselves live in the shared core (core/passwordRules.ts).
 */

const int = (label: string, range: { min: number; max: number }) =>
    z
        .number({ error: `${label} must be a number.` })
        .int(`${label} must be a whole number.`)
        .min(range.min, `${label} must be at least ${range.min}.`)
        .max(range.max, `${label} can be at most ${range.max}.`);

export const passwordPolicySchema = z.object({
    minLength: int('Minimum length', L.minLength),
    requireLetter: z.boolean(),
    requireDigit: z.boolean(),
    requireUppercase: z.boolean(),
    requireLowercase: z.boolean(),
    requireSymbol: z.boolean(),
    blockUsername: z.boolean(),
    historyCount: int('Remembered passwords', L.historyCount),
    expiryDays: int('Password expiry', L.expiryDays),
    lockout: z.object({
        maxAttempts: int('Wrong passwords before locking', L.maxAttempts),
        windowMinutes: int('Counting window', L.windowMinutes),
        lockMinutes: int('Lock length', L.lockMinutes),
    }),
}) satisfies z.ZodType<PasswordPolicy>;

export const PASSWORD_POLICY_SETTING = defineSetting<PasswordPolicy>({
    key: 'security.passwordPolicy',
    area: 'users',
    label: 'Password and sign-in',
    schema: passwordPolicySchema,
    defaultValue: defaultPasswordPolicy,
});

/**
 * The policy in force. Never throws: when the setting can't be read (the database is down, so signing in fails
 * anyway) the CRM's built-in rules apply rather than failing the request.
 */
export async function loadPasswordPolicy(): Promise<PasswordPolicy> {
    try {
        return await settingsService.read(PASSWORD_POLICY_SETTING);
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Password policy could not be read; using the built-in rules');
        return defaultPasswordPolicy();
    }
}
