import type { DupAction, DupModule, MatchMethod } from '@/lib/duplicates/rules';

/**
 * Duplicate rules (DAT-01, Jira CRM-258): what the API says about a match, in a 409 DUPLICATE_RECORD /
 * DUPLICATE_WARNING (`ApiError.duplicates`) and from POST /api/duplicates/check. Mirrors backend
 * modules/duplicates/duplicate.types.ts (docs/api-plan.md "Duplicates").
 */

/** How one stored value matched: the same value, another way of writing it, the same company name, or similar. */
export type DuplicateMatchKind = 'exact' | 'variant' | 'canonical' | 'fuzzy';

export interface DuplicateMatch {
    /** Opaque (22 characters): what an acknowledgement token covers. */
    ref: string;
    ruleId: string;
    ruleLabel: string;
    action: DupAction;
    /** The save goes ahead with this match (the user confirmed it). */
    acknowledged: boolean;
    /** The saved record's field and its label. */
    field: string;
    fieldLabel: string;
    method: MatchMethod;
    /** The user's own value, normalised (E.164 number, lower-cased email…). */
    value: string;
    /** The module of the record matched, and its column that matched. */
    module: DupModule;
    matchedField: string;
    matchKind: DuplicateMatchKind;
    /** Similar names only. */
    score?: number | null;
    /** False when the user may not open the record: then none of the fields below are sent. */
    visible: boolean;
    id?: string;
    /** Only for modules whose record numbers are shown (Document Series). */
    code?: string | null;
    name?: string;
    organizationName?: string | null;
    ownerName?: string | null;
    deleted?: boolean;
}

/** The `duplicates` block of a 409 DUPLICATE_RECORD / DUPLICATE_WARNING. */
export interface DuplicatePayload {
    /** Resend it in `X-Duplicate-Ack` to save despite the warn matches; null on DUPLICATE_RECORD. */
    ackToken: string | null;
    expiresAt: string | null;
    /** At most 5 per rule, blocks first. */
    matches: DuplicateMatch[];
    /** Matches found beyond the 5 per rule listed. */
    moreCount: number;
}

/** POST /api/duplicates/check response. */
export interface DuplicateCheckResult {
    /** Every action (Block / Warn / Allow); matches the caller can't open are redacted. */
    matches: DuplicateMatch[];
    /** Covers the warn matches (the save re-verifies it). */
    ackToken: string | null;
    expiresAt: string | null;
    /** Each field's values as the rules compare them (E.164, lower-cased email…). */
    normalised: Record<string, string[]>;
}

/** POST /api/duplicates/check body: field values are a string, or a list (emails). */
export interface DuplicateCheckRequest {
    module: DupModule;
    recordId?: string;
    values: Record<string, string | string[]>;
    excludeRecords?: { module: DupModule; id: string }[];
}

/** POST /api/admin/duplicate-rules/test response (every action). */
export interface DuplicateRulesTestResult {
    normalised: Record<string, string[]>;
    matches: DuplicateMatch[];
}
