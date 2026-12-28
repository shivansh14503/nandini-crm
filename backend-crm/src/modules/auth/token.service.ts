import jwt from 'jsonwebtoken';
import { ENV } from '../../config/env.js';
import type { AuthSession, AuthUser, Impersonator } from '../../types/user.types.js';

const ALGORITHM = 'HS256';

export interface VerifiedToken extends AuthUser, AuthSession {}

const isPositiveInt = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value > 0;
const isText = (value: unknown): value is string => typeof value === 'string' && value.length > 0;

/** The `imp` claim of a "Sign in as" token (SEC-11c), or throws when it is there but malformed. */
function impersonatorOf(claim: unknown): Impersonator {
    if (claim === null || typeof claim !== 'object' || Array.isArray(claim)) throw new Error('Malformed imp claim');
    const { id, username, jti } = claim as Record<string, unknown>;
    if (!isPositiveInt(id) || !isText(username) || !isText(jti)) throw new Error('Malformed imp claim');
    return { id, username, jti };
}

export const tokenService = {
    /**
     * A session token lasting `ttlSeconds` (the longest session of the user's session rules; default SESSION_TTL_SECONDS).
     * A "Sign in as" session (SEC-11c) also carries the admin behind it as the `imp` claim `{ id, username, jti }`, and a
     * person's very first session the claim `first`.
     */
    generateToken(user: AuthUser, session: AuthSession, ttlSeconds: number = ENV.SESSION_TTL_SECONDS): string {
        const imp = session.impersonator ? { id: session.impersonator.id, username: session.impersonator.username, jti: session.impersonator.jti } : undefined;
        return jwt.sign({ id: user.id, username: user.username, role: user.role, tracked: session.tracked, ...(session.firstSignIn ? { first: true } : {}), ...(imp ? { imp } : {}) }, ENV.JWT_SECRET, {
            algorithm: ALGORITHM,
            expiresIn: ttlSeconds,
            jwtid: session.jti,
        });
    },

    /**
     * Verifies signature, algorithm and expiry, then checks the claims have the expected shape. Throws on any failure.
     * A token with the retired `mcp` claim (a session opened with a temporary password, before those were replaced by
     * emailed set-password links) is refused: it was never allowed past the change-password screen. A malformed `imp`
     * claim ("Sign in as") is refused too.
     */
    verifyToken(token: string): VerifiedToken {
        const payload = jwt.verify(token, ENV.JWT_SECRET, { algorithms: [ALGORITHM] });
        if (
            typeof payload !== 'object' ||
            typeof payload.id !== 'number' ||
            typeof payload.username !== 'string' ||
            typeof payload.role !== 'string' ||
            typeof payload.jti !== 'string'
        ) {
            throw new Error('Malformed token payload');
        }
        if ('mcp' in payload) throw new Error('Retired must-change-password session');
        const verified: VerifiedToken = { id: payload.id, username: payload.username, role: payload.role, jti: payload.jti, tracked: payload.tracked === true };
        if (payload.first === true) verified.firstSignIn = true;
        if ('imp' in payload) {
            verified.impersonator = impersonatorOf(payload.imp);
            // "Sign in as" sessions are always tracked: they need Redis to check the admin is still signed in.
            if (!verified.tracked) throw new Error('Untracked sign-in-as session');
        }
        return verified;
    },
};
