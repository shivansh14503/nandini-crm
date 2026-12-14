import { prisma } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { findReversal, recordServiceFor, revertEntry, type RevertableEntry } from '../audit/auditActions.service.js';
import type { UndoFieldPlan } from '../audit/auditUndo.js';
import { runWithDuplicatePolicy } from '../duplicates/duplicatePolicy.js';
import type { FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { MASS_MODULES, type MassModuleKey } from './massAction.modules.js';
import { describeError, recordLabel, type RecordOutcome } from './massAction.runner.js';

/**
 * "Undo this bulk update" (Jira CRM-469): an undo run walks the audit entries the run it undoes wrote for its records
 * (one per record: UPDATE for a bulk update / mass update / owner change, DELETE for a mass delete) and puts each back
 * through Admin › Audit Log's own undo / restore, as the person undoing it:
 *  • UPDATE: `revertEntry` writes back only the fields that still hold the value the run set; a field someone changed
 *    again since is left alone (the record is then "Skipped: changed again since"). The write is a REVERT entry
 *    pointing at the run's entry, so an entry is never undone twice.
 *  • DELETE: the record comes back from the Recycle bin (`service.restore`, duplicate rules re-checked), unless it was
 *    restored already.
 * Each record goes through its module's service, so row access, Field Rules, validations, duplicate rules and approval
 * locks apply as on any save.
 */

/** The audit actions an undo run puts back, by the undone run's action. */
export const UNDO_ENTRY_ACTIONS: Readonly<Record<string, string>> = { update: 'UPDATE', transfer: 'UPDATE', delete: 'DELETE' };

/** The audit entries a run wrote for its module's records (the run id is their request id), oldest first. */
export async function runEntryIds(runId: string, module: MassModuleKey, runAction: string): Promise<string[]> {
    const action = UNDO_ENTRY_ACTIONS[runAction];
    if (!action) return [];
    const rows = await prisma.auditLog.findMany({
        where: { requestId: runId, entityType: MASS_MODULES[module].entityType, action, revertsId: null },
        select: { id: true },
        orderBy: { id: 'asc' },
    });
    return rows.map((r) => String(r.id));
}

const isStatus = (err: unknown, status: number) => err instanceof HttpError && err.statusCode === status;

/** "Lead Type, Industry": the fields' form labels (custom fields too). */
export function fieldLabels(module: MassModuleKey, plans: readonly UndoFieldPlan[], configs: FormConfigsPayload | null): string {
    const fields = configs?.fieldsByModule?.[module] ?? [];
    return plans
        .map((p) => {
            const key = p.key.startsWith('customFields.') ? p.key.slice('customFields.'.length) : p.key;
            return fields.find((f) => f.fieldKey === key)?.label ?? key;
        })
        .join(', ');
}

/** Puts back one record from one of the undone run's audit entries (`entryId`). Never throws. */
export async function undoRunEntry(module: MassModuleKey, entryId: string, user: AuthUser, configs: FormConfigsPayload | null): Promise<RecordOutcome> {
    const info = MASS_MODULES[module];
    let row: RevertableEntry | null = null;
    try {
        row = await prisma.auditLog.findUnique({
            where: { id: BigInt(entryId) },
            select: { id: true, entityType: true, entityId: true, action: true, module: true, route: true, changesJson: true },
        });
    } catch (err) {
        return { kind: 'failed', label: entryId, reason: describeError(err) };
    }
    if (!row) return { kind: 'skipped', label: entryId, reason: 'Its change is no longer in the audit log.' };
    const service = recordServiceFor(row.entityType);
    if (!service) return { kind: 'failed', label: row.entityId, reason: 'This record type cannot be put back.' };

    let label = row.entityId;
    try {
        label = recordLabel(info, row.entityId, await service.getById(row.entityId, user));
    } catch {
        // A deleted record (the DELETE being undone, or deleted since) isn't found: its id stands in.
    }

    try {
        if (row.action === 'DELETE') {
            if (await findReversal(row.id)) return { kind: 'skipped', label, reason: 'Already restored.' };
            await runWithDuplicatePolicy({ updateMode: 'changedOnly' }, () => service.restore(row!.entityId, user, String(row!.id)));
            return { kind: 'succeeded', label };
        }
        const result = await revertEntry(row, user, { wrap: (fn) => runWithDuplicatePolicy({ updateMode: 'changedOnly' }, fn) });
        if (result.undone.length > 0) return { kind: 'succeeded', label };
        if (result.notReverted.length > 0) {
            return { kind: 'failed', label, reason: `Not put back: ${fieldLabels(module, result.notReverted, configs)} (the record's rules refused the earlier value).` };
        }
        if (result.conflicts.length > 0) {
            return { kind: 'skipped', label, reason: `Changed again since the bulk update, so left as it is: ${fieldLabels(module, result.conflicts, configs)}.` };
        }
        if (result.blocked.length > 0 && result.chosen.every((p) => p.status === 'blocked')) {
            return { kind: 'skipped', label, reason: result.blocked[0].reason ?? 'This change cannot be put back.' };
        }
        return { kind: 'skipped', label, reason: 'Already back to its earlier values.' };
    } catch (err) {
        if (err instanceof HttpError && err.code === 'ALREADY_REVERSED') return { kind: 'skipped', label, reason: 'Already undone.' };
        if (isStatus(err, 404)) return { kind: 'skipped', label, reason: 'Deleted since.' };
        const matches = err instanceof HttpError ? err.duplicates?.matches : undefined;
        return { kind: 'failed', label, reason: describeError(err), ...(matches?.length ? { matches } : {}) };
    }
}
