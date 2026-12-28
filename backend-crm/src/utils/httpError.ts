import { StatusCodes } from 'http-status-codes';
import type { ApprovalNeed } from '../modules/approvals/approval.core.js';
import type { DuplicatePayload } from '../modules/duplicates/duplicate.types.js';

/** One invalid field, matching the frontend's `ApiFieldError`. */
export interface ApiFieldError {
    message: string;
    path: string[];
}

/** Where a merged record went (404 RECORD_MERGED, DAT-02). */
export interface MergedPointer {
    module: string;
    id: string;
    code: string;
    fromCode: string;
}

/** An error with an HTTP status that the error handler returns to the client as-is. */
export class HttpError extends Error {
    statusCode: number;
    code?: string;
    errors?: ApiFieldError[];
    /** 409 DUPLICATE_RECORD / DUPLICATE_WARNING from the duplicate rules: the matches and the acknowledgement token. */
    duplicates?: DuplicatePayload;
    /**
     * 404 RECORD_MERGED (DAT-02): the record asked for was merged into another one the caller can open; `id` / `code` are
     * the live survivor's, `fromCode` the requested record's, so the app can open the survivor instead.
     */
    merged?: MergedPointer;
    /** 409 APPROVAL_REQUIRED of a save that would close a deal as won (CRM-682): why it needs approval, for the form's dialog. */
    approval?: ApprovalNeed;

    constructor(
        message: string,
        statusCode: number = StatusCodes.INTERNAL_SERVER_ERROR,
        options: { code?: string; errors?: ApiFieldError[]; duplicates?: DuplicatePayload; merged?: MergedPointer; approval?: ApprovalNeed } = {},
    ) {
        super(message);
        this.statusCode = statusCode;
        this.code = options.code;
        this.errors = options.errors;
        this.duplicates = options.duplicates;
        this.merged = options.merged;
        this.approval = options.approval;
        Object.setPrototypeOf(this, new.target.prototype);
    }

    static badRequest(message: string, errors?: ApiFieldError[]): HttpError {
        return new HttpError(message, StatusCodes.BAD_REQUEST, { code: 'BAD_REQUEST', errors });
    }

    static unauthorized(message = 'Authentication required'): HttpError {
        return new HttpError(message, StatusCodes.UNAUTHORIZED, { code: 'UNAUTHORIZED' });
    }

    static forbidden(message = 'You do not have permission to perform this action'): HttpError {
        return new HttpError(message, StatusCodes.FORBIDDEN, { code: 'FORBIDDEN' });
    }

    static notFound(message = 'Resource not found'): HttpError {
        return new HttpError(message, StatusCodes.NOT_FOUND, { code: 'NOT_FOUND' });
    }

    static conflict(message: string, errors?: ApiFieldError[]): HttpError {
        return new HttpError(message, StatusCodes.CONFLICT, { code: 'CONFLICT', errors });
    }
}
