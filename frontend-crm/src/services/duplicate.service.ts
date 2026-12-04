import type { DuplicateRule, DupModule } from '../lib/duplicates/rules';
import type { ApiResponse } from '../types/api.types';
import type { DuplicateCheckRequest, DuplicateCheckResult, DuplicatePayload, DuplicateRulesTestResult } from '../types/duplicates.types';
import { ApiClientError, apiClient } from './apiClient';

/**
 * Duplicate rules (DAT-01, Jira CRM-258). Matching runs only on the server: the forms ask POST /api/duplicates/check
 * while the user types, and a save answers 409 DUPLICATE_WARNING (the user may save anyway, resending the
 * `ackToken` in `X-Duplicate-Ack`) or 409 DUPLICATE_RECORD (refused). See docs/system-design.md §3.11 / §8.17.
 */

export const DUPLICATE_WARNING = 'DUPLICATE_WARNING';
export const DUPLICATE_RECORD = 'DUPLICATE_RECORD';

/** A 409 DUPLICATE_WARNING: the matches can be confirmed ("Save anyway") with `details.duplicates.ackToken`. */
export function isDuplicateWarning(err: unknown): err is ApiClientError & { details: { duplicates: DuplicatePayload } } {
    return err instanceof ApiClientError && err.details?.code === DUPLICATE_WARNING && !!err.details.duplicates;
}

/** A 409 DUPLICATE_RECORD: a block rule (or a database unique index) refused the save. */
export function isDuplicateBlock(err: unknown): err is ApiClientError {
    return err instanceof ApiClientError && err.details?.code === DUPLICATE_RECORD;
}

export const duplicateService = {
    /** POST /api/duplicates/check: what a save would find for these values (every action; never cached). */
    async check(body: DuplicateCheckRequest, signal?: AbortSignal): Promise<DuplicateCheckResult> {
        return (await apiClient.post<ApiResponse<DuplicateCheckResult>>('/api/duplicates/check', body, { signal })).data;
    },

    /** POST /api/admin/duplicate-rules/test (Data admins): the matches `values` get under a draft rule list. */
    async testRules(body: { module: DupModule; values: Record<string, string | string[]>; rules?: DuplicateRule[] }, signal?: AbortSignal): Promise<DuplicateRulesTestResult> {
        return (await apiClient.post<ApiResponse<DuplicateRulesTestResult>>('/api/admin/duplicate-rules/test', body, { signal })).data;
    },
};
