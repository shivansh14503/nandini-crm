import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { describe, it } from 'node:test';
import { HttpError } from '../utils/httpError.js';
import { errorHandler } from './errorHandler.js';

/** CRM-578: a record PDF opened in the browser's own viewer shows its error as a page; fetch calls keep the JSON. */
function handle(err: unknown, headers: Record<string, string>) {
    const sent: { status: number; type?: string; html?: string; json?: unknown } = { status: 0 };
    const res = {
        setHeader: () => undefined,
        status(code: number) {
            sent.status = code;
            return this;
        },
        type(value: string) {
            sent.type = value;
            return this;
        },
        send(html: string) {
            sent.html = html;
            return this;
        },
        json(body: unknown) {
            sent.json = body;
            return this;
        },
    } as unknown as Response;
    errorHandler(err, { method: 'GET', originalUrl: '/api/quotations/q1/pdf', headers } as unknown as Request, res, () => undefined);
    return sent;
}

describe('error page for an API address opened as a page (CRM-578)', () => {
    it('shows the message, escaped, on a page with the status', () => {
        const sent = handle(HttpError.badRequest('This quotation needs <approval> first.'), { 'sec-fetch-dest': 'document' });
        assert.equal(sent.status, 400);
        assert.equal(sent.type, 'html');
        assert.equal(sent.json, undefined);
        assert.match(sent.html ?? '', /This quotation needs &lt;approval&gt; first\./);
        assert.doesNotMatch(sent.html ?? '', /<script/);
    });

    it('asks a signed-out user to sign in', () => {
        assert.match(handle(new HttpError('Authentication required', 401), { 'sec-fetch-dest': 'document' }).html ?? '', /Please sign in/);
    });

    it('keeps the JSON envelope for the CRM’s own calls', () => {
        const sent = handle(HttpError.badRequest('Nope'), { 'sec-fetch-dest': 'empty' });
        assert.equal(sent.html, undefined);
        assert.equal((sent.json as { message?: string }).message, 'Nope');
    });
});
