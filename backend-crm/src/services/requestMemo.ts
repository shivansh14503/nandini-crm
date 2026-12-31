import type { Request } from 'express';
import { currentRequest } from './auditContext.js';

/**
 * What one GET request has read already (CRM-759, performance audit E4).
 *
 * A record page's Related panel builds up to eight lists in one request, and each of them read the same reference
 * tables again: every user's name, every country's name and the modules with a Document Series, 20 of the panel's 70
 * statements. `requestMemo(key, loader)` runs `loader()` once per request for `key` and gives every later caller of
 * that request the same result.
 *
 *  - Only a GET (or HEAD) keeps anything: a request that changes nothing can't read its own change late. Any other
 *    request, and code outside a request (jobs, imports, scripts), runs `loader()` every time, as before.
 *  - Nothing outlives the request, so no write has to drop anything: the next request reads afresh.
 *  - For reference data read on the shared client. A read on a transaction's client stays a plain read.
 *  - Callers share one result: read it, never change it. A failed load isn't kept, so the next caller retries it.
 */
const memos = new WeakMap<Request, Map<string, Promise<unknown>>>();

export function requestMemo<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const req = currentRequest();
    if (!req || (req.method !== 'GET' && req.method !== 'HEAD')) return loader();
    let memo = memos.get(req);
    if (!memo) {
        memo = new Map();
        memos.set(req, memo);
    }
    const kept = memo.get(key) as Promise<T> | undefined;
    if (kept) return kept;
    const pending = loader();
    memo.set(key, pending);
    pending.catch(() => memo.delete(key));
    return pending;
}
