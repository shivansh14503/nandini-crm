import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
    DEFAULT_PASSWORD_POLICY,
    defaultPasswordPolicy,
    historyHint,
    isPasswordExpired,
    PASSWORD_MAX_LENGTH,
    passwordExpiresAt,
    passwordPolicyIssue,
    passwordRulesFor,
    publicPasswordPolicy,
    reusedPasswordMessage,
    type PasswordRulesPolicy,
} from './passwordRules.js';

const ctx = { username: 'palak', currentPassword: 'OldPass123' };
const PASSWORD_RULES = passwordRulesFor(DEFAULT_PASSWORD_POLICY);

describe('passwordPolicyIssue under the default policy (the rules the CRM always had)', () => {
    it('accepts a password that passes every rule', () => {
        assert.equal(passwordPolicyIssue('Sunrise2026', ctx), null);
        assert.equal(passwordPolicyIssue('पासवर्ड1234', ctx), null, 'letters outside A–Z count');
        assert.equal(passwordPolicyIssue('a'.repeat(PASSWORD_MAX_LENGTH - 1) + '1', ctx), null);
    });

    it('needs at least 8 characters, and at most 128', () => {
        assert.equal(DEFAULT_PASSWORD_POLICY.minLength, 8);
        assert.equal(passwordPolicyIssue('', ctx), 'Password must be at least 8 characters.');
        assert.equal(passwordPolicyIssue('abc1234', ctx), 'Password must be at least 8 characters.');
        assert.equal(passwordPolicyIssue('abcd1234', ctx), null);
        assert.equal(passwordPolicyIssue('a1'.repeat(65), ctx), 'Password cannot exceed 128 characters.');
    });

    it('needs a letter and a number', () => {
        assert.equal(passwordPolicyIssue('12345678', ctx), 'Password must contain at least one letter.');
        assert.equal(passwordPolicyIssue('abcdefgh', ctx), 'Password must contain at least one number.');
        assert.equal(passwordPolicyIssue('!!!!!!!!', ctx), 'Password must contain at least one letter.');
    });

    it('refuses the username, whatever its case', () => {
        const user = { username: 'Rahul2026' };
        assert.equal(passwordPolicyIssue('rahul2026', user), 'Password cannot be the same as your username.');
        assert.equal(passwordPolicyIssue('RAHUL2026', { username: ' rahul2026 ' }), 'Password cannot be the same as your username.');
        assert.equal(passwordPolicyIssue('rahul20266', user), null);
        assert.equal(passwordPolicyIssue('rahul2026', { username: '' }), null);
    });

    it('refuses the current password (exact match only)', () => {
        assert.equal(passwordPolicyIssue('OldPass123', ctx), 'New password must be different from your current password.');
        assert.equal(passwordPolicyIssue('oldpass123', ctx), null);
        assert.equal(passwordPolicyIssue('OldPass123', { username: 'palak' }), null, 'not checked without a current password');
        assert.equal(passwordPolicyIssue('OldPass123', { username: 'palak', currentPassword: '' }), null);
    });

    it('reports the first failing rule in checklist order', () => {
        assert.equal(passwordPolicyIssue('ab', { username: 'ab', currentPassword: 'ab' }), 'Password must be at least 8 characters.');
    });
});

describe('passwordRulesFor (the live checklist)', () => {
    it('lists the default rules with stable keys', () => {
        assert.deepEqual(
            PASSWORD_RULES.map((rule) => rule.key),
            ['minLength', 'letter', 'digit', 'notUsername', 'notCurrent'],
        );
        assert.deepEqual(
            passwordRulesFor(DEFAULT_PASSWORD_POLICY, 'link').map((rule) => rule.key),
            ['minLength', 'letter', 'digit', 'notUsername'],
            'no "different from your current password" line on a set-password link',
        );
    });

    it('leaves every rule unticked for an empty password', () => {
        assert.deepEqual(
            PASSWORD_RULES.map((rule) => rule.test('', ctx)),
            [false, false, false, false, false],
        );
    });

    it('ticks each rule independently', () => {
        const results = Object.fromEntries(PASSWORD_RULES.map((rule) => [rule.key, rule.test('palak', ctx)]));
        assert.deepEqual(results, { minLength: false, letter: true, digit: false, notUsername: false, notCurrent: true });
    });
});

