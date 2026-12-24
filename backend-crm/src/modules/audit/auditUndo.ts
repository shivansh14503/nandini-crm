import { REDACTED } from '../../services/auditCatalog.js';
import { MASS_MODULE_KEYS } from '../mass-actions/massAction.modules.js';
import { expandDiff } from './auditAdmin.present.js';

/**
 * Undo planning (pure, unit tested in auditUndo.test.ts): which fields of an UPDATE entry can be put back, given the
 * record as it is now. The write itself goes through the module's normal update (auditActions.service.ts).
 */

/** Entries an admin can undo: field edits and status changes of a CRM record (not follow-ups, conversions or imports). */
export const UNDOABLE_ACTIONS: ReadonlySet<string> = new Set(['UPDATE', 'STATUS_CHANGE']);

const CUSTOM_PREFIX = 'customFields.';

/**
 * `ready`: still holds the value the entry set, so it can be put back. `conflict`: changed again since (left alone).
 * `already`: already holds the old value again (nothing to do). `blocked`: can't be written back (a value that was
 * redacted when stored, or a key that isn't a field of the record any more).
 */
export type UndoFieldStatus = 'ready' | 'conflict' | 'already' | 'blocked';

export interface UndoFieldPlan {
    key: string;
    /** Value before the change (what an undo puts back). */
    from: unknown;
    /** Value the change set. */
    to: unknown;
    /** Value on the record now. */
    current: unknown;
    status: UndoFieldStatus;
    /** Why a `blocked` field can't be put back, when there is more to say than "hidden or gone" (`UndoBlock`). */
    reason?: string;
}

/** Fields of an entry that undo must leave alone, and why (`undoBlockFor`). */
export interface UndoBlock {
    /** `'all'`: every field of the entry. */
    fields: ReadonlySet<string> | 'all';
    reason: string;
}

/** Audit origin route of calendar sync work (Calendar Phase 2, `job:calendar-sync:<provider>`). */
export const CALENDAR_SYNC_ROUTE_PREFIX = 'job:calendar-sync';
export const CALENDAR_CHANGE_REASON = 'Changed from the calendar: change it in Google / Outlook or on the record.';
export const FOLLOW_UP_LOCK_REASON = 'A follow-up activity follows its lead / opportunity: change it on the record (Record a follow-up).';
export const EXTERNAL_LOCK_REASON = "Organized outside the CRM: change it in the organizer's calendar.";
export const DEV_PROJECT_LOCK_REASON = 'Change it on the project: the audit log keeps its requirement lines and files as text, and its status follows the project.';

/** Development project fields undo can't write back: lists kept as text in the trail, and what its actions set (status, reasons, deployment, closing). */
const DEV_PROJECT_UNDO_BLOCKED: ReadonlySet<string> = new Set([
    'status',
    'balanceDue',
    'requirements',
    'sampleDataFiles',
    'lastRunningTdlFiles',
    'excelTemplateFiles',
    'statusReason',
    'deployedOn',
    'deploymentNotes',
    'closureDate',
    'finalCustomizationList',
    'finalRemarks',
    'reopenReason',
    'userManualFiles',
    'finalTcpFiles',
    'finalSampleDataFiles',
]);

export const SUB_OPPORTUNITY_LOCK_REASON = 'Its lines, totals and status follow its opportunity: change them on the sub-opportunity.';

/** The sub-opportunity fields undo can put back: what a user sets on it besides its lines (CRM-693). */
const SUB_OPPORTUNITY_UNDOABLE: ReadonlySet<string> = new Set(['invoiceNo', 'invoiceDate']);

/** DTO keys that move together with a locked field (the days of an all-day start / end, the related record's code). */
const LOCK_COMPANIONS: Readonly<Record<string, readonly string[]>> = {
    startAt: ['startDay'],
    endAt: ['endDay'],
    relatedId: ['relatedCode'],
};

/**
 * What an undo of this entry may not write back (spec §3.6), or null:
 *  • a Lead / Opportunity entry written by calendar sync (the follow-up activity's time moved in Google / Outlook,
 *    P2-5): every field, as undoing it through the record's form would hit "Pick a Customer Response…";
 *  • an Activity entry on an activity whose fields are locked now (`lockedFields` of the activity view, e.g. a
 *    lead / opportunity follow-up activity, P2-4): those fields, as `PUT` would refuse them with 409
 *    FOLLOW_UP_ACTIVITY_LOCKED. An ordinary activity's entries stay undoable, whoever wrote them;
 *  • a Development Project entry: its requirement lines, files, status and Balance Due (DEV_PROJECT_UNDO_BLOCKED);
 *  • a Sub-opportunity entry: everything but Invoice No and Invoice Date (SUB_OPPORTUNITY_UNDOABLE).
 */
