import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';
import { ENV } from '../../config/env.js';
import type { DupModule } from './core/rules.js';

/**
 * Duplicate rules (DAT-01): the acknowledgement a user gives to save despite a warn match. A `DUPLICATE_WARNING` 409
 * carries a signed token covering every warn match it found; the client resends it in `X-Duplicate-Ack` and the save
 * passes while every warn match it finds now is covered by a valid token (same user, module and record, not expired).
 * A new match warns again. Tokens are reusable until they expire (15 minutes). No new secret: the key is derived from
 * JWT_SECRET with HKDF under its own purpose, as booking-links/bookingLink.token.ts does.
 */

const VERSION = 'v1';
/** Length of a match ref (base64url characters): 132 bits of HMAC. */
export const REF_LENGTH = 22;
export const ACK_TTL_SECONDS = 15 * 60;
/** A token lists at most this many refs (20 rules × 6 hits); a save that finds more answers as a block. */
export const MAX_ACK_REFS = 120;
/** `X-Duplicate-Ack`: comma-separated tokens; extra or oversized entries are ignored. */
export const ACK_HEADER = 'x-duplicate-ack';
export const MAX_ACK_TOKENS = 5;
export const MAX_ACK_TOKEN_LENGTH = 4096;
export const MAX_ACK_HEADER_BYTES = 12 * 1024;

let key: Buffer | null = null;

function ackKey(): Buffer {
    key ??= Buffer.from(hkdfSync('sha256', ENV.JWT_SECRET, 'nandini-crm/duplicates/v1', 'duplicate-ack', 32));
    return key;
}

/** Tests: use this key instead (null = back to the derived one). */
export function setAckKeyForTests(value: Buffer | null): void {
    key = value;
}

const mac = (text: string): Buffer => createHmac('sha256', ackKey()).update(text).digest();

/** An opaque, stable reference to one match (rule, target record, matched key) that doesn't reveal the record's id. */
export function matchRef(ruleId: string, module: DupModule, id: string, matchKey: string): string {
    return mac(`ref|${ruleId}|${module}|${id}|${matchKey}`).toString('base64url').slice(0, REF_LENGTH);
}

export interface AckContext {
    userId: number;
    /** The module of the record being saved. */
    module: DupModule;
    /** The record being saved; null on a create. */
    recordId: string | null;
}

interface AckPayload {
    u: number;
    m: string;
    r: string | null;
    x: number;
    k: string;
}

const nowSeconds = (now: Date) => Math.floor(now.getTime() / 1000);

/** A token covering `refs` for this user / module / record, or null when there are too many refs to cover. */
export function issueAck(context: AckContext, refs: string[], now = new Date()): { token: string; expiresAt: string } | null {
    const unique = [...new Set(refs)];
    if (unique.length === 0 || unique.length > MAX_ACK_REFS || unique.some((ref) => ref.length !== REF_LENGTH)) return null;
    const x = nowSeconds(now) + ACK_TTL_SECONDS;
    const payload: AckPayload = { u: context.userId, m: context.module, r: context.recordId, x, k: unique.join('') };
    const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
    const signature = mac(`${VERSION}.${body}`).toString('base64url');
    return { token: `${VERSION}.${body}.${signature}`, expiresAt: new Date(x * 1000).toISOString() };
}

/** The refs a token covers when it is genuine, unexpired and for this user / module / record; else null. */
export function verifyAck(token: string, context: AckContext, now = new Date()): Set<string> | null {
    const parts = token.split('.');
    if (parts.length !== 3 || parts[0] !== VERSION || !parts[1] || !parts[2]) return null;
    const expected = mac(`${VERSION}.${parts[1]}`);
    const given = Buffer.from(parts[2], 'base64url');
    if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
    let payload: AckPayload;
    try {
        payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as AckPayload;
    } catch {
        return null;
    }
    if (typeof payload !== 'object' || payload === null || typeof payload.k !== 'string' || typeof payload.x !== 'number') return null;
    if (payload.x <= nowSeconds(now)) return null;
    if (payload.u !== context.userId || payload.m !== context.module || (payload.r ?? null) !== context.recordId) return null;
    const refs = new Set<string>();
    for (let i = 0; i + REF_LENGTH <= payload.k.length; i += REF_LENGTH) refs.add(payload.k.slice(i, i + REF_LENGTH));
    return refs;
}

/** Every ref the valid tokens cover (invalid ones are ignored). */
export function ackCoverage(tokens: readonly string[], context: AckContext, now = new Date()): Set<string> {
    const covered = new Set<string>();
    for (const token of tokens) for (const ref of verifyAck(token, context, now) ?? []) covered.add(ref);
    return covered;
}

/**
 * The tokens of an `X-Duplicate-Ack` header: comma-separated, at most 5, each at most 4,096 characters, 12 KB in
 * all. Blank, oversized and extra entries are ignored.
 */
export function parseAckHeader(header: string | string[] | undefined): string[] {
    const raw = Array.isArray(header) ? header.join(',') : header;
    if (!raw) return [];
    const tokens: string[] = [];
    let total = 0;
    for (const part of raw.split(',')) {
        const token = part.trim();
        if (!token || token.length > MAX_ACK_TOKEN_LENGTH) continue;
        if (total + token.length > MAX_ACK_HEADER_BYTES) break;
        total += token.length;
        tokens.push(token);
        if (tokens.length >= MAX_ACK_TOKENS) break;
    }
    return tokens;
}
