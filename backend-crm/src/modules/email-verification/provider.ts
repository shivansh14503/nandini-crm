import { logger } from '../../config/logger.js';
import type { EmailVerificationStatus } from './localChecks.js';
import { recordConnectorCall } from '../integrations/connector.store.js';
import { qevApiKey } from './qevKey.js';

/** Mailbox-level answer from the provider; `null` status = provider couldn't decide (not charged, retried later). */
export interface ProviderResult {
    status: EmailVerificationStatus | null;
    reason: string;
}

const API_URL = 'https://api.quickemailverification.com/v1/verify';
const REQUEST_TIMEOUT_MS = 15_000;
/** After "out of credits" (402) or "rate limited" (429), stop calling for this long. */
const PAUSE_AFTER_LIMIT_MS = 60 * 60 * 1000;

let pausedUntil = 0;

/** Provider text with the API key taken out (it echoes the request at times). */
function maskKey(text: string): string {
    const key = qevApiKey();
    return (key ? text.split(key).join('••••') : text).slice(0, 250);
}

export function isProviderAvailable(): boolean {
    return Boolean(qevApiKey()) && Date.now() >= pausedUntil;
}

interface QevResponse {
    result?: 'valid' | 'invalid' | 'unknown';
    reason?: string;
    disposable?: string;
    accept_all?: string;
    safe_to_send?: string;
    success?: string;
    message?: string;
}

/**
 * Asks QuickEmailVerification whether the mailbox exists. Returns `undefined` when the call could not be made
 * (no key, paused, network / API error); the address then stays unverified and is retried on a later save.
 */
export async function verifyWithProvider(email: string): Promise<ProviderResult | undefined> {
    const apiKey = qevApiKey();
    if (!apiKey || !isProviderAvailable()) return undefined;

    const url = new URL(API_URL);
    url.searchParams.set('email', email);
    url.searchParams.set('apikey', apiKey);

    let response: Response;
    try {
        response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Email verification provider unreachable');
        recordConnectorCall('quickemailverification', { ok: false, error: 'unreachable: the provider could not be reached' });
        return undefined;
    }

    if (response.status === 402 || response.status === 429) {
        pausedUntil = Date.now() + PAUSE_AFTER_LIMIT_MS;
        logger.warn({ status: response.status }, 'Email verification provider out of credits or rate limited; pausing for an hour');
        recordConnectorCall('quickemailverification', { ok: false, error: response.status === 402 ? 'out_of_credits: no credits left' : 'rate_limited: too many requests' });
        return undefined;
    }
    if (!response.ok) {
        logger.warn({ status: response.status }, 'Email verification provider returned an error');
        recordConnectorCall('quickemailverification', { ok: false, error: `http_${response.status}: the provider answered with an error` });
        return undefined;
    }

    const body = (await response.json().catch(() => ({}))) as QevResponse;
    if (body.success !== 'true') {
        logger.warn({ message: body.message }, 'Email verification provider rejected the request');
        recordConnectorCall('quickemailverification', { ok: false, error: `rejected: ${maskKey(String(body.message ?? 'request rejected'))}` });
        return undefined;
    }
    recordConnectorCall('quickemailverification', { ok: true });

    const reason = body.reason ?? body.result ?? 'unknown';
    if (body.result === 'invalid') return { status: 'invalid', reason };
    if (body.result === 'valid') {
        const confirmed = body.safe_to_send === 'true' && body.accept_all !== 'true' && body.disposable !== 'true';
        return { status: confirmed ? 'valid' : 'risky', reason: body.accept_all === 'true' ? 'accept_all' : reason };
    }
    return { status: null, reason };
}

// ── List API (bulk) ──────────────────────────────────────────────────────────────
// https://docs.quickemailverification.com/email-verification-api/verify-email-list
// Upload a CSV (credits for the whole list are taken at upload; "unknown" results are refunded), poll the job
// status, download the reports, then delete the job. No callback URL: the API may not be reachable from outside.

