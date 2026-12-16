import type { Request } from 'express';
import { escapeHtml } from '../modules/notifications/morningSummary.render.js';

/**
 * Errors of an API address the browser opened as a page (CRM-578: a record PDF opens straight in the browser's own PDF
 * viewer, `GET /api/<module>/:id/pdf`): a short page with the message instead of the JSON envelope the CRM's own
 * screens read. The browser says so itself (`Sec-Fetch-Dest: document`), so fetch calls keep getting JSON.
 */
export function isPageNavigation(req: Pick<Request, 'headers'>): boolean {
    return req.headers?.['sec-fetch-dest'] === 'document';
}

/** The page: the message, and what to do next. Light and dark like the CRM, no scripts or outside files. */
export function errorPageHtml(statusCode: number, message: string): string {
    const title = statusCode === 401 ? 'Please sign in' : statusCode === 429 ? 'Too many requests' : 'This can’t be opened';
    const next = statusCode === 401 ? 'Sign in to the CRM in another tab, then reload this page.' : 'Close this tab and try again from the CRM.';
    return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title>
<style>
:root{color-scheme:light dark}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;padding:16px;box-sizing:border-box;background:#EEF2F7;color:#0F172A;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif}
main{max-width:520px;width:100%;background:#FFFFFF;border:1px solid #E2E8F0;border-radius:12px;padding:24px;box-sizing:border-box;overflow-wrap:anywhere}
h1{margin:0 0 8px;font-size:18px}p{margin:0 0 8px}.muted{color:#64748B;font-size:13px;margin:0}
@media (prefers-color-scheme:dark){body{background:#0B1120;color:#F1F5F9}main{background:#151E2E;border-color:#2A3649}.muted{color:#94A3B8}}
</style></head>
<body><main><h1>${escapeHtml(title)}</h1><p>${escapeHtml(message)}</p><p class="muted">${escapeHtml(next)}</p></main></body></html>`;
}
