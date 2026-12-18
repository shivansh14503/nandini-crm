import { createHmac } from 'node:crypto';
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { request } from 'node:https';
import { BlockList, isIP, type LookupFunction } from 'node:net';
import { WEBHOOK_TIMEOUT_MS, type WebhookMethod } from './workflow.constants.js';

/**
 * The "Call a webhook" action of workflow rules (AUT-01): a POST of JSON to an https address an admin entered. Guarded
 * against reaching the CRM's own network (SSRF): only https on the default port rules, no user name / password in the
 * address, and the address the name resolves to must be a public one, checked on the connection itself (so a name
 * that resolves differently later can't slip through). No redirects are followed.
 */

/** Addresses a webhook may never connect to: private, loopback, link-local, carrier-grade NAT, multicast, reserved. */
const BLOCKED = new BlockList();
for (const [net, prefix] of [
    ['0.0.0.0', 8],
    ['10.0.0.0', 8],
    ['100.64.0.0', 10],
    ['127.0.0.0', 8],
    ['169.254.0.0', 16],
    ['172.16.0.0', 12],
    ['192.0.0.0', 24],
    ['192.0.2.0', 24],
    ['192.168.0.0', 16],
    ['198.18.0.0', 15],
    ['198.51.100.0', 24],
    ['203.0.113.0', 24],
    ['224.0.0.0', 4],
    ['240.0.0.0', 4],
] as const) {
    BLOCKED.addSubnet(net, prefix, 'ipv4');
}
for (const [net, prefix] of [
    // IPv4-compatible (::a.b.c.d, which also covers :: and ::1). IPv4-mapped (::ffff:a.b.c.d, also in hex) needs no
    // entry: the block list checks it against the IPv4 ranges above.
    ['::', 96],
    // Addresses that carry an IPv4 address inside, which a gateway turns back into IPv4 (code review S13): NAT64
    // (well-known and local-use), 6to4 and Teredo.
    ['64:ff9b::', 96],
    ['64:ff9b:1::', 48],
    ['2002::', 16],
    ['2001::', 32],
    ['fc00::', 7],
    ['fe80::', 10],
    ['ff00::', 8],
    ['2001:db8::', 32],
] as const) {
    BLOCKED.addSubnet(net, prefix, 'ipv6');
}

/** Whether an IP address is one a webhook may connect to. Pure. */
export function isPublicAddress(address: string): boolean {
    const family = isIP(address);
    if (family === 0) return false;
    if (family === 6) {
        const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
        if (mapped) return isPublicAddress(mapped[1]);
        return !BLOCKED.check(address, 'ipv6');
    }
    return !BLOCKED.check(address, 'ipv4');
}

/** Why an address can't be a webhook (null: it can). Checks the text only; the connection checks where it resolves. Pure. */
export function webhookUrlProblem(text: string): string | null {
    let url: URL;
    try {
        url = new URL(text);
    } catch {
        return 'Enter a full address, starting with https://.';
    }
    if (url.protocol !== 'https:') return 'The address must start with https://.';
    if (url.username || url.password) return 'Leave the user name and password out of the address (use a token in the address instead).';
    if (url.port && url.port !== '443') return 'Webhooks go to the standard https port only.';
    const host = url.hostname.replace(/^\[|\]$/g, '').toLowerCase();
    if (!host || host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) return 'The address must be a public one.';
    if (isIP(host) && !isPublicAddress(host)) return 'The address must be a public one.';
    if (!isIP(host) && !host.includes('.')) return 'The address must be a public one.';
    return null;
}

/** DNS lookup that refuses names resolving to an address a webhook may not reach. */
const publicLookup: LookupFunction = (hostname, options, callback) => {
    dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
        if (err) return callback(err, '', 0);
        const list = (addresses as unknown as LookupAddress[]).filter((a) => isPublicAddress(a.address));
        if (list.length === 0) return callback(Object.assign(new Error(`${hostname} is not a public address`), { code: 'EBLOCKED' }), '', 0);
        if (options.all) return (callback as unknown as (e: null, a: LookupAddress[]) => void)(null, list);
        callback(null, list[0].address, list[0].family);
    });
};

export interface WebhookResult {
    ok: boolean;
    /** HTTP status, or 0 when no answer came. */
    status: number;
    message: string;
}

function postOnce(url: URL, body: string, headers: Record<string, string>, method: WebhookMethod): Promise<WebhookResult> {
    return new Promise((resolve) => {
        const req = request(
            url,
            {
                method,
                lookup: publicLookup,
                timeout: WEBHOOK_TIMEOUT_MS,
                headers: { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': String(Buffer.byteLength(body)) },
            },
            (res) => {
                // The answer's body isn't used: read and drop it so the socket is freed.
                res.resume();
                const status = res.statusCode ?? 0;
                const ok = status >= 200 && status < 300;
                resolve({ ok, status, message: ok ? `Answered ${status}` : `Answered ${status}${res.statusMessage ? ` ${res.statusMessage}` : ''}` });
            },
        );
        req.on('timeout', () => req.destroy(Object.assign(new Error(`No answer within ${WEBHOOK_TIMEOUT_MS / 1000} seconds`), { code: 'ETIMEDOUT' })));
        req.on('error', (err: NodeJS.ErrnoException) => {
            const reason = err.code === 'EBLOCKED' ? 'The address is not a public one' : err.code === 'ENOTFOUND' ? 'The address was not found' : err.message;
            resolve({ ok: false, status: 0, message: reason });
        });
        req.end(body);
    });
}

/** Headers of a signed call (CRM-635): the unix time it was signed at and `sha256=<hex HMAC of "<timestamp>.<body>">`. */
export const SIGNATURE_HEADER = 'X-CRM-Signature';
export const TIMESTAMP_HEADER = 'X-CRM-Timestamp';

/**
 * A signed webhook's secret, derived from the server's webhook key (secretBox, by key id) and the action's random
 * signing id, so no secret is stored: the same id and key always give the same secret. Pure.
 */
export function webhookSigningSecret(key: Buffer, signingId: string): string {
    return `whsec_${createHmac('sha256', key).update(`workflow-webhook:${signingId}`).digest('base64url')}`;
}

/** The signature headers of a body (the receiver recomputes the HMAC with its copy of the secret). Pure. */
export function signatureHeaders(secret: string, body: string, at: Date = new Date()): Record<string, string> {
    const timestamp = String(Math.floor(at.getTime() / 1000));
    return { [TIMESTAMP_HEADER]: timestamp, [SIGNATURE_HEADER]: `sha256=${createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex')}` };
}

/**
 * Sends `payload` as JSON (POST, or PUT / PATCH); one more try after 2 seconds when no answer came or the server failed
 * (5xx). `secret`: the call is signed (both tries carry the same signature).
 */
export async function postWebhook(
    url: string,
    payload: unknown,
    headers: Record<string, string>,
    method: WebhookMethod = 'POST',
    secret: string | null = null,
    wait = (ms: number) => new Promise((r) => setTimeout(r, ms)),
): Promise<WebhookResult> {
    const problem = webhookUrlProblem(url);
    if (problem) return { ok: false, status: 0, message: problem };
    const target = new URL(url);
    const body = JSON.stringify(payload);
    if (secret) headers = { ...headers, ...signatureHeaders(secret, body) };
    const first = await postOnce(target, body, headers, method);
    if (first.ok || (first.status > 0 && first.status < 500) || first.message === 'The address is not a public one') return first;
    await wait(2_000);
    return postOnce(target, body, headers, method);
}
