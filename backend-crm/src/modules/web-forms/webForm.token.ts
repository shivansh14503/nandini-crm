import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { ENV } from '../../config/env.js';

/**
 * Load tokens of web forms (SAL-05): the page gets one when it loads the form, and a submission must carry it back.
 * It proves the form was loaded from this server, and when: a submission sooner than a person could type (a bot
 * posting at once) or a page left open for days is turned away.
 *
 * Format `v1.<issued, epoch seconds base36>.<mac>`; mac = the first 22 base64url characters of HMAC-SHA256(key,
 * `v1|<formId>|<issuedSec>`). Key: HKDF-SHA256 of JWT_SECRET with its own salt and purpose (never the session key).
 */

const VERSION = 'v1';
const MAC_LENGTH = 22;
/** Sooner than this after the page loaded: a bot (answered as sent, nothing stored). */
export const MIN_FILL_MS = 3_000;
/** Later than this: the visitor reloads the page. */
export const MAX_TOKEN_AGE_MS = 24 * 60 * 60 * 1000;

let key: Buffer | null = null;
const signingKey = (): Buffer => (key ??= Buffer.from(hkdfSync('sha256', ENV.JWT_SECRET, 'nandini-crm/web-forms/v1', 'web-form-load-token', 32)));

const mac = (formId: string, issuedSec: number): string =>
    createHmac('sha256', signingKey()).update(`${VERSION}|${formId}|${issuedSec}`).digest('base64url').slice(0, MAC_LENGTH);

export function signLoad(formId: string, now: Date = new Date()): string {
    const issuedSec = Math.floor(now.getTime() / 1000);
    return `${VERSION}.${issuedSec.toString(36)}.${mac(formId, issuedSec)}`;
}

export type LoadCheck = { ok: true; ageMs: number } | { ok: false };

/** Whether `token` was signed for this form, and how long ago. */
export function verifyLoad(formId: string, token: string, now: Date = new Date()): LoadCheck {
    const [version, issued, given] = token.split('.');
    if (version !== VERSION || !issued || !given || given.length !== MAC_LENGTH || !/^[0-9a-z]{1,10}$/.test(issued)) return { ok: false };
    const issuedSec = parseInt(issued, 36);
    const expected = Buffer.from(mac(formId, issuedSec));
    const actual = Buffer.from(given);
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return { ok: false };
    return { ok: true, ageMs: now.getTime() - issuedSec * 1000 };
}
