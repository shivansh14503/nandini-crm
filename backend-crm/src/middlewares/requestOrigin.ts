import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ENV } from '../config/env.js';
import { isAppOrigin } from '../config/origins.js';
import { HttpError } from '../utils/httpError.js';

/**
 * Cross-site request guard (CSRF, code review S2). A request that changes data (POST, PUT, PATCH, DELETE) and carries
 * the sign-in cookie must come from the CRM's own pages: the browser says where a request started (`Sec-Fetch-Site`,
 * `Origin`, or the `Referer` of an older browser), and a page on another site can't change those headers. Anything
 * else answers 403 CROSS_SITE_REQUEST before a route runs.
 *
 * Left alone: reads (GET, HEAD, OPTIONS); requests without the cookie (sign-in, scripts and integrations with a Bearer
 * token, the public booking pages and web forms, which a company website may post to); and the public / webhook paths.
 * The SameSite=Lax cookie (auth/cookie.util.ts) already keeps the cookie off most cross-site requests; this is the
 * second lock, for older sessions, `COOKIE_SAME_SITE=none` and same-site pages on another port.
 */

const UNSAFE_METHODS: ReadonlySet<string> = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/** Paths that never act through the sign-in cookie. */
const EXEMPT_PATHS: readonly RegExp[] = [/^\/api\/public\//, /^\/api\/webhooks\//];

export interface OriginCheckInput {
    method: string;
    path: string;
    hasSessionCookie: boolean;
    /** Lower-cased header names. */
    headers: Record<string, string | string[] | undefined>;
}

function header(headers: OriginCheckInput['headers'], name: string): string | undefined {
    const value = headers[name];
    const first = Array.isArray(value) ? value[0] : value;
    return typeof first === 'string' && first.trim() ? first.trim() : undefined;
}

/** `scheme://host[:port]` of a URL, or null when it isn't one. */
function originOf(url: string): string | null {
    try {
        const parsed = new URL(url);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:' ? parsed.origin : null;
    } catch {
        return null;
    }
}

/** The host names the request itself was sent to (through the Next.js `/api` proxy or a load balancer, or directly). */
function requestHosts(headers: OriginCheckInput['headers']): string[] {
    const hosts: string[] = [];
    for (const name of ['x-forwarded-host', 'host']) {
        const value = header(headers, name);
        if (value) hosts.push(...value.split(',').map((h) => h.trim().toLowerCase()).filter(Boolean));
    }
    return hosts;
}

/** True when `origin` is the CRM's own address: CLIENT_ORIGIN / the office addresses CORS allows, or the request's own host. */
export function isOwnOrigin(origin: string, headers: OriginCheckInput['headers'], clientOrigin: string = ENV.CLIENT_ORIGIN): boolean {
    if (isAppOrigin(origin, clientOrigin)) return true;
    const host = originOf(origin) ? new URL(origin).host.toLowerCase() : null;
    return host !== null && requestHosts(headers).includes(host);
}

/** Whether the guard lets the request through. Pure. */
export function originAllowed(input: OriginCheckInput, clientOrigin: string = ENV.CLIENT_ORIGIN): boolean {
    if (!UNSAFE_METHODS.has(input.method.toUpperCase())) return true;
    if (!input.hasSessionCookie) return true;
    if (EXEMPT_PATHS.some((re) => re.test(input.path))) return true;

    const fetchSite = header(input.headers, 'sec-fetch-site')?.toLowerCase();
    if (fetchSite === 'same-origin') return true;

    const origin = header(input.headers, 'origin');
    // Sandboxed frames, data: pages and some redirects send the literal "null".
    if (origin === 'null') return false;
    const from = origin ?? (header(input.headers, 'referer') ? originOf(header(input.headers, 'referer') as string) : null);
    if (from) return isOwnOrigin(from, input.headers, clientOrigin);

    // No origin at all: not a browser page on another site (a script, a tool), unless the browser says otherwise.
    return fetchSite !== 'cross-site' && fetchSite !== 'same-site';
}

export function requireSameOriginForChanges(req: Request, _res: Response, next: NextFunction): void {
    const cookies = (req as Request & { cookies?: Record<string, unknown> }).cookies;
    const allowed = originAllowed({
        method: req.method,
        path: req.path,
        hasSessionCookie: Boolean(cookies?.[ENV.COOKIE.NAME]),
        headers: req.headers,
    });
    if (allowed) return next();
    next(
        new HttpError('This request did not come from the CRM, so it was refused. Reload the page and try again.', StatusCodes.FORBIDDEN, {
            code: 'CROSS_SITE_REQUEST',
        }),
    );
}
