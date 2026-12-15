import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Request, Response } from 'express';
import { HttpError } from '../utils/httpError.js';
import { getAuthCookieOptions } from '../modules/auth/cookie.util.js';
import { originAllowed, requireSameOriginForChanges, type OriginCheckInput } from './requestOrigin.js';

/** Cross-site request guard (code review S2): other websites can't change data as the signed-in user. */

const CRM = 'https://crm.example.com';

const check = (over: Partial<OriginCheckInput> & { headers?: OriginCheckInput['headers'] }) =>
    originAllowed({ method: 'POST', path: '/api/admin/users/5/deactivate', hasSessionCookie: true, headers: {}, ...over }, CRM);

describe('originAllowed', () => {
    it('lets the CRM\'s own pages change data', () => {
        assert.equal(check({ headers: { 'sec-fetch-site': 'same-origin', origin: CRM } }), true);
        assert.equal(check({ headers: { origin: CRM } }), true);
        // Through the Next.js /api proxy the page and the request share a host, whatever CLIENT_ORIGIN says.
        assert.equal(check({ headers: { origin: 'https://10.1.2.3.nip.io', 'x-forwarded-host': '10.1.2.3.nip.io' } }), true);
        assert.equal(check({ headers: { origin: 'http://103.30.73.127:8007', host: '103.30.73.127:8007' } }), true);
    });

    it('refuses a data change another website starts while the user is signed in', () => {
        for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
            assert.equal(check({ method, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } }), false, method);
        }
        // A hidden form on another site, in a browser that sends no Sec-Fetch-Site.
        assert.equal(check({ headers: { origin: 'https://evil.example', host: 'crm.example.com' } }), false);
        // A page on the same server but another port is "same-site", not the CRM.
        assert.equal(check({ headers: { 'sec-fetch-site': 'same-site', origin: 'https://crm.example.com:8443', host: 'crm.example.com' } }), false);
    });

    it('refuses the "null" origin of sandboxed frames and data: pages', () => {
        assert.equal(check({ headers: { origin: 'null' } }), false);
    });

    it('falls back to the Referer when the browser sends no Origin', () => {
        assert.equal(check({ headers: { referer: `${CRM}/leads/1` } }), true);
        assert.equal(check({ headers: { referer: 'https://evil.example/page' } }), false);
    });

    it('refuses a cross-site request that hides its origin', () => {
        assert.equal(check({ headers: { 'sec-fetch-site': 'cross-site' } }), false);
        assert.equal(check({ headers: { 'sec-fetch-site': 'same-site' } }), false);
    });

    it('lets through requests with no browser origin at all (scripts, server-side calls)', () => {
        assert.equal(check({ headers: {} }), true);
        assert.equal(check({ headers: { 'sec-fetch-site': 'none' } }), true);
    });

    it('leaves reads alone', () => {
        for (const method of ['GET', 'HEAD', 'OPTIONS']) {
            assert.equal(check({ method, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } }), true, method);
        }
    });

    it('leaves requests without the sign-in cookie alone (sign-in, Bearer tokens)', () => {
        assert.equal(check({ hasSessionCookie: false, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } }), true);
    });

    it('leaves the public pages and webhooks alone (a company website may post a web form)', () => {
        const fromSite = { 'sec-fetch-site': 'cross-site', origin: 'https://company.example' };
        assert.equal(check({ path: '/api/public/web-forms/abc/submit', headers: fromSite }), true);
        assert.equal(check({ path: '/api/public/booking/xyz', headers: fromSite }), true);
        assert.equal(check({ path: '/api/webhooks/google', headers: fromSite }), true);
        assert.equal(check({ path: '/api/publicity', headers: fromSite }), false);
    });
});

describe('requireSameOriginForChanges', () => {
    function run(req: Partial<Request>): unknown {
        let passed: unknown = 'not called';
        requireSameOriginForChanges({ method: 'POST', path: '/api/leads', headers: {}, ...req } as Request, {} as Response, (err?: unknown) => {
            passed = err;
        });
        return passed;
    }

    it('answers 403 CROSS_SITE_REQUEST for a cross-site change with the sign-in cookie', () => {
        const err = run({ cookies: { token: 'jwt' }, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } });
        assert.ok(err instanceof HttpError);
        assert.equal(err.statusCode, 403);
        assert.equal(err.code, 'CROSS_SITE_REQUEST');
    });

    it('passes a same-origin change, and one without the cookie', () => {
        assert.equal(run({ cookies: { token: 'jwt' }, headers: { 'sec-fetch-site': 'same-origin' } }), undefined);
        assert.equal(run({ cookies: {}, headers: { 'sec-fetch-site': 'cross-site', origin: 'https://evil.example' } }), undefined);
    });
});

describe('sign-in cookie', () => {
    it('is SameSite=Lax and httpOnly by default', () => {
        const options = getAuthCookieOptions();
        assert.equal(options.sameSite, 'lax');
        assert.equal(options.httpOnly, true);
    });
});
