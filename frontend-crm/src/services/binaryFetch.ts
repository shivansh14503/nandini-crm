import { ENV } from '../config/env';
import type { ApiError } from '../types/api.types';
import { ApiClientError, assertSessionNotOnHold, notifyApiError, setAuditHeaders } from './apiClient';

/** `attachment; filename="a.pdf"; filename*=UTF-8''a%20b.pdf` → `a b.pdf` (RFC 5987 form preferred). */
export function parseContentDispositionFileName(header: string | null, fallback: string): string {
    if (!header) return fallback;
    const star = /filename\*\s*=\s*UTF-8''([^;]+)/i.exec(header);
    if (star) {
        try {
            return decodeURIComponent(star[1].trim());
        } catch {
            // fall through to the plain filename
        }
    }
    const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
    return plain ? plain[1].trim() : fallback;
}

async function parseError(response: Response): Promise<ApiClientError> {
    let details: ApiError = { message: `HTTP ${response.status}: ${response.statusText}`, status: response.status };
    const type = response.headers.get('Content-Type') ?? '';
    if (type.includes('application/json')) {
        try {
            const body = (await response.json()) as Partial<ApiError>;
            details = { ...details, ...body, message: body.message || details.message, status: response.status };
        } catch {
            // keep the generic message
        }
    }
    if (response.status === 429) {
        const retry = response.headers.get('Retry-After');
        if (retry && !details.message.includes('second')) details.message = `${details.message} (retry in ${retry} s)`;
    }
    return new ApiClientError(details.message, response.status, details);
}

/**
 * Fetch for non-JSON responses (PDFs, export files). Same base URL, cookies and error shape as apiClient, so
 * errors surface as ApiClientError with the API's `{ message, code, errors }` envelope.
 */
export async function fetchBinary(
    endpoint: string,
    init: RequestInit & { accept: string },
    opts: { signal?: AbortSignal; timeoutMs: number; timeoutMessage: string }
): Promise<Response> {
    const { signal } = opts;
    assertSessionNotOnHold();
    const { accept, ...rest } = init;
    const headers = new Headers(rest.headers);
    setAuditHeaders(headers);
    headers.set('Accept', `${accept}, application/json`);
    if (rest.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
    const timeout = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function' ? AbortSignal.timeout(opts.timeoutMs) : undefined;
    const combined = signal && timeout && typeof AbortSignal.any === 'function' ? AbortSignal.any([signal, timeout]) : (signal ?? timeout);
    let response: Response;
    try {
        response = await fetch(`${ENV.API_URL}${endpoint}`, { ...rest, headers, credentials: 'include', signal: combined });
    } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        if (err instanceof DOMException && err.name === 'TimeoutError') {
            throw new ApiClientError(opts.timeoutMessage, 408, { message: opts.timeoutMessage, status: 408 });
        }
        throw new ApiClientError('Could not reach the server. Check your connection and try again.', undefined, { message: 'Network error' });
    }
    if (!response.ok) {
        // Same app-wide handling as apiClient (a 401 ends the session).
        const error = await parseError(response);
        notifyApiError(error);
        throw error;
    }
    return response;
}