export function undoBlockFor(entry: { entityType: string; route?: string | null }, record: Record<string, unknown>): UndoBlock | null {
    if ((entry.entityType === 'Lead' || entry.entityType === 'Opportunity') && entry.route?.startsWith(CALENDAR_SYNC_ROUTE_PREFIX)) {
        return { fields: 'all', reason: CALENDAR_CHANGE_REASON };
    }
    if (entry.entityType === 'DevelopmentProject') return { fields: DEV_PROJECT_UNDO_BLOCKED, reason: DEV_PROJECT_LOCK_REASON };
    if (entry.entityType === 'SubOpportunity') {
        return { fields: new Set(Object.keys(record).filter((key) => !SUB_OPPORTUNITY_UNDOABLE.has(key))), reason: SUB_OPPORTUNITY_LOCK_REASON };
    }
    if (entry.entityType === 'Activity' && Array.isArray(record.lockedFields) && record.lockedFields.length > 0) {
        const locked = record.lockedFields.filter((key): key is string => typeof key === 'string');
        const reason = record.externalOrganizer === true && record.origin !== 'followup' ? EXTERNAL_LOCK_REASON : FOLLOW_UP_LOCK_REASON;
        return { fields: new Set(locked.flatMap((key) => [key, ...(LOCK_COMPANIONS[key] ?? [])])), reason };
    }
    return null;
}

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value);

/** Blank in any spelling: undefined, null, '' or an empty list all read as "no value". */
const isBlank = (value: unknown) => value === undefined || value === null || value === '' || (Array.isArray(value) && value.length === 0);

/** JSON with object keys sorted, so two values compare equal whatever their key order. */
function canonical(value: unknown): string {
    if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
    if (isObject(value)) {
        return `{${Object.keys(value)
            .filter((key) => value[key] !== undefined)
            .sort()
            .map((key) => `${JSON.stringify(key)}:${canonical(value[key])}`)
            .join(',')}}`;
    }
    return JSON.stringify(value ?? null);
}

/** Same stored value (blank values all alike, object key order ignored). */
export function sameValue(a: unknown, b: unknown): boolean {
    if (isBlank(a) || isBlank(b)) return isBlank(a) && isBlank(b);
    return canonical(a) === canonical(b);
}

/** A field's value on the record DTO (`customFields.<key>` reads the custom field bag). */
export function fieldValue(record: Record<string, unknown>, key: string): unknown {
    if (key.startsWith(CUSTOM_PREFIX)) {
        const bag = record.customFields;
        return isObject(bag) ? bag[key.slice(CUSTOM_PREFIX.length)] : undefined;
    }
    return record[key];
}

const isField = (record: Record<string, unknown>, key: string) => key.startsWith(CUSTOM_PREFIX) || key in record;
const wasRedacted = (value: unknown) => value === REDACTED;

/** Every field the entry changed, with what an undo would do to it now. `block`: fields to leave alone (`undoBlockFor`). */
export function planUndo(changes: unknown, record: Record<string, unknown>, block?: UndoBlock | null): UndoFieldPlan[] {
    return expandDiff(changes).map(({ key, from, to }) => {
        const current = fieldValue(record, key);
        let status: UndoFieldStatus;
        if (block && (block.fields === 'all' || block.fields.has(key))) return { key, from, to, current, status: 'blocked' as const, reason: block.reason };
        if (wasRedacted(from) || wasRedacted(to) || !isField(record, key)) status = 'blocked';
        else if (sameValue(current, to)) status = sameValue(from, to) ? 'already' : 'ready';
        else status = sameValue(current, from) ? 'already' : 'conflict';
        return { key, from, to, current, status };
    });
}

/**
 * The update patch that puts the chosen `ready` fields back (`keys` omitted: all of them). Custom fields go back
 * into the record's current bag, so the other custom fields keep their values; a custom field that didn't exist
 * before the change is removed again.
 */
export function buildUndoPatch(plans: UndoFieldPlan[], record: Record<string, unknown>, keys?: readonly string[]): Record<string, unknown> {
    const wanted = keys ? new Set(keys) : undefined;
    const patch: Record<string, unknown> = {};
    let custom: Record<string, unknown> | undefined;
    for (const plan of plans) {
        if (plan.status !== 'ready' || (wanted && !wanted.has(plan.key))) continue;
        if (plan.key.startsWith(CUSTOM_PREFIX)) {
            custom ??= { ...(isObject(record.customFields) ? record.customFields : {}) };
            const fieldKey = plan.key.slice(CUSTOM_PREFIX.length);
            if (plan.from === undefined) delete custom[fieldKey];
            else custom[fieldKey] = plan.from;
            continue;
        }
        patch[plan.key] = plan.from === undefined ? null : plan.from;
    }
    if (custom) patch.customFields = custom;
    return patch;
}

// ── What an entry offers ────────────────────────────────────────────────────

