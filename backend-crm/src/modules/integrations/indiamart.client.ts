/**
 * IndiaMART's Lead Manager Pull API (CRM Listing v2; admin plan INT-01, Jira CRM-282):
 * `GET https://mapi.indiamart.com/wservce/crm/crmListing/v2/?glusr_crm_key=…&start_time=…&end_time=…`.
 *
 * - Times are IST wall clock, `DD-Mon-YYYYHH:MM:SS` (e.g. `01-Jan-202209:00:00`); both or neither.
 * - At most 7 days per call, only the last 365 days, and at least 5 minutes between calls with one key (429 otherwise;
 *   more than 5 calls in a minute blocks the key for 15 minutes). Every call here names its window: a call without one
 *   moves IndiaMART's own "last access" marker.
 * - Envelope `{ CODE, STATUS, MESSAGE, TOTAL_RECORDS, RESPONSE: [...] }`: 200 leads, 204 none in the window, 401 wrong
 *   or expired key (a key unused for 7 days expires), 429 too soon, 400 bad window, 500 IndiaMART's error.
 *
 * The key travels only in the query string of this call: it is never logged and never in an error text.
 */

export const INDIAMART_URL = 'https://mapi.indiamart.com/wservce/crm/crmListing/v2/';
export const MAX_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
export const MIN_CALL_GAP_MS = 5 * 60 * 1000;
export const HISTORY_DAYS = 365;
const TIMEOUT_MS = 30_000;
const IST_OFFSET_MS = (5 * 60 + 30) * 60 * 1000;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One enquiry as IndiaMART sends it (fields are strings; any may be missing or empty). */
export interface IndiamartEnquiry {
    UNIQUE_QUERY_ID: string;
    QUERY_TYPE?: string;
    QUERY_TIME?: string;
    SENDER_NAME?: string;
    SENDER_MOBILE?: string;
    SENDER_EMAIL?: string;
    SUBJECT?: string;
    SENDER_COMPANY?: string;
    SENDER_ADDRESS?: string;
    SENDER_CITY?: string;
    SENDER_STATE?: string;
    SENDER_PINCODE?: string;
    SENDER_COUNTRY_ISO?: string;
    SENDER_MOBILE_ALT?: string;
    SENDER_PHONE?: string;
    SENDER_PHONE_ALT?: string;
    SENDER_EMAIL_ALT?: string;
    QUERY_PRODUCT_NAME?: string;
    QUERY_MESSAGE?: string;
    QUERY_MCAT_NAME?: string;
    CALL_DURATION?: string;
    RECEIVER_MOBILE?: string;
}

export type IndiamartCallCode = 'ok' | 'invalid_key' | 'expired_key' | 'rate_limited' | 'bad_request' | 'provider_error' | 'unreachable';

export type IndiamartCallResult = { ok: true; enquiries: IndiamartEnquiry[] } | { ok: false; code: Exclude<IndiamartCallCode, 'ok'>; message: string };

/** `DD-Mon-YYYYHH:MM:SS` in IST (no DST: a fixed +05:30). */
export function indiamartTime(at: Date): string {
    const d = new Date(at.getTime() + IST_OFFSET_MS);
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${pad(d.getUTCDate())}-${MONTHS[d.getUTCMonth()]}-${d.getUTCFullYear()}${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** QUERY_TIME (`YYYY-MM-DD HH:MM:SS`, IST) as an instant; null when it isn't one. */
export function parseQueryTime(text: string | undefined): Date | null {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/.exec((text ?? '').trim());
    if (!m) return null;
    const utc = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), Number(m[6] ?? 0)) - IST_OFFSET_MS;
    return Number.isNaN(utc) ? null : new Date(utc);
}

const MESSAGES: Record<Exclude<IndiamartCallCode, 'ok'>, string> = {
    invalid_key: 'IndiaMART says the key is wrong. Copy the Pull API key again from IndiaMART Lead Manager › Import/Export Leads › Pull API.',
    expired_key: 'IndiaMART says the key has expired (a key unused for 7 days, or replaced by a newer one). Generate a new key in IndiaMART Lead Manager and save it here.',
    rate_limited: 'IndiaMART allows one call every 5 minutes. The next pull tries again.',
    bad_request: 'IndiaMART refused the time window.',
    provider_error: 'IndiaMART had an error. The next pull tries again.',
    unreachable: 'IndiaMART could not be reached. The next pull tries again.',
};

const text = (value: unknown): string => (typeof value === 'string' ? value : value === null || value === undefined ? '' : String(value));

/** The envelope's outcome (pure). IndiaMART's own message is kept short and never carries the key. */
export function readEnvelope(body: unknown, httpStatus: number): IndiamartCallResult {
    const env = (body && typeof body === 'object' ? body : {}) as Record<string, unknown>;
    const code = Number(env.CODE ?? httpStatus);
    const providerText = text(env.MESSAGE).replace(/glusr_crm_key=[^&\s]*/gi, 'glusr_crm_key=***').slice(0, 160);
    const fail = (c: Exclude<IndiamartCallCode, 'ok'>): IndiamartCallResult => ({ ok: false, code: c, message: providerText && c === 'bad_request' ? `${MESSAGES[c]} ${providerText}` : MESSAGES[c] });
    if (code === 200) {
        const list = Array.isArray(env.RESPONSE) ? env.RESPONSE : [];
        const enquiries = list.filter((e): e is IndiamartEnquiry => Boolean(e && typeof e === 'object' && text((e as Record<string, unknown>).UNIQUE_QUERY_ID).trim()));
        return { ok: true, enquiries: enquiries.map((e) => ({ ...e, UNIQUE_QUERY_ID: text(e.UNIQUE_QUERY_ID).trim() })) };
    }
    if (code === 204) return { ok: true, enquiries: [] };
    if (code === 401) return fail(/expire|no longer in use|generated on/i.test(providerText) ? 'expired_key' : 'invalid_key');
    if (code === 429) return fail('rate_limited');
    if (code === 400) return fail('bad_request');
    return fail('provider_error');
}

export interface ClientDeps {
    fetch: typeof fetch;
}

/** One call for the enquiries IndiaMART received in [start, end] (≤ 7 days). Never throws. */
export async function fetchEnquiries(apiKey: string, start: Date, end: Date, deps: ClientDeps = { fetch }): Promise<IndiamartCallResult> {
    const url = new URL(INDIAMART_URL);
    url.searchParams.set('glusr_crm_key', apiKey);
    url.searchParams.set('start_time', indiamartTime(start));
    url.searchParams.set('end_time', indiamartTime(end));
    let res: Response;
    try {
        res = await deps.fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
        return { ok: false, code: 'unreachable', message: MESSAGES.unreachable };
    }
    let body: unknown = null;
    try {
        body = await res.json();
    } catch {
        // Not JSON (an error page): judged by the HTTP status.
    }
    return readEnvelope(body, res.status);
}
