/**
 * Password and sign-in policy (admin plan SEC-01, docs/system-design.md › Password and sign-in policy): the rules a new
 * password must pass, built from the company's policy (Admin › Password & Sign-in), plus password expiry. Pure and
 * dependency-free.
 *
 * The frontend gets an exact copy (frontend-crm/src/lib/password-rules, written by `npm run sync:password-rules`;
 * contractSync.test.ts fails while the copies differ), so the live checklist under a password field shows exactly the
 * rules the API enforces (400 WEAK_PASSWORD with the same message).
 */

/** Longest password accepted (bcrypt reads 72 bytes; the rest is a typing limit). Not a setting. */
export const PASSWORD_MAX_LENGTH = 128;

/** Bounds of the admin's choices. */
export const PASSWORD_POLICY_LIMITS = {
    minLength: { min: 6, max: 64 },
    /** Old passwords remembered (besides the current one). */
    historyCount: { min: 0, max: 12 },
    /** 0 = passwords never expire. */
    expiryDays: { min: 0, max: 365 },
    maxAttempts: { min: 3, max: 20 },
    windowMinutes: { min: 1, max: 1440 },
    lockMinutes: { min: 1, max: 1440 },
} as const;

/** What a new password must contain. */
export interface PasswordRulesPolicy {
    minLength: number;
    requireLetter: boolean;
    requireDigit: boolean;
    requireUppercase: boolean;
    requireLowercase: boolean;
    requireSymbol: boolean;
    /** The password can't be the username (any letter case). */
    blockUsername: boolean;
}

/** Wrong passwords in a row lock the account (auth/accountLockout.ts). */
export interface LockoutPolicy {
    /** Wrong passwords in a row that lock the account. */
    maxAttempts: number;
    /** A run of wrong passwords older than this starts again from 1 (minutes since the last wrong one). */
    windowMinutes: number;
    /** How long a lock lasts (minutes). */
    lockMinutes: number;
}

/** The whole company setting `security.passwordPolicy`. */
export interface PasswordPolicy extends PasswordRulesPolicy {
    /** A new password can't be any of this many previous passwords (the current one is always refused). 0 = only the current one. */
    historyCount: number;
    /** Days a password lasts before the user must choose a new one at sign-in; 0 = never. */
    expiryDays: number;
    lockout: LockoutPolicy;
}

/** The policy before an admin saves one: exactly the rules the CRM always had (8+ characters, a letter, a number, not the username). */
export const DEFAULT_PASSWORD_POLICY: Readonly<PasswordPolicy> = Object.freeze({
    minLength: 8,
    requireLetter: true,
    requireDigit: true,
    requireUppercase: false,
    requireLowercase: false,
    requireSymbol: false,
    blockUsername: true,
    historyCount: 0,
    expiryDays: 0,
    lockout: Object.freeze({ maxAttempts: 5, windowMinutes: 15, lockMinutes: 15 }),
});

/** A fresh, mutable copy of the default policy. */
export const defaultPasswordPolicy = (): PasswordPolicy => ({ ...DEFAULT_PASSWORD_POLICY, lockout: { ...DEFAULT_PASSWORD_POLICY.lockout } });

/** The part of the policy the public sign-in pages may read (GET /api/auth/password-policy): no lockout numbers. */
export type PublicPasswordPolicy = PasswordRulesPolicy & Pick<PasswordPolicy, 'historyCount' | 'expiryDays'>;

export function publicPasswordPolicy(policy: PasswordPolicy): PublicPasswordPolicy {
    const { minLength, requireLetter, requireDigit, requireUppercase, requireLowercase, requireSymbol, blockUsername, historyCount, expiryDays } = policy;
    return { minLength, requireLetter, requireDigit, requireUppercase, requireLowercase, requireSymbol, blockUsername, historyCount, expiryDays };
}

// ─── Rules ──────────────────────────────────────────────────────────────────────

/** What a rule may compare the new password with. */
export interface PasswordPolicyContext {
    username: string;
    /** The password being replaced; when blank, "different from your current password" isn't checked. */
    currentPassword?: string;
}

export interface PasswordRule {
    key: string;
    /** Checklist line ("At least 8 characters"). */
    label: string;
    /** Error shown when the rule fails. */
    message: string;
    test(password: string, ctx: PasswordPolicyContext): boolean;
}

/**
 * `self`: people changing their own password (My Profile), every rule. `link`: setting a password from an emailed link
 * or after it expired (/set-password): no "different from your current password" line, since nothing current is typed
 * there (the API still checks it, and old passwords, against the stored hashes).
 */
export type PasswordAudience = 'self' | 'link';

