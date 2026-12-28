import type { NextFunction, Request, Response } from 'express';
import { StatusCodes } from 'http-status-codes';
import { ZodError } from 'zod';
import { Prisma } from '../generated/prisma/client.js';
import { ENV } from '../config/env.js';
import { logger } from '../config/logger.js';
import { auditService } from '../services/audit.service.js';
import type { ApprovalNeed } from '../modules/approvals/approval.core.js';
import type { DuplicatePayload } from '../modules/duplicates/duplicate.types.js';
import { HttpError, type ApiFieldError, type MergedPointer } from '../utils/httpError.js';
import { isTransactionUnavailableError, isWriteConflictError } from '../utils/prismaErrors.js';
import { redactUrl } from '../utils/redactUrl.js';
import { errorPageHtml, isPageNavigation } from './errorPage.js';

// Re-exported so existing imports from this module keep working.
export { HttpError } from '../utils/httpError.js';

/** Error body matching the frontend's `ApiError` (`{ status: 'error', message, code?, errors?, duplicates?, merged?, approval? }`). */
export interface ErrorBody {
    status: 'error';
    message: string;
    code?: string;
    errors?: ApiFieldError[];
    /** 409 DUPLICATE_RECORD / DUPLICATE_WARNING of the duplicate rules (DAT-01): matches and acknowledgement token. */
    duplicates?: DuplicatePayload;
    /** 404 RECORD_MERGED (DAT-02): the live record the requested one was merged into. */
    merged?: MergedPointer;
    /** 409 APPROVAL_REQUIRED of a save that would close a deal as won (CRM-682): why it needs approval. */
    approval?: ApprovalNeed;
}

/** Best-effort list of the columns behind a unique / FK violation; the meta shape varies with driver adapters. */
function constraintFields(error: Prisma.PrismaClientKnownRequestError): string | undefined {
    const meta = error.meta as Record<string, unknown> | undefined;
    const target = meta?.target ?? (meta?.driverAdapterError as { cause?: { constraint?: unknown } } | undefined)?.cause?.constraint;
    if (Array.isArray(target)) return target.join(', ');
    if (typeof target === 'string') return target;
    if (target && typeof target === 'object' && 'fields' in target && Array.isArray(target.fields)) return target.fields.join(', ');
    return undefined;
}

export function fromPrismaError(error: Prisma.PrismaClientKnownRequestError): [number, ErrorBody] | null {
    // Only reached once runInTransaction / runSerializable retries are exhausted.
    if (isWriteConflictError(error)) {
        return [StatusCodes.CONFLICT, {
            status: 'error',
            code: 'WRITE_CONFLICT',
            message: 'This record was changed by another request at the same time. Please try again.',
        }];
    }
    if (isTransactionUnavailableError(error)) {
        return [StatusCodes.SERVICE_UNAVAILABLE, {
            status: 'error',
            code: 'SERVER_BUSY',
            message: 'The server is busy right now. Please try again in a moment.',
        }];
    }
    switch (error.code) {
        case 'P2002': {
            const fields = constraintFields(error);
            // The driver reports the index name (e.g. Organization_organizationName_live_key) or the column list.
            if (fields && /organizationName/i.test(fields)) {
                const message = 'An organization with this name already exists.';
                return [StatusCodes.CONFLICT, {
                    status: 'error',
                    code: 'DUPLICATE_RECORD',
                    message,
                    errors: [{ message, path: ['organizationName'] }],
                }];
            }
            const message = fields ? `A record with the same ${fields} already exists.` : 'A record with these details already exists.';
            return [StatusCodes.CONFLICT, {
                status: 'error',
                code: 'DUPLICATE_RECORD',
                message,
            }];
        }
        case 'P2025':
            return [StatusCodes.NOT_FOUND, { status: 'error', code: 'NOT_FOUND', message: 'The requested record was not found.' }];
        case 'P2003':
            return [StatusCodes.CONFLICT, {
                status: 'error',
                code: 'RELATED_RECORD_CONSTRAINT',
                message: 'This record is linked to another record that does not exist or still references it.',
            }];
        case 'P2000':
            return [StatusCodes.BAD_REQUEST, { status: 'error', code: 'VALUE_TOO_LONG', message: 'A value is too long for its field.' }];
        default:
            return null;
    }
}