const BULK_URL = 'https://api.quickemailverification.com/v1/bulk-verify';
const BULK_HOST = 'api.quickemailverification.com';
const BULK_TIMEOUT_MS = 120_000;

/** A List API call that failed; `outOfCredits` = 402 (not enough credits for the list). Never contains the key. */
export class ProviderListError extends Error {
    readonly outOfCredits: boolean;

    constructor(message: string, outOfCredits = false) {
        super(message);
        this.outOfCredits = outOfCredits;
    }
}

function requireKey(): string {
    const apiKey = qevApiKey();
    if (!apiKey) throw new ProviderListError('No QuickEmailVerification API key is set (Admin › Integrations).');
    return apiKey;
}

async function readJson<T>(response: Response): Promise<T & { success?: string | boolean; message?: string }> {
    return (await response.json().catch(() => ({}))) as T & { success?: string | boolean; message?: string };
}

const succeeded = (body: { success?: string | boolean }) => body.success === true || body.success === 'true';

/** Uploads addresses (one per row, with an `email` header) as a new list job; returns the job id. Counted as one call. */
export async function uploadEmailList(emails: readonly string[], filename: string): Promise<string> {
    try {
        const id = await uploadList(emails, filename);
        recordConnectorCall('quickemailverification', { ok: true });
        return id;
    } catch (err) {
        recordConnectorCall('quickemailverification', { ok: false, error: `list_upload: ${maskKey((err as Error).message)}` });
        throw err;
    }
}

async function uploadList(emails: readonly string[], filename: string): Promise<string> {
    const apiKey = requireKey();
    const form = new FormData();
    form.append('upload', new Blob([`email\n${emails.join('\n')}\n`], { type: 'text/csv' }), filename);
    let response: Response;
    try {
        response = await fetch(BULK_URL, {
            method: 'POST',
            headers: { Authorization: `token ${apiKey}`, 'X-QEV-Filename': filename },
            body: form,
            signal: AbortSignal.timeout(BULK_TIMEOUT_MS),
        });
    } catch (err) {
        throw new ProviderListError(`Could not reach the verification provider (${(err as Error).message}).`);
    }
    const body = await readJson<{ id?: string }>(response);
    if (response.status === 402) throw new ProviderListError('The verification provider account doesn’t have enough credits for this list.', true);
    if (!response.ok || !succeeded(body) || !body.id) {
        throw new ProviderListError(`The verification provider rejected the list (${response.status}${body.message ? `: ${body.message}` : ''}).`);
    }
    return body.id;
}

export type ListReport = 'safetosend' | 'valid' | 'invalid' | 'unknown' | 'fullreport';

export interface ListJobStatus {
    /** running | completed | failed | ready (waiting for credits) — as the provider reports it. */
    status: string;
    /** 0–100. */
    progress: number;
    message: string;
    downloadUrls: Partial<Record<ListReport, string>>;
}

