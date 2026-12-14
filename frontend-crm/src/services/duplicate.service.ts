import type { DuplicateRule, DupModule } from '../lib/duplicates/rules';
import type { ApiResponse } from '../types/api.types';
import type {
    DismissDuplicatesBody,
    DuplicateCheckRequest,
    DuplicateCheckResult,
    DuplicateDismissalsPage,
    DuplicateGroupsPage,
    DuplicateGroupsRequest,
    DuplicatePayload,
    DuplicateRuleField,
    DuplicateRulesTestResult,
    FinderModule,
    FinderRulesResult,
} from '../types/duplicates.types';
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

    /** GET /api/duplicates/rule-fields: the fields the module's enabled rules are on (the forms check them as typed). */
    async ruleFields(module: DupModule, signal?: AbortSignal): Promise<DuplicateRuleField[]> {
        const payload = (await apiClient.get<ApiResponse<{ fields?: DuplicateRuleField[] }>>('/api/duplicates/rule-fields', { params: { module }, signal })).data;
        return payload?.fields ?? [];
    },

    /** POST /api/admin/duplicate-rules/test (Data admins): the matches `values` get under a draft rule list. */
    async testRules(body: { module: DupModule; values: Record<string, string | string[]>; rules?: DuplicateRule[] }, signal?: AbortSignal): Promise<DuplicateRulesTestResult> {
        return (await apiClient.post<ApiResponse<DuplicateRulesTestResult>>('/api/admin/duplicate-rules/test', body, { signal })).data;
    },

    // ── Duplicate finder (DAT-02 PR 1, Admin › Data › Duplicates only): browse groups, "Not duplicates", ignored values ──

    /** GET /api/duplicates/finder-rules: the module's rules, which of them can group records, and the backfill hints. */
    async finderRules(module: FinderModule, signal?: AbortSignal): Promise<FinderRulesResult> {
        const payload = (await apiClient.get<ApiResponse<Partial<FinderRulesResult>>>('/api/duplicates/finder-rules', { params: { module }, signal })).data;
        return {
            rules: payload?.rules ?? [],
            phoneBackfillPending: Number(payload?.phoneBackfillPending) || 0,
            nameKeyBackfillPending: Number(payload?.nameKeyBackfillPending) || 0,
        };
    },

    /** POST /api/duplicates/groups: one page of groups of records sharing a value under one rule (values stay out of URLs). */
    async groups(body: DuplicateGroupsRequest, signal?: AbortSignal): Promise<DuplicateGroupsPage> {
        const page = (await apiClient.post<ApiResponse<DuplicateGroupsPage>>('/api/duplicates/groups', body, { signal })).data;
        return { groups: page?.groups ?? [], nextCursor: page?.nextCursor ?? null, hiddenByDismissal: page?.hiddenByDismissal ?? 0, view: page?.view ?? 'admin' };
    },

    /** POST /api/duplicates/dismissals: "Not duplicates" (every pair of the ids) or "Ignore this value" (Data admins). */
    async dismiss(body: DismissDuplicatesBody): Promise<{ created: number }> {
        return (await apiClient.post<ApiResponse<{ created: number }>>('/api/duplicates/dismissals', body)).data;
    },

    /** GET /api/duplicates/dismissals (Data admins): what was marked "Not duplicates" or ignored, newest first. */
    async dismissals(module: FinderModule, cursor?: string | null, signal?: AbortSignal): Promise<DuplicateDismissalsPage> {
        const params: Record<string, string> = { module };
        if (cursor) params.cursor = cursor;
        const page = (await apiClient.get<ApiResponse<DuplicateDismissalsPage>>('/api/duplicates/dismissals', { params, signal })).data;
        return { items: page?.items ?? [], nextCursor: page?.nextCursor ?? null };
    },

    /** DELETE /api/duplicates/dismissals/:id: the pair (or value) shows up as possible duplicates again. */
    async undismiss(id: string): Promise<void> {
        await apiClient.delete<unknown>(`/api/duplicates/dismissals/${encodeURIComponent(id)}`);
    },
};
