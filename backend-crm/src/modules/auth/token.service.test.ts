import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import jwt from 'jsonwebtoken';
import { ENV } from '../../config/env.js';
import { tokenService } from './token.service.js';

const user = { id: 7, username: 'palak', role: 'Sales Executive' };

describe('session tokens', () => {
    it('round-trips the user and session', () => {
        const token = tokenService.generateToken(user, { jti: 'j-1', tracked: true });
        assert.equal('mcp' in (jwt.decode(token) as Record<string, unknown>), false);
        assert.deepEqual(tokenService.verifyToken(token), { ...user, jti: 'j-1', tracked: true });
    });

    it('refuses a session opened with a retired temporary password (the mcp claim)', () => {
        for (const mcp of [true, 'yes', false]) {
            const old = jwt.sign({ ...user, tracked: true, mcp }, ENV.JWT_SECRET, { algorithm: 'HS256', expiresIn: 60, jwtid: 'j-2' });
            assert.throws(() => tokenService.verifyToken(old));
        }
    });

    it('treats a missing tracked flag as untracked', () => {
        const old = jwt.sign({ id: 7, username: 'palak', role: 'Admin' }, ENV.JWT_SECRET, { algorithm: 'HS256', expiresIn: 60, jwtid: 'j-3' });
        assert.deepEqual(tokenService.verifyToken(old), { id: 7, username: 'palak', role: 'Admin', jti: 'j-3', tracked: false });
    });

    it('carries the admin behind a "Sign in as" session as the imp claim (SEC-11c)', () => {
        const impersonator = { id: 2, username: 'meera', jti: 'admin-j' };
        const token = tokenService.generateToken(user, { jti: 'j-4', tracked: true, impersonator });
        assert.deepEqual((jwt.decode(token) as Record<string, unknown>).imp, impersonator);
        assert.deepEqual(tokenService.verifyToken(token), { ...user, jti: 'j-4', tracked: true, impersonator });
    });

    it('tells a person’s first session from the later ones', () => {
        const first = tokenService.generateToken(user, { jti: 'j-6', tracked: true, firstSignIn: true });
        assert.deepEqual(tokenService.verifyToken(first), { ...user, jti: 'j-6', tracked: true, firstSignIn: true });
        assert.equal('first' in (jwt.decode(tokenService.generateToken(user, { jti: 'j-7', tracked: true })) as Record<string, unknown>), false);
    });

    it('refuses a malformed imp claim, and an untracked one', () => {
        const sign = (claims: Record<string, unknown>) => jwt.sign({ ...user, tracked: true, ...claims }, ENV.JWT_SECRET, { algorithm: 'HS256', expiresIn: 60, jwtid: 'j-5' });
        for (const imp of [null, 'meera', [], { id: '2', username: 'meera', jti: 'a' }, { id: 0, username: 'meera', jti: 'a' }, { id: 2, username: '', jti: 'a' }, { id: 2, username: 'meera' }]) {
            assert.throws(() => tokenService.verifyToken(sign({ imp })), Error, JSON.stringify(imp));
        }
        assert.throws(() => tokenService.verifyToken(sign({ tracked: false, imp: { id: 2, username: 'meera', jti: 'a' } })));
    });
});