/** Express-generated client errors (bad JSON, oversized body) carry `status` + `expose`. */
function isClientHttpError(err: unknown): err is Error & { status: number; expose: boolean; type?: string } {
    return err instanceof Error && typeof (err as { status?: unknown }).status === 'number' && (err as { expose?: unknown }).expose === true;
}

/** One ACCESS_DENIED entry per user + method + path per minute, so a retrying client can't flood the audit log. */
const ACCESS_DENIED_WINDOW_MS = 60_000;
const recentDenials = new Map<string, number>();

/** Records a signed-in user's refused request (role or record-access check) in the audit log. */
function auditAccessDenied(req: Request, message: string): void {
    if (!req.user) return;
    const path = req.originalUrl.split('?')[0].slice(0, 200);
    const key = `${req.user.id}|${req.method}|${path}`;
    const now = Date.now();
    if ((recentDenials.get(key) ?? 0) > now - ACCESS_DENIED_WINDOW_MS) return;
    if (recentDenials.size > 5000) recentDenials.clear();
    recentDenials.set(key, now);
    void auditService.enqueue({
        entityType: 'User',
        entityId: String(req.user.id),
        action: 'ACCESS_DENIED',
        changedBy: req.user.username,
        changes: { method: req.method, path, message },
    });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction): void {
    let statusCode: number = StatusCodes.INTERNAL_SERVER_ERROR;
    let body: ErrorBody = { status: 'error', message: 'Internal Server Error' };

    if (err instanceof HttpError) {
        statusCode = err.statusCode;
        body = { status: 'error', message: err.message, code: err.code, errors: err.errors, duplicates: err.duplicates, merged: err.merged, approval: err.approval };
    } else if (err instanceof ZodError) {
        statusCode = StatusCodes.BAD_REQUEST;
        body = {
            status: 'error',
            code: 'VALIDATION_ERROR',
            message: err.issues[0]?.message ?? 'Validation failed',
            errors: err.issues.map((issue) => ({ message: issue.message, path: issue.path.map(String) })),
        };
    } else if (err instanceof Prisma.PrismaClientKnownRequestError) {
        const mapped = fromPrismaError(err);
        if (mapped) [statusCode, body] = mapped;
        if (statusCode === StatusCodes.SERVICE_UNAVAILABLE) res.setHeader('Retry-After', '2');
    } else if (isClientHttpError(err)) {
        statusCode = err.status;
        body = {
            status: 'error',
            code: err.type === 'entity.parse.failed' ? 'INVALID_JSON' : 'BAD_REQUEST',
            message: err.type === 'entity.parse.failed' ? 'Request body is not valid JSON.' : err.message,
        };
    }

    if (statusCode === StatusCodes.FORBIDDEN) auditAccessDenied(req, body.message);

    if (statusCode >= StatusCodes.INTERNAL_SERVER_ERROR) {
        logger.error({ err, method: req.method, url: redactUrl(req.originalUrl) }, 'Unhandled error');
        // Internals stay out of production responses; development keeps the real message for debugging.
        if (!ENV.IS_PRODUCTION && err instanceof Error && !(err instanceof HttpError)) body.message = err.message;
    } else {
        logger.debug({ statusCode, code: body.code, url: redactUrl(req.originalUrl) }, body.message);
    }

    // A record PDF opened in the browser's own viewer (CRM-578) shows its error as a page.
    if (isPageNavigation(req)) {
        res.status(statusCode).type('html').send(errorPageHtml(statusCode, body.message));
        return;
    }
    res.status(statusCode).json(body);
}

/** 404 for unmatched routes, in the same error shape. */
export function notFoundHandler(req: Request, _res: Response, next: NextFunction): void {
    next(HttpError.notFound(`Route not found: ${req.method} ${redactUrl(req.originalUrl)}`));
}
