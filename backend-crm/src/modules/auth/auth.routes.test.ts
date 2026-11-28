import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { CHANGE_PASSWORD_LIMIT, CHANGE_PASSWORD_WINDOW_SECONDS, INVITE_LIMIT, INVITE_WINDOW_SECONDS, localChangePasswordLimit, localInviteLimit } from './auth.routes.js';

describe('set-password link rate limit (in-process fallback while Redis is down)', () => {
    it('allows 30 requests per IP in 15 minutes, then answers with a retry time', () => {
        const now = 1_000_000;
        for (let i = 0; i < INVITE_LIMIT; i++) assert.equal(localInviteLimit('ip:203.0.113.9', now).allowed, true);
        const refused = localInviteLimit('ip:203.0.113.9', now + 1000);
        assert.equal(refused.allowed, false);
        assert.equal(refused.retryAfterSeconds, INVITE_WINDOW_SECONDS - 1);
        // Another address has its own count; the window starts over after it ends.
        assert.equal(localInviteLimit('ip:203.0.113.10', now).allowed, true);
        assert.equal(localInviteLimit('ip:203.0.113.9', now + INVITE_WINDOW_SECONDS * 1000).allowed, true);
    });
});

describe('change-password in-process limit (Redis unavailable)', () => {
    it('refuses a user after the limit until the window passes, never unlimited', () => {
        const now = 1_900_000_000_000;
        for (let i = 0; i < CHANGE_PASSWORD_LIMIT; i++) assert.equal(localChangePasswordLimit('user:41', now).allowed, true);
        const refused = localChangePasswordLimit('user:41', now + 1000);
        assert.equal(refused.allowed, false);
        assert.ok(refused.retryAfterSeconds > 0);
        // Another user has their own count; the window resets the first.
        assert.equal(localChangePasswordLimit('user:42', now).allowed, true);
        assert.equal(localChangePasswordLimit('user:41', now + CHANGE_PASSWORD_WINDOW_SECONDS * 1000).allowed, true);
    });
});
