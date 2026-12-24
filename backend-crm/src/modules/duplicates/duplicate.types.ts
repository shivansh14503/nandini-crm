import type { DupAction, DuplicateRule, DupModule, MatchMethod } from './core/rules.js';
import type { CandidateRow } from './duplicate.candidates.js';
import type { MatchKind } from './match/normalise.js';

/** What a match can be on: the modules with duplicate rules, and an opportunity's document (one per opportunity, CRM-693). */
export type MatchedModule = DupModule | 'documents';

/**
 * Duplicate rules (DAT-01): what a client sees of a match, in a 409 (`duplicates`) and from POST /api/duplicates/check.
 * Same fields as frontend `types/duplicates.types.ts` (docs/api-plan.md "Duplicates").
 */
export interface DuplicateMatchDto {
    /** Opaque (22 characters): what an acknowledgement token covers. */
    ref: string;
    ruleId: string;
    ruleLabel: string;
    action: DupAction;
    /** The save goes ahead with this match (the user confirmed it, or the channel accepts warn matches). */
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
    matchKind: MatchKind;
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
}

/** The `duplicates` block of a 409 DUPLICATE_RECORD / DUPLICATE_WARNING. */
export interface DuplicatePayload {
    /** Resend it in `X-Duplicate-Ack` to save despite the warn matches; null on DUPLICATE_RECORD. */
    ackToken: string | null;
    expiresAt: string | null;
    /** At most 5 per rule, blocks first. */
    matches: DuplicateMatchDto[];
    /** Matches found beyond the 5 per rule listed. */
    moreCount: number;
}

/**
 * One acknowledged match, kept on the save's audit entry as `_duplicatesAcknowledged`. A match the saver couldn't open
 * keeps no id or number (the 409 never named it either), and the record's trail serves id / code only to audit admins.
 */
export interface AckEntry {
    ruleId: string;
    module: DupModule;
    /** Null when the saver couldn't open the matched record. */
    id: string | null;
    /** The record's number when its module shows numbers and the saver could open it; else null. */
    code: string | null;
    /** Whether the saver could open the matched record. */
    visible: boolean;
    field: string;
    value: string;
}

/** One match the engine found: a rule, the saved record's value, and the record it matched. */
export interface DuplicateHit {
    rule: DuplicateRule;
    /** The saved record's module and field. */
    subjectModule: DupModule;
    field: string;
    /** The user's value, normalised for display (E.164, lower-cased email, trimmed name). */
    value: string;
    /** The key it was matched / locked on. */
    key: string;
    target: CandidateRow;
    matchKind: MatchKind;
    score?: number;
    /** Whether the user may open the matched record. */
    visible: boolean;
    ref: string;
}
