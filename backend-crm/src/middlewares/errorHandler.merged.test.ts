import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { describe, it } from 'node:test';
import { recordMergedError } from '../modules/shared/mergedRedirect.js';
import { HttpError } from '../utils/httpError.js';
import { errorHandler } from './errorHandler.js';

/** DAT-02 PR 2: a merged record's 404 carries the pointer to the survivor (`merged`). */

function handle(err: unknown): { status: number; body: Record<string, unknown> } {
    const sent: { status: number; body: Record<string, unknown> } = { status: 0, body: {} };
    const res = {
        setHeader: () => undefined,
        status(code: number) {
            sent.status = code;
            return this;
        },
        json(body: Record<string, unknown>) {
            sent.body = JSON.parse(JSON.stringify(body)) as Record<string, unknown>;
            return this;
        },
    } as unknown as Response;
    errorHandler(err, { method: 'GET', originalUrl: '/api/leads/x' } as unknown as Request, res, () => undefined);
    return sent;
}

describe('error handler: RECORD_MERGED (DAT-02)', () => {
    it('sends 404 with the code and the merged pointer', () => {
        const { status, body } = handle(recordMergedError('lead', { code: 'LD-0002' }, { id: 'S1', code: 'LD-0001' }));
        assert.equal(status, 404);
        assert.equal(body.code, 'RECORD_MERGED');
        assert.deepEqual(body.merged, { module: 'leads', id: 'S1', code: 'LD-0001', fromCode: 'LD-0002' });
    });

    it('leaves other errors without it', () => {
        const { body } = handle(HttpError.notFound('Lead not found'));
        assert.equal(body.merged, undefined);
    });
});
