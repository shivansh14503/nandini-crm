import { NextResponse, type NextRequest } from 'next/server';
import { loginPathWithNext } from '@/utils/safeNextPath';

/**
 * Two jobs, before anything is rendered:
 *
 * 1. `/api/...` (CRM-154). Same-origin API calls, forwarded to the backend by the rewrite in next.config.ts, must still
 *    tell the API who the visitor is: its rate limits and audit entries key on the client's IP. Next.js does not add
 *    `X-Forwarded-For` to a rewritten request by itself, but when this proxy runs the request carries one, so it is
 *    passed on explicitly here. `server.mjs` sets that header from the real connection (or from the reverse proxies
 *    TRUSTED_PROXY_HOPS names) before Next.js sees the request, so a browser can't send a made-up address (code review
 *    S7). The API trusts it only from the proxies TRUST_PROXY names (backend-crm/src/config/env.ts).
 *
 * 2. Pages (CRM-155). A page request without the session cookie (`token`, backend-crm/src/config/env.ts COOKIE.NAME)
 *    is redirected to `/login?next=<path and query>` before any HTML is sent, so a signed-out visitor never sees the
 *    prerendered app shell of a signed-in page. Only the cookie's presence is checked here: whether the session is
 *    still valid is the API's call (GET /api/auth/me), and the page guard (`useRequireAuth`) still sends a rejected
 *    session to /login?next=. The public pages stay reachable without it (PUBLIC_PATHS), and `/login` with a cookie
 *    keeps today's behaviour (the page itself goes on to the dashboard once the session check answers).
 *
 *    Off when the browser calls the API on another host (`NEXT_PUBLIC_API_URL`): the session cookie then belongs to
 *    that host and never reaches this server, so its absence says nothing.
 */

const SESSION_COOKIE = 'token';

/** Pages open to signed-out visitors: sign-in, password reset by link, public booking pages and web forms. `/` redirects itself. */
const PUBLIC_PATHS: readonly RegExp[] = [/^\/$/, /^\/login\/?$/, /^\/forgot-password\/?$/, /^\/set-password\/?$/, /^\/book\/[^/]+\/?$/, /^\/web-forms\/[^/]+\/?$/];

function isPublicPath(pathname: string): boolean {
    return PUBLIC_PATHS.some((re) => re.test(pathname));
}

const pageGateEnabled = !process.env.NEXT_PUBLIC_API_URL;

function forwardClientIp(request: NextRequest): NextResponse {
    const forwardedFor = request.headers.get('x-forwarded-for');
    if (!forwardedFor) return NextResponse.next();
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-for', forwardedFor);
    return NextResponse.next({ request: { headers } });
}

export function proxy(request: NextRequest): NextResponse {
    const { pathname, search } = request.nextUrl;
    if (pathname === '/api' || pathname.startsWith('/api/')) return forwardClientIp(request);

    if (!pageGateEnabled || isPublicPath(pathname) || request.cookies.has(SESSION_COOKIE)) return NextResponse.next();

    // Same rules as the client-side guard: `next` only when it is a safe path inside the CRM (plain /login otherwise).
    return NextResponse.redirect(new URL(loginPathWithNext(`${pathname}${search}`), request.url));
}

export const config = {
    // Every page and API call; not Next's own assets or dev-overlay endpoints (`/__nextjs_*`), the public folder's
    // files (`/images/...`, `/icons/...`) or any other path with a file extension (favicon.ico, robots.txt, manifests).
    matcher: ['/api/:path*', '/((?!_next/|__nextjs|api/|images/|icons/|.*\\.[A-Za-z0-9]+$).*)'],
};
