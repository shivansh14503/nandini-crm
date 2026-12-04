import type { FinderModule } from './duplicates.types';

/**
 * Record merge (DAT-02 PR 2 / PR 3, Jira CRM-260): what /api/record-merge sends and takes. Mirrors backend
 * modules/record-merge (docs/api-plan.md §2.10). Admin › Data › Duplicates is the only place that merges (owner
 * decision 2026-12-04): nothing on forms, record drawers or lists.
 */

/** Leads, contacts and organizations only; a record merges only with a record of the same module. */
export type MergeModule = FinderModule;

/** Which of the two records a field (or a group of fields) comes from. */
export type MergeSide = 'survivor' | 'loser';

/** A blocker (the merge is refused, 400 MERGE_NOT_ALLOWED) or a warning (shown, the merge may go ahead). */
export interface MergeIssue {
    code: string;
    message: string;
    /** The field the issue is about, when there is one. */
    field?: string;
}

/** One field of the compare table. Values are as stored (the server writes only stored values). */
export interface MergePreviewField {
    key: string;
    label: string;
    /** The form field type (text, textarea, date, select, checkbox…). */
    type: string;
    /** The form section the field sits in. */
    section: string;
    /** Set when the field is picked together with others (an address, the lead source, the GST block…). */
    group?: string;
    survivorValue: unknown;
    loserValue: unknown;
    differs: boolean;
    /** False: shown, but the survivor's value stays (with `reason`). */
    pickable: boolean;
    reason?: string;
}

/** Fields picked whole (an address; value groups such as the lead source or bank details). */
export interface MergePreviewGroup {
    key: string;
    label: string;
    keys: string[];
    differs: boolean;
}

/** Lead `mobile`, `otherPhone`; contact `mobile`, `officePhone`, `phone3`-`phone5`; organizations have none. */
export type PhoneSlot = string;

export interface MergePhoneOption {
    /** The stored number (E.164 when one of the records holds that form). */
    value: string;
    display: string;
    from: MergeSide;
}

export interface MergePreviewPhones {
    slots: PhoneSlot[];
    /** The distinct numbers of both records (`9811…` and `+91 9811…` are one option). */
    options: MergePhoneOption[];
    defaults: Record<PhoneSlot, string | null>;
    /** Slot labels, when the server sends them ("Mobile", "Office Phone"…). */
    labels?: Record<PhoneSlot, string>;
    /** Slots that must stay filled (contact Mobile). */
    required?: PhoneSlot[];
}

export interface MergePreviewEmail {
    /** EntityEmail id. */
    id: string;
    email: string;
    from: MergeSide;
    isPrimary: boolean;
    isOptedOut: boolean;
    isInvalidBounce: boolean;
    verificationStatus?: string | null;
    /** A loser address the survivor already holds: the id of the survivor's row it merges into. */
    collidesWith?: string;
}

/** What moves from the loser to the survivor, per link (`Opportunity.organizationId`…), counts only. */
export interface MergeRelatedCount {
    relation: string;
    label: string;
    count: number;
}

/** POST /api/record-merge/preview. */
export interface MergePreview {
    survivor: Record<string, unknown>;
    loser: Record<string, unknown>;
    /** `updatedAt` of each record when previewed; the merge is refused (409 MERGE_STALE) when either changed since. */
    versions: { survivor: string; loser: string };
    fields: MergePreviewField[];
    groups: MergePreviewGroup[];
    phones?: MergePreviewPhones;
    emails: MergePreviewEmail[];
    /** The pick of every field and group key (field keys, group keys, `customFields.<key>`). */
    defaults: Record<string, MergeSide>;
    related: MergeRelatedCount[];
    estimatedRows: number;
    /** `job`: above the inline limit, the related records move in the background (202). */
    mode: 'inline' | 'job';
    blockers: MergeIssue[];
    warnings: MergeIssue[];
    /** The converted lead; else the record with more related records; else the oldest. */
    suggestedSurvivorId: string;
}

/** POST /api/record-merge body. */
export interface MergeRequest {
    module: MergeModule;
    survivorId: string;
    loserId: string;
    /** Field keys, group keys and `customFields.<key>`; a missing key keeps the survivor's value. */
    picks: Record<string, MergeSide>;
    phones?: Partial<Record<PhoneSlot, string | null>>;
    emails?: { leaveOnLoser?: string[]; primaryId?: string };
    /** Organizations only (default true): leads and opportunities naming the loser get the survivor's name. */
    renameNameLinks?: boolean;
    versions: { survivor: string; loser: string };
}

