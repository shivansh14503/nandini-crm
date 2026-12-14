import type { FilterCriteria } from '@/components/common/TableFilter/types';
import type { DuplicateMatch } from './duplicates.types';
import type { CrmModuleKey, FieldType } from './formConfig.types';

// ─── Admin › Mass Update (DAT-03) ─────────────────────────────────────────────
// Mirrors backend-crm/src/modules/mass-actions (/api/admin/mass-actions, Data admin area).

/** Every CRM form module (documents are read-only and have no owner or form config, so they are not offered). */
export type MassActionModule = CrmModuleKey;

/**
 * The `module` of a leaver transfer run (SEC-11a, started from Admin › Users): one run that moves a deactivated user's
 * records of several modules; each detail names its module.
 */
export const LEAVER_RUN_MODULE = 'leaver' as const;

/** The module a run changed: a CRM form module, or `'leaver'` for a leaver transfer across modules. */
export type MassRunModule = MassActionModule | typeof LEAVER_RUN_MODULE;

export const isLeaverRun = (run: Pick<MassActionDto, 'module'>): boolean => run.module === LEAVER_RUN_MODULE;

/** transfer = change owner (Assigned To), update = set a field, delete = soft delete. */
export type MassActionKind = 'transfer' | 'update' | 'delete';
/** What a run does: an action above, or `undo` (CRM-469: puts back what another run changed). */
export type MassRunAction = MassActionKind | 'undo';

export type MassActionStatus = 'queued' | 'running' | 'completed' | 'cancelled' | 'failed';

/** The selection: criteria of the module's Filter dialog (no search, pills or cards). */
export type MassCriteria = Pick<FilterCriteria, 'conditions'>;

/** A field the "Set a field" action may change (GET /fields): the server's mass-settable list for the module. */
export interface MassFieldDto {
    key: string;
    label: string;
    fieldType: FieldType;
    /** Custom fields live in `customFields`; the server sends only the one changed key. */
    isCustom: boolean;
    /** A required field can't be cleared. */
    isRequired: boolean;
    /** select / multiselect: the dropdown whose option values the field stores. */
    dropdownCategoryKey: string | null;
}

export interface MassFieldsResponse {
    module: MassActionModule;
    /** The owner field's label on the module ("Assigned To", "Contract Manager"); null = no owner (products). */
    ownerLabel: string | null;
    fields: MassFieldDto[];
}

export interface MassPreviewSample {
    id: string;
    label: string;
    code: string | null;
    owner: string | null;
}

export interface MassPreview {
    total: number;
    /** The most records one run may change (10,000). */
    max: number;
    /** The first 10 matching records, by id. */
    sample: MassPreviewSample[];
}

/**
 * The value "Set a field" writes, by field type: select → option value; multiselect → option values; checkbox →
 * boolean; date → `YYYY-MM-DD`; number / amount / percentage → number; text kinds → string; `null` clears it.
 */
export type MassFieldValue = string | string[] | boolean | number | null;

export interface StartMassActionBody {
    module: MassActionModule;
    criteria: MassCriteria;
    action: MassActionKind;
    /** transfer: the new owner's username. */
    assignTo?: string;
    /** update: the field to set and its value. */
    fieldKey?: string;
    value?: MassFieldValue;
    /** delete: the number of records the admin typed (must equal the matching total). */
    confirmCount?: number;
}

export interface MassActionDetail {
    id: string;
    /** The record's module; set on leaver transfer runs (several modules in one run). */
    module?: CrmModuleKey;
    label: string;
    reason: string;
    kind: 'failed' | 'skipped';
    /** A record refused by a duplicate rule: what it matched (sent to the person who started the run only). */
    matches?: DuplicateMatch[];
}

export interface MassActionDto {
    id: string;
    module: MassRunModule;
    action: MassRunAction;
    /** Human text for the history list ("Change Assigned To to Asha Rao"). */
    summary: string;
    criteria: MassCriteria;
    status: MassActionStatus;
    total: number;
    processed: number;
    succeeded: number;
    skipped: number;
    failed: number;
    /** Per-record failures and skips (at most 500); only on GET /:id, [] in the list. */
    details: MassActionDetail[];
    message: string | null;
    cancelRequested: boolean;
    /** `admin` (Admin › Data › Mass Update, Admin › Users) or `list` (a list's Bulk update, CRM-467). */
    source: MassRunSource;
    /** An undo run (CRM-469): the run it puts back. */
    undoOfId: string | null;
    /** The run that undoes (or is undoing) this one. */
    undoneBy: { id: string; status: MassActionStatus } | null;
    /** "Undo" can be offered: an ended update / owner change / delete that changed records, not undone yet. */
    canUndo: boolean;
    /** Username of the person who started the run. */
    requestedBy: string;
    requestedByName: string;
    /** Leaver transfer runs (`module: 'leaver'`): the user whose records the run moves; null for every other run. */
    subjectUserId: number | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
}

export const isMassActionActive = (run: Pick<MassActionDto, 'status'>): boolean => run.status === 'queued' || run.status === 'running';

/** Where a run was started: Admin › Data / Admin › Users, or a list's Bulk action › Bulk update (CRM-467). */
export type MassRunSource = 'admin' | 'list';

// ─── A list's Bulk update (CRM-467) ───────────────────────────────────────────
// Mirrors backend-crm/src/modules/mass-actions/bulkUpdate.routes.ts (/api/mass-actions, the module's Edit right).

/** The owner field's type in the Bulk update dialog (Assigned To, Contract Manager…). */
export const BULK_OWNER_FIELD_TYPE = 'user' as const;

/** One field of the Bulk update dialog, in the form's order, with its section. */
export interface BulkFieldDto extends Omit<MassFieldDto, 'fieldType'> {
    fieldType: FieldType | typeof BULK_OWNER_FIELD_TYPE;
    sectionKey: string;
    sectionLabel: string;
    /** Taken out of the dialog by an admin (Form Builder › Bulk Actions). */
    hidden: boolean;
}

export interface BulkFieldsResponse {
    module: MassActionModule;
    /** False: an admin switched Bulk update off for this form. */
    enabled: boolean;
    fields: BulkFieldDto[];
}

/** The owner field's value is a username; every other field's value is a MassFieldValue. */
export interface StartBulkUpdateBody {
    module: MassActionModule;
    ids: string[];
    values: Record<string, MassFieldValue>;
}
