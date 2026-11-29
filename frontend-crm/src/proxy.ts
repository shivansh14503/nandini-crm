import { NextResponse, type NextRequest } from 'next/server';

/**
 * Same-origin API calls (`/api/...`, forwarded to the backend by the rewrite in next.config.ts, CRM-154) must still
 * tell the API who the visitor is: its rate limits and audit entries key on the client's IP. Next.js does not add
 * `X-Forwarded-For` to a rewritten request by itself, but when this proxy runs the request carries one (the visitor's
 * address, or the one a load balancer in front of Next.js already set), so it is passed on explicitly here. The API
 * trusts it only from the proxies TRUST_PROXY names (backend-crm/src/config/env.ts).
 */
export function proxy(request: NextRequest): NextResponse {
    const forwardedFor = request.headers.get('x-forwarded-for');
    if (!forwardedFor) return NextResponse.next();
    const headers = new Headers(request.headers);
    headers.set('x-forwarded-for', forwardedFor);
    return NextResponse.next({ request: { headers } });
}

export const config = {
    matcher: '/api/:path*',
};
