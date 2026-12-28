import type { Request } from 'express';

/** The signed-in user as returned to the frontend (`User` in frontend-crm/src/types/auth.types.ts). */
export interface AuthUser {
    id: number;
    username: string;
    role: string;
}

/**
 * The admin behind a "Sign in as" session (SEC-11c): the JWT's `imp` claim. Their own session
 * (`session:{id}:{jti}`) must stay signed in for this one to work.
 */
export interface Impersonator {
    id: number;
    username: string;
    /** The admin's own session (JWT id), which "Return to your account" signs back into. */
    jti: string;
}

/** Session identity carried by the JWT, used for Redis-backed revocation. */
export interface AuthSession {
    /** JWT id; the Redis session key is `session:{userId}:{jti}`. */
    jti: string;
    /** False when Redis was down at login, so the session could not be recorded (and can't be revoked early). */
    tracked: boolean;
    /** The person had never signed in before this session. */
    firstSignIn?: true;
    /** Set while an admin is signed in as this user (Admin › Users › Sign in as); absent otherwise. */
    impersonator?: Impersonator;
}

declare global {
    namespace Express {
        interface Request {
            /** Set by the `authenticate` middleware. */
            user?: AuthUser;
            auth?: AuthSession;
        }
    }
}

/** @deprecated `Request` now carries `user` / `auth` directly; kept so existing imports compile. */
export type AuthenticatedRequest = Request;