describe('a stricter company policy', () => {
    const strict: PasswordRulesPolicy = {
        minLength: 12,
        requireLetter: true,
        requireDigit: true,
        requireUppercase: true,
        requireLowercase: true,
        requireSymbol: true,
        blockUsername: true,
    };

    it('adds its rules in checklist order with the chosen length', () => {
        assert.deepEqual(
            passwordRulesFor(strict).map((r) => r.key),
            ['minLength', 'letter', 'uppercase', 'lowercase', 'digit', 'symbol', 'notUsername', 'notCurrent'],
        );
        assert.equal(passwordRulesFor(strict)[0].label, 'At least 12 characters');
    });

    it('checks capitals, small letters and symbols in any script', () => {
        assert.equal(passwordPolicyIssue('sunrise2026!x', ctx, strict), 'Password must contain at least one capital letter.');
        assert.equal(passwordPolicyIssue('SUNRISE2026!X', ctx, strict), 'Password must contain at least one small letter.');
        assert.equal(passwordPolicyIssue('Sunrise2026xx', ctx, strict), 'Password must contain at least one symbol, such as @ # $ !');
        assert.equal(passwordPolicyIssue('Sunrise 2026xx', ctx, strict), 'Password must contain at least one symbol, such as @ # $ !', 'a space is not a symbol');
        assert.equal(passwordPolicyIssue('Sunrise2026₹x', ctx, strict), null);
        assert.equal(passwordPolicyIssue('Éclair2026@ab', ctx, strict), null, 'É is a capital letter');
        assert.equal(passwordPolicyIssue('Sunrise202!', ctx, strict), 'Password must be at least 12 characters.');
    });

    it('can drop the letter, number and username rules', () => {
        const loose: PasswordRulesPolicy = { ...strict, minLength: 6, requireLetter: false, requireDigit: false, requireUppercase: false, requireLowercase: false, requireSymbol: false, blockUsername: false };
        assert.deepEqual(passwordRulesFor(loose).map((r) => r.key), ['minLength', 'notCurrent']);
        assert.equal(passwordPolicyIssue('palak!', { username: 'palak!' }, loose), null);
        assert.equal(passwordPolicyIssue('123456', ctx, loose), null);
    });
});

describe('history and expiry', () => {
    it('explains a reused password, naming the remembered count', () => {
        assert.equal(reusedPasswordMessage(0), 'New password must be different from your current password.');
        assert.match(reusedPasswordMessage(5), /any of your last 5\./);
        assert.equal(historyHint(0), null);
        assert.equal(historyHint(1), 'It also can’t be one of your last 1 password.');
        assert.equal(historyHint(3), 'It also can’t be one of your last 3 passwords.');
    });

    it('expires a password expiryDays after it was set; 0 never expires', () => {
        const setAt = new Date('2026-09-01T10:00:00.000Z');
        assert.equal(passwordExpiresAt(setAt, 0), null);
        assert.equal(passwordExpiresAt(null, 90), null);
        assert.equal(passwordExpiresAt('not a date', 90), null);
        assert.equal(passwordExpiresAt(setAt, 90)?.toISOString(), '2026-11-30T10:00:00.000Z');
        assert.equal(passwordExpiresAt(setAt.toISOString(), 90)?.toISOString(), '2026-11-30T10:00:00.000Z');
        assert.equal(isPasswordExpired(setAt, 90, new Date('2026-11-30T09:59:59.000Z')), false);
        assert.equal(isPasswordExpired(setAt, 90, new Date('2026-11-30T10:00:00.000Z')), true);
        assert.equal(isPasswordExpired(setAt, 0, new Date('2030-01-01T00:00:00.000Z')), false);
    });
});

describe('policy shapes', () => {
    it('gives a fresh copy of the default each time', () => {
        const a = defaultPasswordPolicy();
        a.lockout.maxAttempts = 99;
        assert.equal(DEFAULT_PASSWORD_POLICY.lockout.maxAttempts, 5);
        assert.equal(defaultPasswordPolicy().lockout.maxAttempts, 5);
    });

    it('keeps the lockout numbers out of the public policy', () => {
        const pub = publicPasswordPolicy(defaultPasswordPolicy());
        assert.ok(!('lockout' in pub));
        assert.equal(pub.minLength, 8);
        assert.equal(pub.historyCount, 0);
    });
});
