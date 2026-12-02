/**
 * Password rules for a new password (My Profile › Security › Change password, the set-password page): the live
 * checklist under the field (components/common/PasswordRulesChecklist) and the check before submitting.
 *
 * The rules come from the company's password policy (Admin › Password & Sign-in, read with `usePasswordPolicy`) and the
 * shared core in lib/password-rules, an exact copy of the API's (backend `npm run sync:password-rules`), so the
 * checklist shows exactly what the API enforces (400 WEAK_PASSWORD with the same message). Old passwords are checked
 * only by the API, against stored hashes.
 */
import {
    DEFAULT_PASSWORD_POLICY,
    passwordPolicyIssue,
    type PasswordPolicyContext,
    type PasswordRulesPolicy,
} from '@/lib/password-rules/passwordRules';

export * from '@/lib/password-rules/passwordRules';

/** The first rule a password set from an emailed link (or after it expired) breaks, or null. */
export function linkPasswordIssue(password: string, username: string, policy: PasswordRulesPolicy = DEFAULT_PASSWORD_POLICY): string | null {
    return passwordPolicyIssue(password, { username }, policy, 'link');
}

// ── Strength hint (frontend only; the API enforces just the rules above) ─────────────────────────────────────────

export type PasswordStrengthLevel = 'empty' | 'weak' | 'fair' | 'good' | 'strong';

export interface PasswordStrength {
    level: PasswordStrengthLevel;
    /** 0 (empty) to 4 (strong), e.g. for a 4-segment meter. */
    score: 0 | 1 | 2 | 3 | 4;
    label: string;
}

const STRENGTH: Record<PasswordStrengthLevel, PasswordStrength> = {
    empty: { level: 'empty', score: 0, label: '' },
    weak: { level: 'weak', score: 1, label: 'Weak' },
    fair: { level: 'fair', score: 2, label: 'Fair' },
    good: { level: 'good', score: 3, label: 'Good' },
    strong: { level: 'strong', score: 4, label: 'Strong' },
};

/**
 * A rough hint of how hard the password is to guess: length plus the kinds of characters used (lowercase, uppercase,
 * digits, symbols). A password that breaks a rule of `policy` is always Weak. Advisory only, never a reason to refuse a
 * password.
 */
export function passwordStrength(password: string, ctx: PasswordPolicyContext, policy: PasswordRulesPolicy = DEFAULT_PASSWORD_POLICY): PasswordStrength {
    if (!password) return STRENGTH.empty;
    if (passwordPolicyIssue(password, ctx, policy)) return STRENGTH.weak;
    const kinds = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter((pattern) => pattern.test(password)).length;
    const points = kinds + (password.length >= 12 ? 1 : 0) + (password.length >= 16 ? 1 : 0);
    if (points >= 5) return STRENGTH.strong;
    if (points >= 4) return STRENGTH.good;
    if (points >= 3) return STRENGTH.fair;
    return STRENGTH.weak;
}
