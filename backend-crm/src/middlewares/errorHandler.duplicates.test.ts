import assert from 'node:assert/strict';
import type { Request, Response } from 'express';
import { describe, it } from 'node:test';
import { Prisma } from '../generated/prisma/client.js';
import { DuplicateError } from '../modules/duplicates/duplicate.errors.js';
import type { DuplicatePayload } from '../modules/duplicates/duplicate.types.js';
import { errorHandler, fromPrismaError } from './errorHandler.js';

/** Runs the error handler and returns the status and JSON body it sent. */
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
    const req = { method: 'POST', originalUrl: '/api/contacts' } as unknown as Request;
    errorHandler(err, req, res, () => undefined);
    return sent;
}

describe('error handler: duplicate rules (DAT-01)', () => {
    it('sends the duplicates payload with the 409', () => {
        const duplicates: DuplicatePayload = {
            ackToken: 'v1.x.y',
            expiresAt: '2026-12-04T10:15:00.000Z',
            matches: [
                {
                    ref: 'a'.repeat(22),
                    ruleId: 'contacts.mobile',
                    ruleLabel: 'Same mobile number',
                    action: 'warn',
                    acknowledged: false,
                    field: 'mobile',
                    fieldLabel: 'Mobile',
                    method: 'phone',
                    value: '+919811234567',
                    module: 'leads',
                    matchedField: 'mobile',
                    matchKind: 'exact',
                    visible: false,
                },
            ],
            moreCount: 0,
        };
        const message = "Mobile +919811234567 is already on a lead you can't open.";
        const { status, body } = handle(new DuplicateError(message, 'DUPLICATE_WARNING', [{ message, path: ['mobile'] }], duplicates, []));
        assert.equal(status, 409);
        assert.deepEqual(body, { status: 'error', message, code: 'DUPLICATE_WARNING', errors: [{ message, path: ['mobile'] }], duplicates });
    });

    it('leaves other errors without a duplicates key', () => {
        assert.equal('duplicates' in handle(new Error('x')).body, false);
    });

    it("marks partnerName on the partner name index's P2002", () => {
        const err = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test', meta: { target: 'PartnerCompany_partnerName_key' } });
        const [status, body] = fromPrismaError(err)!;
        assert.equal(status, 409);
        assert.equal(body.code, 'DUPLICATE_RECORD');
        assert.deepEqual(body.errors?.[0].path, ['partnerName']);
        const other = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', { code: 'P2002', clientVersion: 'test', meta: { target: 'Product_productCode_key' } });
        assert.equal(fromPrismaError(other)![1].errors, undefined);
    });
});