const sameText = (a: string, b: string) => a.toLowerCase() === b.trim().toLowerCase();

/** Upper / lower case and symbols in any script: `É` is an uppercase letter, `₹` and `@` are symbols, a space is neither. */
const UPPERCASE = /\p{Lu}/u;
const LOWERCASE = /\p{Ll}/u;
const LETTER = /\p{L}/u;
const DIGIT = /[0-9]/;
const SYMBOL = /[^\p{L}\p{N}\s]/u;

/** The rules a new password must pass under `policy`, in the order they are shown and checked. */
export function passwordRulesFor(policy: PasswordRulesPolicy, audience: PasswordAudience = 'self'): PasswordRule[] {
    const min = policy.minLength;
    const rules: PasswordRule[] = [
        {
            key: 'minLength',
            label: `At least ${min} characters`,
            message: `Password must be at least ${min} characters.`,
            test: (password) => password.length >= min,
        },
    ];
    if (policy.requireLetter) {
        rules.push({ key: 'letter', label: 'At least one letter', message: 'Password must contain at least one letter.', test: (p) => LETTER.test(p) });
    }
    if (policy.requireUppercase) {
        rules.push({ key: 'uppercase', label: 'At least one capital letter', message: 'Password must contain at least one capital letter.', test: (p) => UPPERCASE.test(p) });
    }
    if (policy.requireLowercase) {
        rules.push({ key: 'lowercase', label: 'At least one small letter', message: 'Password must contain at least one small letter.', test: (p) => LOWERCASE.test(p) });
    }
    if (policy.requireDigit) {
        rules.push({ key: 'digit', label: 'At least one number', message: 'Password must contain at least one number.', test: (p) => DIGIT.test(p) });
    }
    if (policy.requireSymbol) {
        rules.push({ key: 'symbol', label: 'At least one symbol (such as @ # $ !)', message: 'Password must contain at least one symbol, such as @ # $ !', test: (p) => SYMBOL.test(p) });
    }
    if (policy.blockUsername) {
        rules.push({
            key: 'notUsername',
            label: 'Not your username',
            message: 'Password cannot be the same as your username.',
            test: (password, ctx) => password.length > 0 && !(ctx.username.trim() !== '' && sameText(password, ctx.username)),
        });
    }
    if (audience === 'self') {
        rules.push({
            key: 'notCurrent',
            label: 'Different from your current password',
            message: 'New password must be different from your current password.',
            test: (password, ctx) => password.length > 0 && !(ctx.currentPassword && password === ctx.currentPassword),
        });
    }
    return rules;
}

/** The first reason `password` can't be used under `policy`, or null when it passes every rule. */
export function passwordPolicyIssue(
    password: string,
    ctx: PasswordPolicyContext,
    policy: PasswordRulesPolicy = DEFAULT_PASSWORD_POLICY,
    audience: PasswordAudience = 'self',
): string | null {
    if (password.length > PASSWORD_MAX_LENGTH) return `Password cannot exceed ${PASSWORD_MAX_LENGTH} characters.`;
    for (const rule of passwordRulesFor(policy, audience)) {
        if (!rule.test(password, ctx)) return rule.message;
    }
    return null;
}

/** The answer when a new password is the current one or a remembered old one (checked on the server, against hashes). */
export function reusedPasswordMessage(historyCount: number): string {
    return historyCount > 0
        ? `Choose a password you haven’t used recently: it can’t be your current password or any of your last ${historyCount}.`
        : 'New password must be different from your current password.';
}

/** The hint shown under the checklist when old passwords are remembered; null when only the current one is refused. */
export function historyHint(historyCount: number): string | null {
    return historyCount > 0 ? `It also can’t be one of your last ${historyCount} password${historyCount === 1 ? '' : 's'}.` : null;
}

// ─── Expiry ─────────────────────────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When a password set at `setAt` expires under `expiryDays` (0 = never → null). `setAt` is when the password was last
 * set (Users.passwordChangedAt, else when the account was created).
 */
export function passwordExpiresAt(setAt: Date | string | null | undefined, expiryDays: number): Date | null {
    if (!expiryDays || expiryDays <= 0 || !setAt) return null;
    const start = setAt instanceof Date ? setAt : new Date(setAt);
    if (Number.isNaN(start.getTime())) return null;
    return new Date(start.getTime() + expiryDays * DAY_MS);
}

/** Whether a password set at `setAt` has expired by `now`. */
export function isPasswordExpired(setAt: Date | string | null | undefined, expiryDays: number, now: Date = new Date()): boolean {
    const expiresAt = passwordExpiresAt(setAt, expiryDays);
    return expiresAt !== null && expiresAt.getTime() <= now.getTime();
}