/** CRM records an entry can be undone on or restored from (the modules with soft delete). */
export const RECORD_ENTITY_TYPES: ReadonlySet<string> = new Set([
    'Lead',
    'Contact',
    'Organization',
    'Opportunity',
    'SubOpportunity',
    'Quotation',
    'Product',
    'Ticket',
    'Contract',
    'DevelopmentProject',
    'Activity',
    'Referral',
]);

export interface ActionAvailability {
    available: boolean;
    /** Why it isn't available. */
    reason?: string;
}

export interface EntryActions {
    /** null when the entry isn't a field change of a CRM record. */
    undo: ActionAvailability | null;
    /** null when the entry isn't a delete of a CRM record. */
    restore: ActionAvailability | null;
    /**
     * Record merge (DAT-02): set on a MERGE entry that names its merge (`_merge.mergeId`); the real checks run in the
     * merge's undo plan (GET /api/record-merge/:id/undo). null on every other entry (a MERGED_INTO shows View merge).
     */
    undoMerge: (ActionAvailability & { mergeId: string }) | null;
    /**
     * "Undo this import" (DAT-04 PR D): set on an `Import` / `IMPORT` entry, from its ImportRun's state
     * (importUndo.items.ts `importUndoAvailability`); the real checks run in the import's undo plan
     * (GET /api/admin/imports/:id/undo). null on every other entry.
     */
    undoImport: (ActionAvailability & { importId: string }) | null;
}

/** The merge a MERGE / MERGED_INTO entry belongs to (`_merge.mergeId`), or null. */
export function mergeIdOf(changes: unknown): string | null {
    if (!isObject(changes) || !isObject(changes._merge)) return null;
    const id = changes._merge.mergeId;
    return typeof id === 'string' && id ? id : null;
}

/**
 * Whether an `Import` / `IMPORT` entry belongs to an import Import history lists (the wizard modules and user imports,
 * from `changes.entity`). Holiday imports write the same entry but have no ImportRun and are never undoable.
 */
export function isImportHistoryEntry(changes: unknown): boolean {
    if (!isObject(changes) || typeof changes.entity !== 'string') return false;
    return changes.entity === 'users' || (MASS_MODULE_KEYS as readonly string[]).includes(changes.entity);
}

/** Whether a MERGE entry's merge can be offered for undo, from the RecordMerge status (DAT-02). */
function undoMergeOf(changes: unknown, reversed: boolean, mergeStatus: string | null | undefined): EntryActions['undoMerge'] {
    const mergeId = mergeIdOf(changes);
    if (!mergeId) return null;
    if (reversed || mergeStatus === 'undone') return { mergeId, available: false, reason: 'Already undone.' };
    if (mergeStatus === 'running' || mergeStatus === 'undoing') return { mergeId, available: false, reason: 'Merge in progress.' };
    if (mergeStatus === null || mergeStatus === undefined) return { mergeId, available: false, reason: 'The merge record no longer exists.' };
    return { mergeId, available: true };
}

const no = (reason: string): ActionAvailability => ({ available: false, reason });
const MISSING = 'The record no longer exists in the database.';

/**
 * Whether an entry can be undone or restored from, given the record's status now and whether an entry already
 * reverses it. Field conflicts are only known once the record is read (`planUndo`, the undo preview).
 */
export function entryActions(
    row: { action: string; entityType: string },
    changes: unknown,
    status: 'live' | 'deleted' | 'missing' | null,
    reversed: boolean,
    mergeStatus?: string | null,
    importUndo?: (ActionAvailability & { importId: string }) | null,
): EntryActions {
    const none = { undo: null, restore: null, undoMerge: null, undoImport: null };
    // An import's summary entry offers the import's own undo (DAT-04), looked up by the caller.
    if (row.entityType === 'Import' && row.action === 'IMPORT') return { ...none, undoImport: isImportHistoryEntry(changes) ? (importUndo ?? null) : null };
    if (!RECORD_ENTITY_TYPES.has(row.entityType)) return none;
    // A merge is undone by its own undo (DAT-02), never by the field undo; a MERGED_INTO is never restorable.
    if (row.action === 'MERGE') return { ...none, undoMerge: undoMergeOf(changes, reversed, mergeStatus) };
    if (row.action === 'DELETE') {
        if (reversed) return { ...none, restore: no('The record was already restored from this entry.') };
        if (status === 'missing') return { ...none, restore: no(MISSING) };
        if (status === 'live') return { ...none, restore: no('The record isn’t deleted any more.') };
        return { ...none, restore: { available: true } };
    }
    if (!UNDOABLE_ACTIONS.has(row.action)) return none;
    if (reversed) return { ...none, undo: no('This change was already undone.') };
    if (status === 'missing') return { ...none, undo: no(MISSING) };
    if (status === 'deleted') return { ...none, undo: no('The record is deleted. Restore it first.') };
    if (expandDiff(changes).length === 0) return { ...none, undo: no('This entry has no field changes to undo.') };
    return { ...none, undo: { available: true } };
}