/** Current state of a list job. Throws only when the provider can't be reached or answers with an error. */
export async function getListJobStatus(jobId: string): Promise<ListJobStatus> {
    const url = new URL(`${BULK_URL}/status/${encodeURIComponent(jobId)}`);
    url.searchParams.set('apikey', requireKey());
    let response: Response;
    try {
        response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (err) {
        throw new ProviderListError(`Could not reach the verification provider (${(err as Error).message}).`);
    }
    const body = await readJson<{ status?: string; stats?: { progress?: string }; download_urls?: Partial<Record<ListReport, string>> }>(response);
    if (!response.ok || !succeeded(body)) {
        throw new ProviderListError(`The verification provider couldn’t report the list’s status (${response.status}${body.message ? `: ${body.message}` : ''}).`);
    }
    const progress = Number.parseFloat(String(body.stats?.progress ?? '0'));
    return {
        status: String(body.status ?? 'running').toLowerCase(),
        progress: Number.isFinite(progress) ? Math.max(0, Math.min(100, Math.round(progress))) : 0,
        message: body.message ?? '',
        downloadUrls: body.download_urls ?? {},
    };
}

/**
 * Downloads one report of a completed job as CSV text (duplicates removed). Only URLs on the provider's API host
 * are fetched, since they carry the API key.
 */
export async function downloadListReport(downloadUrl: string): Promise<string> {
    const url = new URL(downloadUrl);
    if (url.protocol !== 'https:' || url.hostname !== BULK_HOST) throw new ProviderListError('Unexpected report download address from the provider.');
    url.searchParams.set('removeDuplicate', '1');
    let response: Response;
    try {
        response = await fetch(url, { signal: AbortSignal.timeout(BULK_TIMEOUT_MS) });
    } catch (err) {
        throw new ProviderListError(`Could not download the verification report (${(err as Error).message}).`);
    }
    if (!response.ok) throw new ProviderListError(`Could not download the verification report (${response.status}).`);
    return response.text();
}

/** Deletes a finished job at the provider (its copy of the addresses). Failures are only logged. */
export async function deleteListJob(jobId: string): Promise<void> {
    try {
        const url = new URL(`${BULK_URL}/delete/${encodeURIComponent(jobId)}`);
        url.searchParams.set('apikey', requireKey());
        const response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
        if (!response.ok) logger.warn({ status: response.status }, 'Could not delete the email list job at the provider');
    } catch (err) {
        logger.warn({ err: (err as Error).message }, 'Could not delete the email list job at the provider');
    }
}

// ── Key test (Admin › Integrations, INT-07) ───────────────────────────────────────────────────────────────────

export interface QevKeyTest {
    ok: boolean;
    /** ok | invalid_key | out_of_credits | rate_limited | unreachable | provider_error */
    code: string;
    message: string;
    /** From the provider's X-QEV-Remaining-Credits header, when it sends one. */
    remainingCredits: number | null;
}

/** The address a key test checks (one credit). example.com takes no mail, so it is never a real person's mailbox. */
export const KEY_TEST_EMAIL = 'test@example.com';

/** Checks that `apiKey` works by verifying one fixed address. Never throws; the key never appears in the result. */
export async function testQevKey(apiKey: string): Promise<QevKeyTest> {
    const url = new URL(API_URL);
    url.searchParams.set('email', KEY_TEST_EMAIL);
    url.searchParams.set('apikey', apiKey);
    const mask = (text: string) => text.split(apiKey).join('••••').slice(0, 250);
    let response: Response;
    try {
        response = await fetch(url, { signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) });
    } catch (err) {
        return { ok: false, code: 'unreachable', message: `Could not reach QuickEmailVerification (${mask((err as Error).message)}).`, remainingCredits: null };
    }
    const creditsHeader = response.headers.get('x-qev-remaining-credits');
    const remainingCredits = creditsHeader !== null && /^\d+$/.test(creditsHeader.trim()) ? Number(creditsHeader.trim()) : null;
    const body = (await response.json().catch(() => ({}))) as QevResponse;
    if (response.status === 401 || response.status === 403) return { ok: false, code: 'invalid_key', message: 'QuickEmailVerification did not accept this API key.', remainingCredits };
    if (response.status === 402) return { ok: false, code: 'out_of_credits', message: 'The key works, but the account has no credits left.', remainingCredits: remainingCredits ?? 0 };
    if (response.status === 429) return { ok: false, code: 'rate_limited', message: 'QuickEmailVerification is rate limiting this account. Try again in a minute.', remainingCredits };
    if (!response.ok || body.success !== 'true') {
        const text = body.message ? `: ${mask(String(body.message))}` : '';
        const invalid = /api ?key/i.test(String(body.message ?? ''));
        return { ok: false, code: invalid ? 'invalid_key' : 'provider_error', message: invalid ? `QuickEmailVerification did not accept this API key${text}.` : `QuickEmailVerification answered with an error (${response.status}${text}).`, remainingCredits };
    }
    return { ok: true, code: 'ok', message: 'The key works.', remainingCredits };
}
