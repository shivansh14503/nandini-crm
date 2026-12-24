import type { ValueType } from '@/lib/duplicates/catalog';
import type { DupAction, DuplicateTarget, DupModule, MatchMethod } from '@/lib/duplicates/rules';

/**
 * Duplicate rules (DAT-01, Jira CRM-258): what the API says about a match, in a 409 DUPLICATE_RECORD /
 * DUPLICATE_WARNING (`ApiError.duplicates`) and from POST /api/duplicates/check. Mirrors backend
 * modules/duplicates/duplicate.types.ts (docs/api-plan.md "Duplicates").
 */

/** How one stored value matched: the same value, another way of writing it, the same company name, or similar. */
export type DuplicateMatchKind = 'exact' | 'variant' | 'canonical' | 'fuzzy';

/** What a match can be on: the modules with duplicate rules, and an opportunity's document (one per opportunity, CRM-693). */
export type MatchedModule = DupModule | 'documents';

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
    module: MatchedModule;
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
    /**
     * Read back from an import's history (DAT-04): the record matched is never named there, whoever reads it (`visible`
     * is false, but the reader may well be able to open it).
     */
    redacted?: boolean;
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

// ── Duplicate finder (DAT-02 PR 1, Jira CRM-260): /api/duplicates/finder-rules, /groups, /dismissals (Admin › Data › Duplicates only) ──────

/** The modules whose duplicates can be browsed (and, later, merged): the backend's MERGE_MODULES. */
export const FINDER_MODULES = ['leads', 'contacts', 'organizations'] as const;
export type FinderModule = (typeof FINDER_MODULES)[number];

/** One rule of GET /api/duplicates/finder-rules. Disabled rules are listed too (the finder is a review tool). */
export interface FinderRule {
    id: string;
    label: string;
    method: MatchMethod;
    field: string;
    /** "Same value" rules (CRM-462): the field's form label and kind, for the rule's description. */
    fieldLabel?: string;
    valueType?: ValueType;
    /** False: the rule can't group records (similar names, the unique legal name, no same-module column). */
    supported: boolean;
    /** Why an unsupported rule can't group, e.g. "Names are unique". */
    reason?: string;
    enabled?: boolean;
    /** Where the rule looks; used for the rule's plain-language description. */
    targets?: DuplicateTarget[];
}

/** GET /api/duplicates/finder-rules, normalised by the service. */
export interface FinderRulesResult {
    rules: FinderRule[];
    /** Stored numbers not yet in international format (capped at 1000): they won't group until the backfill runs. */
    phoneBackfillPending: number;
    /** Organizations whose company name keys aren't stored yet (capped at 1000; 0 for other modules): they won't join "Same company name" groups until `npm run orgs:namekeys -- --apply`. */
    nameKeyBackfillPending: number;
}

/** One record of a duplicate group; a member the caller can't open is redacted (only `visible: false`). */
export interface DuplicateGroupMember {
    id?: string;
    visible: boolean;
    code?: string | null;
    name?: string | null;
    organizationName?: string | null;
    ownerName?: string | null;
    status?: string | null;
    createdAt?: string | null;
    mobile?: string | null;
}

/** One group of POST /api/duplicates/groups: records sharing one stored value, oldest first. */
export interface DuplicateGroup {
    /** The stored value they share (phone, email, GST Number, PAN, company name key). */
    key: string;
    size: number;
    /** Admin view only: members the caller can't open. */
    hiddenCount: number;
    /** More than 50 records share the value: only the first 50 are listed, and only "Ignore this value" is offered. */
    oversized: boolean;
    members: DuplicateGroupMember[];
}

/** `admin`: every group, hidden members redacted (Data admins; the finder is admin-only, so this is what the page gets). `own`: groups with 2+ records the caller can open. */
export type DuplicateFinderView = 'admin' | 'own';

export interface DuplicateGroupsPage {
    groups: DuplicateGroup[];
    /** Set while more groups may follow, even when this page came back short or empty. */
    nextCursor: string | null;
    /** Groups dropped from this page because every pair in them was marked "Not duplicates". */
    hiddenByDismissal: number;
    view: DuplicateFinderView;
}

export interface DuplicateGroupsRequest {
    module: FinderModule;
    ruleId: string;
    cursor?: string;
    limit?: number;
}

/** POST /api/duplicates/dismissals body: every pair of `ids` (2–25), or one value of a rule (Data admins only). */
export type DismissDuplicatesBody =
    | { module: FinderModule; kind: 'pair'; ids: string[]; /** Informational: the rule the pair was dismissed from. */ ruleId?: string }
    | { module: FinderModule; kind: 'value'; ruleId: string; value: string };

/** One row of GET /api/duplicates/dismissals (Data admins). */
export interface DuplicateDismissal {
    id: string;
    module: FinderModule;
    kind: 'pair' | 'value';
    /** `value`: the rule; `pair`: the rule it was dismissed from, when known. */
    ruleId?: string | null;
    ruleLabel?: string | null;
    /** `pair`: the two records, in id order (redacted when the reader can't open one). */
    records?: DuplicateGroupMember[];
    /** `value`: the ignored value as the rule compares it (E.164 number, lower-cased email…). */
    value?: string | null;
    dismissedBy: string;
    dismissedByName?: string | null;
    dismissedAt: string;
}

export interface DuplicateDismissalsPage {
    items: DuplicateDismissal[];
    nextCursor: string | null;
}

/**
 * GET /api/duplicates/rule-fields: a field an enabled duplicate rule is on (CRM-462): its form label, whether it is a
 * custom field (`customFields.<key>` on the form), and for "Same value" fields how it holds its value.
 */
export interface DuplicateRuleField {
    key: string;
    label: string;
    custom: boolean;
    valueType?: ValueType;
}