/** 200: merged in the request. 202: the related records move in the background; poll GET /:mergeId. */
export type MergeResult =
    | { mergeId: string; status: 'done'; survivor?: Record<string, unknown> }
    | { mergeId: string; status: 'running' };

export type RecordMergeStatus = 'running' | 'done' | 'failed' | 'undoing' | 'undone' | 'undo_failed';

/** A merge in progress (merging or undoing): poll it until it settles. */
export const isMergeActive = (status: RecordMergeStatus | string | null | undefined): boolean => status === 'running' || status === 'undoing';

/** One side of a merge as it was at merge time. */
export interface MergeRecordRef {
    id: string;
    code?: string | null;
    label?: string | null;
}

/** One survivor field the merge changed (`customFields.<key>` for custom fields). */
export interface MergeFieldChange {
    key: string;
    label?: string;
    before: unknown;
    after: unknown;
}

/** One merge: a row of the history (GET /api/record-merge) and its details (GET /api/record-merge/:mergeId). */
export interface RecordMergeDto {
    id: string;
    module: MergeModule;
    survivorId: string;
    loserId: string;
    survivor?: MergeRecordRef | null;
    loser?: MergeRecordRef | null;
    status: RecordMergeStatus;
    mode: 'inline' | 'job';
    phase?: string | null;
    estimatedRows: number;
    movedRows: number;
    /** `{ "<Table>.<column>": n }` */
    counts?: Record<string, number> | null;
    /** The same counts with a readable label each (`Opportunity.organizationId` → "Opportunities"), largest first. */
    related?: MergeRelatedCount[];
    /** The survivor's changed fields (details only). */
    fields?: MergeFieldChange[] | null;
    /** The merged-away record as it was at merge time (details only). */
    loserSnapshot?: Record<string, unknown> | null;
    requestedBy: string;
    requestedByName?: string | null;
    createdAt: string;
    finishedAt?: string | null;
    undoneAt?: string | null;
    undoneBy?: string | null;
    undoneByName?: string | null;
    error?: string | null;
}

/** One row the merge changed (the manifest, GET /api/record-merge/:mergeId?moves=1). */
export interface RecordMergeMove {
    id: string;
    /** `repoint` (a link moved), `deleted` (a colliding row removed), `field` (a value changed), `json` / `text` (a template or name-only link). */
    kind: 'repoint' | 'deleted' | 'field' | 'json' | 'text';
    table: string;
    rowId: string;
    column: string;
    oldValue: string | null;
    newValue: string | null;
    /** The label the same write replaced (an organization or contact name), or an email's address. */
    oldName: string | null;
    oldCode: string | null;
}

export interface RecordMergeMovesPage {
    items: RecordMergeMove[];
    nextCursor: string | null;
}

export interface RecordMergeHistoryPage {
    items: RecordMergeDto[];
    nextCursor: string | null;
}

/** `ready`: still what the merge wrote (ticked). `conflict`: changed since (unticked). `already`: back already. `blocked`: no longer a field. */
export type MergeUndoFieldStatus = 'ready' | 'conflict' | 'already' | 'blocked';

export interface MergeUndoField {
    key: string;
    label: string;
    /** The survivor's value before the merge (what undo puts back). */
    before: unknown;
    /** What the merge wrote. */
    after: unknown;
    /** The survivor's value now. */
    current: unknown;
    status: MergeUndoFieldStatus;
    reason?: string;
}

/** Per table: rows that go back to the restored record, and rows moved elsewhere or deleted since (left as they are). */
export interface MergeUndoRows {
    table: string;
    label?: string;
    back: number;
    drifted: number;
}

/** GET /api/record-merge/:mergeId/undo (409 MERGE_UNDO_* / ALREADY_REVERSED when it can't be undone). */
export interface MergeUndoPlan {
    mergeId: string;
    survivor?: MergeRecordRef | null;
    loser?: MergeRecordRef | null;
    fields: MergeUndoField[];
    rows: MergeUndoRows[];
    /** Deleted collision rows (attendees, logged-email links, emails) that undo re-creates. */
    recreate: number;
    /** Series templates and name-only links still as the merge left them (they go back too). */
    unchanged?: number;
}

/** POST /api/record-merge/:mergeId/undo: 200 undone in the request, 202 undoing in the background. */
export interface MergeUndoResult {
    status: 'undone' | 'undoing';
}
