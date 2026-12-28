import type { ApprovalNeed } from './approval.types';
import type { User } from './auth.types';
import type { DuplicatePayload } from './duplicates.types';

export interface AuthResponse {
    status: string;
    message?: string;
    user: User;
}

/** POST /api/auth/login when the password has expired (SEC-01): no session; choose a new one from this link token. */
export interface PasswordExpiredResponse {
    status: string;
    message?: string;
    passwordExpired: true;
    setPasswordToken: string;
}

export type LoginResponse = AuthResponse | PasswordExpiredResponse;

export interface LogoutResponse {
    status: string;
    message: string;
    /**
     * Sign out while an admin is signed in as someone ("Sign in as", SEC-11c) returns to the admin's own session instead:
     * true with the admin's /me `user` when it was still signed in.
     */
    returnedToAccount?: true;
    user?: User;
}

export interface ApiFieldError {
    message: string;
    path: string[];
}

export interface ApiError {
    message: string;
    status?: number;
    code?: string;
    errors?: ApiFieldError[];
    /** 409 DUPLICATE_RECORD / DUPLICATE_WARNING: the matches, and the token that saves past the warn ones (DAT-01). */
    duplicates?: DuplicatePayload;
    /**
     * 404 RECORD_MERGED (DAT-02): the lead, contact or organization asked for was merged away; `id` / `code` name the
     * surviving record (followed up to 5 merges) and `fromCode` the record asked for. Sent only when the caller can open
     * the survivor (`useMergedRecordRedirect` opens it).
     */
    merged?: { module: string; id: string; code: string; fromCode: string };
    /** 409 APPROVAL_REQUIRED of a save that would close a deal as won (CRM-682): why it needs approval first. */
    approval?: ApprovalNeed;
}

export interface ApiResponse<T> {
    success: boolean;
    data: T;
    message?: string;
}

export interface PaginatedResponse<T> {
    success: boolean;
    data: T[];
    total: number;
    page: number;
    limit: number;
}

export interface PaginationParams {
    page?: number;
    limit?: number;
    search?: string;
    sortBy?: string;
    sortOrder?: 'asc' | 'desc';
    [key: string]: string | number | boolean | undefined;
}
