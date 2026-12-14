import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { MassAction } from '../../generated/prisma/client.js';
import { massActionQueue, tryEnqueue } from '../../jobs/queues.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { currentAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import { cacheService } from '../../services/cache.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { businessToday } from '../../validators/notInPast.js';
import { activitySeriesService } from '../activities/activity.series.js';
import { formConfigService, type FormConfigsPayload } from '../form-configs/formConfig.service.js';
import { notify } from '../notifications/notification.producer.js';
import { ensureFresh as ensureRolesFresh, isLoaded as rolesLoaded } from '../roles/roleRegistry.js';
import { assertAssigneeValid, assertPermission, hasAdminArea } from '../shared/accessControl.js';
import { bulkActionShown, bulkUpdateHiddenFields } from '../form-configs/bulkActions.setting.js';
import type { CriteriaProblem } from '../shared/listQuery/criteriaSql.js';
import type { ListCriteria } from '../shared/listQuery/listEngine.js';
import {
    bulkUpdateFields,
    massSettableFieldDefs,
    massSettableFields,
    massValueLabel,
    normalizeMassValue,
    OWNER_FIELD_KEY,
    ownerLabelOf,
    type BulkFieldDto,
    type MassFieldDto,
} from './massAction.fields.js';
import { countOf, MASS_MODULES, UNDO_ACTION, type MassActionKind, type MassModuleKey } from './massAction.modules.js';
import { runEntryIds, UNDO_ENTRY_ACTIONS, undoRunEntry } from './massAction.undo.js';
import { MASS_RUNTIME } from './massAction.registry.js';
import { leaverSeriesLeftovers } from './leaver.selection.js';
import {
    isLeaverParams,
    isMassModule,
    LEAVER_MODULE,
    LIST_SOURCE,
    leaverMovedAny,
    massRunAuditEntries,
    ownerNotices,
    recordLabel,
    runMassAction as runMassActionWith,
    STALE_AFTER_MS,
    staleBefore,
    type MassActionStore,
    type MassDetail,
    type MassFieldChange,
    type MassParams,
    type MassRunnerDeps,
    type OwnerNotice,
    storedModuleCounts,
} from './massAction.runner.js';
import { listRunningConflict, prismaMassActionStore, runningConflict } from './massAction.store.js';
import {
    bulkFieldsQuerySchema,
    bulkUpdateBodySchema,
    MAX_MASS_RECORDS,
    massFieldsQuerySchema,
    massHistoryQuerySchema,
    massIdParamSchema,
    massPreviewBodySchema,
    massStartBodySchema,
    PREVIEW_SAMPLE_SIZE,
} from './massAction.validator.js';

/**
 * Admin › Data › Mass Update (DAT-03, Jira CRM-221): change the owner of, set a field on, or delete every record of a
 * module that a Filter dialog selection keeps. Starting a run checks everything that can fail for all records at once
 * (module permission, the new owner, the field and value, the selection), freezes the matching ids on a MassAction
 * row and hands the run to the `crm-mass-action` queue (in the API process when Redis is down). The run itself is
 * massAction.runner.ts.
 */

export interface MassActionDto {
    id: string;
    module: string;
    action: string;
    summary: string;
    criteria: unknown;
    status: string;
    total: number;
    processed: number;
    succeeded: number;
    skipped: number;
    failed: number;
    /** Failure / skip details (GET /:id only; [] in the list). */
    details: MassDetail[];
    message: string | null;
    cancelRequested: boolean;
    /** `admin` (Admin › Data › Mass Update, Admin › Users) or `list` (a list's Bulk update, CRM-467). */
    source: string;
    /** An undo run (action `undo`, CRM-469): the run it puts back. */
    undoOfId: string | null;
    /** The run that undoes this one (CRM-469), or null. */
    undoneBy: { id: string; status: string } | null;
    /** Whether "Undo" can be offered now: an ended update / owner change / delete that changed records, not undone yet. */
    canUndo: boolean;
    requestedBy: string;
    requestedByName: string;
    /** Leaver record transfer (`module = 'leaver'`): the user whose records it moves; null otherwise. */
    subjectUserId: number | null;
    createdAt: string;
    startedAt: string | null;
    finishedAt: string | null;
}

export interface MassPreview {
    total: number;
    max: number;
    sample: { id: string; label: string; code: string | null; owner: string | null }[];
}

/** What the service reaches outside itself (Prisma, the list engines, the queue); faked in the tests. */
export interface MassServiceDeps {
    store: MassActionStore;
    configs: () => Promise<FormConfigsPayload>;
    /** Records the criteria keep (see `ListQueries.massSelection`) and their list rows. */
    select: (module: MassModuleKey, criteria: ListCriteria, user: AuthUser, take: number) => Promise<{ problems: CriteriaProblem[]; total: number; ids: string[] }>;
    rows: (module: MassModuleKey, ids: string[], user: AuthUser) => Promise<object[]>;
    /** The new owner as stored (400 when not an active user or not allowed by the actor's assignment rules). */
    assertAssignee: (username: string, actor: AuthUser) => Promise<string>;
    /** Lowercased username → full name. */
    userNames: (usernames: string[]) => Promise<Map<string, string>>;
    /** Undo (CRM-469): the audit entries a run wrote for its records, oldest first (`massAction.undo.ts`). */
    runEntries?: (runId: string, module: MassModuleKey, action: string) => Promise<string[]>;
    /** Starts the run: queue, or in the API process. `resume`: a stale run picked up again. */
    dispatch: (runId: string, resume?: boolean) => Promise<void>;
    /**
     * The summary entry of a run cancelled while still queued or while nobody processed it (a leaver run's also closes
     * the "queued" entry on the leaver's User trail) (`auditService.enqueue`).
     */
    audit: (entry: AuditEntry) => Promise<void>;
    /** Leaver runs cancelled while nobody processed them: the new owners' bell, as the runner's end sends it. */
    notifyOwners?: (notices: OwnerNotice[]) => Promise<void>;
    /** Runs cancelled while nobody processed them: drops the caches of the modules they changed. */
    invalidate?: (module: MassModuleKey) => Promise<void>;
    origin: () => AuditOrigin | undefined;
    today: () => string;
    now: () => Date;
}

const massError = (message: string, code: string, status = 400) => new HttpError(message, status, { code });

const criteriaError = (problems: CriteriaProblem[]) => {
    const message = problems.some((p) => p.reason === 'unknown')
        ? 'The filter uses a field this module no longer has. Remove that condition and try again.'
        : 'A filter condition is incomplete. Finish or remove it and try again.';
    return new HttpError(message, 400, {
        code: 'VALIDATION_ERROR',
        errors: problems.map((p) => ({
            message: p.reason === 'unknown' ? `"${p.key}" is not a filter of this module.` : `The "${p.key}" condition is incomplete.`,
            path: ['criteria', 'conditions', p.key],
        })),
    });
};

const parseJson = (json: string | null): unknown => {
    if (!json) return null;
    try {
        return JSON.parse(json);
    } catch {
        return null;
    }
};

/**
 * A run as the API returns it (`names`: lowercased username → full name, for `requestedByName`). A detail's duplicate
 * `matches` name records as the requester was allowed to see them, so they go to the requester only (`readerId`).
 */
export function toMassActionDto(row: MassAction, names: Map<string, string>, withDetails: boolean, readerId?: number, undoneBy?: MassAction | null): MassActionDto {
    const parsed = withDetails ? parseJson(row.detailsJson) : [];
    const details = Array.isArray(parsed)
        ? (parsed as MassDetail[]).map((d) => (d.matches && readerId !== row.requestedById ? (({ matches: _matches, ...rest }) => rest)(d) : d))
        : [];
    return {
        id: row.id,
        module: row.module,
        action: row.action,
        summary: row.summary,
        criteria: parseJson(row.criteriaJson) ?? { conditions: {} },
        status: row.status,
        total: row.total,
        processed: row.processed,
        succeeded: row.succeeded,
        skipped: row.skipped,
        failed: row.failed,
        details,
        message: row.message,
        cancelRequested: row.cancelRequested,
        source: row.source,
        undoOfId: row.undoOfId ?? null,
        undoneBy: undoneBy ? { id: undoneBy.id, status: undoneBy.status } : null,
        canUndo: !undoneBy && undoable(row),
        requestedBy: row.requestedBy,
        requestedByName: names.get(row.requestedBy.toLowerCase()) || row.requestedBy,
        subjectUserId: row.subjectUserId ?? null,
        createdAt: row.createdAt.toISOString(),
        startedAt: row.startedAt?.toISOString() ?? null,
        finishedAt: row.finishedAt?.toISOString() ?? null,
    };
}

/** Whether a run's changes can be put back (CRM-469): an ended update, owner change or delete of one module that changed records. */
export const undoable = (row: Pick<MassAction, 'module' | 'action' | 'status' | 'succeeded'>): boolean =>
    isMassModule(row.module) && Object.prototype.hasOwnProperty.call(UNDO_ENTRY_ACTIONS, row.action) && row.status !== 'queued' && row.status !== 'running' && row.succeeded > 0;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 3)}...` : text);

export function createMassActionService(deps: MassServiceDeps) {
    async function dtos(rows: MassAction[], withDetails: boolean, readerId?: number): Promise<MassActionDto[]> {
        const names = await deps.userNames([...new Set(rows.map((r) => r.requestedBy))]);
        // The undo that took each run back (a failed or cancelled undo doesn't count: it may be tried again).
        const undos = await deps.store.undoRunsOf(rows.map((r) => r.id));
        const undoneBy = new Map(undos.filter((u) => u.status !== 'failed' && u.status !== 'cancelled').map((u) => [u.undoOfId!, u]));
        return rows.map((row) => toMassActionDto(row, names, withDetails, readerId, undoneBy.get(row.id) ?? null));
    }

    /** A list run (CRM-467) its requester (or a Data admin) may follow and cancel; 404 for anyone else. */
    async function loadOwnRun(params: unknown, user: AuthUser): Promise<MassAction> {
        const row = await loadRun(params);
        if (row.requestedById !== user.id && !hasAdminArea(user, 'data')) throw HttpError.notFound('Bulk update not found');
        return row;
    }

    /**
     * Cancels a run: a queued one at once, a running one after its current chunk (its runner ends it), and a running
     * one nobody processes (heartbeat older than STALE_AFTER_MS: its process died) at once. A run ended here gets its
     * summary entry and, when it changed records, its modules' caches dropped.
     */
    async function cancelRun(row: MassAction, user: AuthUser): Promise<MassAction> {
        const message = `Cancelled by ${user.username}.`;
        const now = deps.now();
        if ((await deps.store.cancelQueued(row.id, message, now)) || (await deps.store.cancelStale(row.id, message, now, staleBefore(now)))) {
            await runEndedWithoutRunner((await deps.store.get(row.id)) ?? row, message, user.username);
        } else if (!(await deps.store.requestCancel(row.id, message))) {
            const current = await deps.store.get(row.id);
            if (current && current.status !== 'queued' && current.status !== 'running') {
                throw massError('This mass update has already finished.', 'MASS_ACTION_FINISHED', 409);
            }
        }
        return (await deps.store.get(row.id)) ?? row;
    }

    async function loadRun(params: unknown): Promise<MassAction> {
        const { id } = massIdParamSchema.parse(params ?? {});
        const row = await deps.store.get(id);
        if (!row) throw HttpError.notFound('Mass update not found');
        return row;
    }

    /** Stale runs (interrupted by a restart or a crash) picked up again. Never throws. */
    async function resumeStale(): Promise<void> {
        try {
            for (const id of await deps.store.findStale(staleBefore(deps.now()))) await deps.dispatch(id, true);
        } catch (err) {
            logger.warn({ err: (err as Error).message }, 'Could not resume mass updates');
        }
    }

    /**
     * A run that ended without its runner (cancelled while queued, or while nobody processed it): what the runner's end
     * would have done, i.e. its summary audit entries (`outcome: cancelled`), the caches of the modules it changed and,
     * for a leaver run, one bell per new owner who received records (same dedupe key as the runner's). Only the caller
     * whose conditional update ended the run calls this, and a runner (or a resume) can no longer finish or claim it
     * then, so nothing is written twice.
     */
    async function runEndedWithoutRunner(ended: MassAction, message: string, by: string): Promise<void> {
        for (const entry of massRunAuditEntries(ended, 'cancelled', ended, message, by)) {
            await deps.audit(entry).catch((err: Error) => logger.warn({ err: err.message, runId: ended.id }, 'Could not audit a mass update'));
        }
        const params = parseJson(ended.paramsJson);
        const leaver = ended.module === LEAVER_MODULE && isLeaverParams(params) ? params : null;
        // Counted with the occurrences moved one by one (a run whose series items only moved those still notifies).
        const modules = leaver ? storedModuleCounts(ended, ended) : {};
        if (leaver ? !leaverMovedAny(ended.succeeded, modules) : ended.succeeded <= 0) return;
        const touched: MassModuleKey[] = leaver ? [...new Set(leaver.parts.map((p) => p.module))] : isMassModule(ended.module) ? [ended.module] : [];
        if (deps.invalidate) {
            for (const module of touched) {
                await deps.invalidate(module).catch((err: Error) => logger.warn({ err: err.message, runId: ended.id }, 'Could not drop caches after a mass update'));
            }
        }
        if (!leaver || !deps.notifyOwners) return;
        const notices = ownerNotices(ended.id, leaver, modules, ended.requestedBy);
        if (notices.length > 0) await deps.notifyOwners(notices).catch((err: Error) => logger.warn({ err: err.message, runId: ended.id }, 'Could not notify the new owners'));
    }

    return {
        resumeStale,

        /** GET /fields: the owner field's label and the fields "Set a field" offers. */
        async fields(query: unknown): Promise<{ module: MassModuleKey; ownerLabel: string | null; fields: MassFieldDto[] }> {
            const { module } = massFieldsQuerySchema.parse(query ?? {});
            const configs = await deps.configs();
            return { module, ownerLabel: ownerLabelOf(module, configs, MASS_MODULES[module].hasOwner), fields: massSettableFields(module, configs) };
        },

        /** POST /preview: how many records the criteria keep now, and the first few by id. */
        async preview(body: unknown, user: AuthUser): Promise<MassPreview> {
            const { module, criteria } = massPreviewBodySchema.parse(body ?? {});
            const info = MASS_MODULES[module];
            const selection = await deps.select(module, criteria, user, PREVIEW_SAMPLE_SIZE);
            if (selection.problems.length > 0) throw criteriaError(selection.problems);
            const rows = (await deps.rows(module, selection.ids, user)) as Record<string, unknown>[];
            const owners = info.hasOwner ? rows.map((r) => r.assignedTo).filter((o): o is string => typeof o === 'string' && o.trim() !== '') : [];
            const names = await deps.userNames([...new Set(owners)]);
            return {
                total: selection.total,
                max: MAX_MASS_RECORDS,
                sample: rows.map((row) => {
                    const id = String(row.id);
                    const code = info.codeKey && typeof row[info.codeKey] === 'string' ? (row[info.codeKey] as string) : null;
                    const owner = info.hasOwner && typeof row.assignedTo === 'string' && row.assignedTo.trim() ? row.assignedTo.trim() : null;
                    // The label without the record number (sent separately).
                    const label = recordLabel({ ...info, codeKey: null }, id, row);
                    return { id, label, code, owner: owner ? names.get(owner.toLowerCase()) || owner : null };
                }),
            };
        },

        /** POST /: checks, freezes the matching ids and starts the run (202). */
        async start(body: unknown, user: AuthUser): Promise<MassActionDto> {
            const input = massStartBodySchema.parse(body ?? {});
            const { module, criteria, action } = input;
            const info = MASS_MODULES[module];
            assertPermission(user, info.permission, action === 'delete' ? 'delete' : 'edit');

            let params: MassParams = {};
            let what: (n: number) => string;
            const configs = await deps.configs();
            if (action === 'transfer') {
                const ownerLabel = ownerLabelOf(module, configs, info.hasOwner);
                if (!ownerLabel) throw massError(`${info.plural.charAt(0).toUpperCase()}${info.plural.slice(1)} have no owner to change.`, 'BAD_REQUEST');
                if (!input.assignTo) {
                    throw new HttpError('Pick the new owner.', 400, { code: 'VALIDATION_ERROR', errors: [{ message: 'Pick the new owner.', path: ['assignTo'] }] });
                }
                const assignTo = await deps.assertAssignee(input.assignTo, user);
                const assignToName = (await deps.userNames([assignTo])).get(assignTo.toLowerCase()) || assignTo;
                params = { assignTo, assignToName };
                what = (n) => `Change ${ownerLabel} to ${assignToName} on ${countOf(info, n)}`;
            } else if (action === 'update') {
                const field = massSettableFieldDefs(module, configs).find((f) => f.fieldKey === input.fieldKey);
                if (!field) {
                    const message = input.fieldKey ? `"${input.fieldKey}" can't be set by a mass update.` : 'Pick the field to set.';
                    throw new HttpError(message, 400, { code: 'VALIDATION_ERROR', errors: [{ message, path: ['fieldKey'] }] });
                }
                const value = normalizeMassValue(field, input.value ?? null, configs, deps.today());
                params = { fieldKey: field.fieldKey, fieldType: field.fieldType, isCustom: !field.isSystem, value };
                const cleared = value === null || (Array.isArray(value) && value.length === 0);
                what = (n) =>
                    cleared ? `Clear ${field.label} on ${countOf(info, n)}` : `Set ${field.label} to ${massValueLabel(field, value, configs)} on ${countOf(info, n)}`;
            } else {
                // A delete never runs on "everything": the selection must say what it keeps.
                if (Object.keys(criteria.conditions).length === 0) {
                    const message = 'Add at least one filter condition: a mass delete never runs on every record.';
                    throw new HttpError(message, 400, { code: 'VALIDATION_ERROR', errors: [{ message, path: ['criteria'] }] });
                }
                what = (n) => `Delete ${countOf(info, n)}`;
            }

            if ((await deps.store.countActive()) > 0) {
                await resumeStale();
                throw runningConflict();
            }

            const selection = await deps.select(module, criteria, user, MAX_MASS_RECORDS);
            if (selection.problems.length > 0) throw criteriaError(selection.problems);
            if (selection.total > MAX_MASS_RECORDS) {
                throw massError(
                    `${selection.total.toLocaleString('en-IN')} records match. A run can change at most ${MAX_MASS_RECORDS.toLocaleString('en-IN')}: narrow the filter.`,
                    'MASS_ACTION_TOO_MANY',
                );
            }
            // The frozen ids are the run: their count (not the COUNT query beside them, which a record saved in between
            // can put one off) is the total, the summary and what a delete is confirmed against.
            const total = selection.ids.length;
            if (total === 0) throw massError('No records match the filter.', 'MASS_ACTION_NOTHING');
            if (action === 'delete' && input.confirmCount !== total) {
                throw new HttpError(
                    `${countOf(info, total)} match now. Type ${total} to confirm the delete.`,
                    400,
                    { code: 'MASS_ACTION_CONFIRM', errors: [{ message: `Type ${total} to confirm.`, path: ['confirmCount'] }] },
                );
            }

            const origin = deps.origin();
            const row = await deps.store.createExclusive({
                module,
                action,
                criteriaJson: JSON.stringify(criteria),
                paramsJson: JSON.stringify(params),
                summary: clip(what(total), 300),
                idsJson: JSON.stringify(selection.ids),
                total,
                originJson: origin ? JSON.stringify(origin) : null,
                requestedById: user.id,
                requestedBy: user.username,
            });
            await deps.dispatch(row.id);
            return (await dtos([(await deps.store.get(row.id)) ?? row], true))[0];
        },

        /** GET /: the latest runs, newest first (every admin with the Data area sees all of them). */
        async list(query: unknown): Promise<{ data: MassActionDto[] }> {
            const { limit } = massHistoryQuerySchema.parse(query ?? {});
            return { data: await dtos(await deps.store.list(limit), false) };
        },

        /** GET /:id: one run with its failure / skip details (polled while it runs). */
        async get(params: unknown, user?: AuthUser): Promise<MassActionDto> {
            return (await dtos([await loadRun(params)], true, user?.id))[0];
        },

        /**
         * POST /:id/cancel: a queued run is cancelled at once, a running one stops after its current chunk (its runner
         * ends it), and a running one nobody processes (heartbeat older than STALE_AFTER_MS: its process died) ends at
         * once. A run ended here gets its summary entry and, when it changed records, its modules' caches dropped.
         */
        async cancel(params: unknown, user: AuthUser): Promise<MassActionDto> {
            return (await dtos([await cancelRun(await loadRun(params), user)], true, user.id))[0];
        },

        // ── A list's Bulk update (CRM-467) ───────────────────────────────────

        /**
         * GET /api/mass-actions/bulk-update/fields: the fields the module's Bulk update dialog offers, in form order
         * (`hidden` ones too, for Form Builder › Bulk Actions), and whether the list offers Bulk update at all. Needs
         * Edit and Bulk action on the module, or the Customization admin area (the Form Builder tab).
         */
        async bulkFields(query: unknown, user: AuthUser): Promise<{ module: MassModuleKey; enabled: boolean; fields: BulkFieldDto[] }> {
            const { module } = bulkFieldsQuerySchema.parse(query ?? {});
            const info = MASS_MODULES[module];
            // The Form Builder tab (Customization area) reads the fields whatever the role; the list needs Edit and Bulk action.
            if (!hasAdminArea(user, 'customization')) {
                assertPermission(user, info.permission, 'edit');
                assertPermission(user, info.permission, 'bulk');
            }
            const configs = await deps.configs();
            return {
                module,
                enabled: bulkActionShown(configs.moduleSettings, module, 'update'),
                fields: bulkUpdateFields(module, configs, info.hasOwner, bulkUpdateHiddenFields(configs.moduleSettings, module)),
            };
        },

        /**
         * POST /api/mass-actions/bulk-update: sets the changed fields on the list's selected records (202). Checked once
         * here: Edit and Bulk action (CRM-490) on the module, Bulk update switched on for the form, every field offered by the dialog and its
         * value (as Mass Update checks it; a required field can't be cleared), the new owner (SEC-07). Then each record
         * goes through its module's service as the user (row access, Field Rules, validations, duplicate rules,
         * approval locks), in the background: one run of the user's own at a time.
         */
        async startBulkUpdate(body: unknown, user: AuthUser): Promise<MassActionDto> {
            const { module, ids, values } = bulkUpdateBodySchema.parse(body ?? {});
            const info = MASS_MODULES[module];
            assertPermission(user, info.permission, 'edit');
            assertPermission(user, info.permission, 'bulk');
            const configs = await deps.configs();
            if (!bulkActionShown(configs.moduleSettings, module, 'update')) {
                throw HttpError.forbidden(`Bulk update is switched off for ${info.plural}. An admin can switch it on in Form Builder › Bulk Actions.`);
            }
            const offered = new Map(
                bulkUpdateFields(module, configs, info.hasOwner, bulkUpdateHiddenFields(configs.moduleSettings, module))
                    .filter((f) => !f.hidden)
                    .map((f) => [f.key, f]),
            );
            const defs = new Map(massSettableFieldDefs(module, configs).map((f) => [f.fieldKey, f]));
            const changes: MassFieldChange[] = [];
            const said: string[] = [];
            let owner: { assignTo: string; assignToName: string } | null = null;
            for (const [key, raw] of Object.entries(values)) {
                const field = offered.get(key);
                if (!field) {
                    const message = `"${key}" can't be changed by a bulk update.`;
                    throw new HttpError(message, 400, { code: 'VALIDATION_ERROR', errors: [{ message, path: ['values', key] }] });
                }
                if (key === OWNER_FIELD_KEY) {
                    if (typeof raw !== 'string' || !raw.trim()) {
                        const message = `Pick the new ${field.label}.`;
                        throw new HttpError(message, 400, { code: 'VALIDATION_ERROR', errors: [{ message, path: ['values', key] }] });
                    }
                    let assignTo: string;
                    try {
                        assignTo = await deps.assertAssignee(raw, user);
                    } catch (err) {
                        if (err instanceof HttpError && err.errors) err.errors = err.errors.map((e) => (e.path[0] === 'assignTo' ? { ...e, path: ['values', key] } : e));
                        throw err;
                    }
                    const assignToName = (await deps.userNames([assignTo])).get(assignTo.toLowerCase()) || assignTo;
                    owner = { assignTo, assignToName };
                    said.push(`${field.label} to ${assignToName}`);
                    continue;
                }
                const def = defs.get(key)!;
                let value: unknown;
                try {
                    value = normalizeMassValue(def, raw ?? null, configs, deps.today());
                } catch (err) {
                    if (err instanceof HttpError && err.errors) err.errors = err.errors.map((e) => (e.path[0] === 'value' ? { ...e, path: ['values', key] } : e));
                    throw err;
                }
                changes.push({ fieldKey: key, fieldType: def.fieldType, isCustom: !def.isSystem, value });
                const cleared = value === null || value === false || (Array.isArray(value) && value.length === 0);
                said.push(cleared && def.fieldType !== 'checkbox' ? `clear ${field.label}` : `${field.label} to ${massValueLabel(def, value, configs)}`);
            }
            if (!owner && changes.length === 0) {
                throw new HttpError('Change at least one field.', 400, { code: 'VALIDATION_ERROR', errors: [{ message: 'Change at least one field.', path: ['values'] }] });
            }
            if ((await deps.store.countActive({ listUserId: user.id })) > 0) {
                await resumeStale();
                throw listRunningConflict();
            }
            const params: MassParams = { changes, ...(owner ?? {}) };
            const origin = deps.origin();
            const row = await deps.store.createExclusive({
                module,
                action: 'update',
                criteriaJson: JSON.stringify({ conditions: {} }),
                paramsJson: JSON.stringify(params),
                summary: clip(`Bulk update of ${countOf(info, ids.length)}: ${said.join(', ')}`, 300),
                idsJson: JSON.stringify(ids),
                total: ids.length,
                originJson: origin ? JSON.stringify(origin) : null,
                requestedById: user.id,
                requestedBy: user.username,
                source: LIST_SOURCE,
            });
            await deps.dispatch(row.id);
            return (await dtos([(await deps.store.get(row.id)) ?? row], true, user.id))[0];
        },

        /**
         * POST /api/mass-actions/:id/undo and /api/admin/mass-actions/:id/undo (CRM-469): starts an undo run that puts
         * back every record the run changed, from the audit entries it wrote (massAction.undo.ts). The run's requester
         * (or a Data admin) may undo it; it needs the module's Edit right (Delete to bring deleted records back). 409
         * MASS_ACTION_UNDONE when an undo of it is going or done; 400 MASS_ACTION_NOT_UNDOABLE for a run that is still
         * going, changed nothing, or isn't an update / owner change / delete of one module.
         */
        async startUndo(params: unknown, user: AuthUser, opts: { admin?: boolean } = {}): Promise<MassActionDto> {
            const run = opts.admin ? await loadRun(params) : await loadOwnRun(params, user);
            if (!undoable(run) || !isMassModule(run.module)) {
                throw massError(
                    run.status === 'queued' || run.status === 'running'
                        ? 'Wait for the bulk update to finish before undoing it.'
                        : run.succeeded <= 0
                          ? 'This bulk update changed no record, so there is nothing to undo.'
                          : 'Only a bulk update, owner change or delete can be undone.',
                    'MASS_ACTION_NOT_UNDOABLE',
                );
            }
            const module = run.module;
            const info = MASS_MODULES[module];
            assertPermission(user, info.permission, run.action === 'delete' ? 'delete' : 'edit');
            // Undoing one's own list run is a bulk action too (CRM-490); Admin › Data › Mass Update keeps its own access.
            if (!opts.admin && run.source === LIST_SOURCE) assertPermission(user, info.permission, 'bulk');
            const earlier = (await deps.store.undoRunsOf([run.id])).find((u) => u.status !== 'failed' && u.status !== 'cancelled');
            if (earlier) {
                throw massError(
                    earlier.status === 'queued' || earlier.status === 'running' ? 'This bulk update is being undone already.' : 'This bulk update was undone already.',
                    'MASS_ACTION_UNDONE',
                    409,
                );
            }
            const list = run.source === LIST_SOURCE;
            if ((await deps.store.countActive(list ? { listUserId: user.id } : undefined)) > 0) {
                await resumeStale();
                throw list ? listRunningConflict() : runningConflict();
            }
            const entries = deps.runEntries ? await deps.runEntries(run.id, module, run.action) : [];
            if (entries.length === 0) throw massError('No change of this bulk update is left in the audit log to put back.', 'MASS_ACTION_NOTHING');
            const origin = deps.origin();
            const row = await deps.store.createExclusive({
                module,
                action: UNDO_ACTION,
                criteriaJson: run.criteriaJson,
                paramsJson: JSON.stringify({ undoAction: run.action as MassActionKind }),
                summary: clip(`Undo: ${run.summary}`, 300),
                idsJson: JSON.stringify(entries),
                total: entries.length,
                originJson: origin ? JSON.stringify(origin) : null,
                requestedById: user.id,
                requestedBy: user.username,
                source: run.source,
                undoOfId: run.id,
            });
            await deps.dispatch(row.id);
            return (await dtos([(await deps.store.get(row.id)) ?? row], true, user.id))[0];
        },

        /** GET /api/mass-actions/:id: the user's own list run with its per-record results (polled while it runs). */
        async getOwn(params: unknown, user: AuthUser): Promise<MassActionDto> {
            return (await dtos([await loadOwnRun(params, user)], true, user.id))[0];
        },

        /** POST /api/mass-actions/:id/cancel: the user's own list run. */
        async cancelOwn(params: unknown, user: AuthUser): Promise<MassActionDto> {
            return (await dtos([await cancelRun(await loadOwnRun(params, user), user)], true, user.id))[0];
        },
    };
}

// ── Production wiring ────────────────────────────────────────────────────────

/** Lowercased username → full name (the username when blank). */
export async function userNames(usernames: string[]): Promise<Map<string, string>> {
    const wanted = usernames.filter(Boolean);
    if (wanted.length === 0) return new Map();
    const rows = await prisma.user.findMany({ where: { username: { in: wanted } }, select: { username: true, fullName: true } });
    return new Map(rows.map((r) => [r.username.toLowerCase(), r.fullName.trim() || r.username]));
}

/** The leaver run's bell: one per new owner who received records (also sent when a dead run is cancelled). */
async function notifyNewOwners(notices: OwnerNotice[]): Promise<void> {
    await notify(
        notices.map((n) => ({
            username: n.username,
            kind: 'records_transferred' as const,
            title: `${n.count.toLocaleString('en-IN')} ${n.count === 1 ? 'record' : 'records'} from ${n.leaverName} ${n.count === 1 ? 'was' : 'were'} moved to you`,
            body: n.breakdown,
            actor: n.actor,
            dedupeKey: `records_transferred:${n.runId}:${n.username.toLowerCase()}`,
        })),
    );
}

export const massRunnerDeps: MassRunnerDeps = {
    store: prismaMassActionStore,
    services: (module) => MASS_RUNTIME[module].service,
    loadActor: (id) => prisma.user.findUnique({ where: { id }, select: { id: true, username: true, role: true, isActive: true } }),
    loadRoles: async () => {
        await ensureRolesFresh();
        return rolesLoaded();
    },
    audit: (entry) => auditService.enqueue(entry),
    invalidate: (module) => cacheService.invalidateEntityCaches(module),
    transferSeries: (seriesId, assignTo, user, fromOwners, since) => activitySeriesService.transferOwner(seriesId, assignTo, user, fromOwners, since),
    seriesLeftovers: leaverSeriesLeftovers,
    notifyOwners: notifyNewOwners,
    undoEntry: async (module, entryId, user) => undoRunEntry(module, entryId, user, await formConfigService.getAllConfigs(true).catch(() => null)),
    now: () => new Date(),
};

/** Claims and processes a run (the worker, the in-process fallback and start-up resume). */
export const runMassAction = (runId: string): Promise<void> => runMassActionWith(runId, massRunnerDeps);

/** Hands a run to the queue, or runs it in the API process when Redis is unavailable. */
export async function dispatchMassAction(runId: string, resume = false): Promise<void> {
    // A resumed run gets a fresh job id (the first job's id may still be kept by BullMQ), one per stale window: the
    // resume sweeps of every process add one job for it, not one each per sweep, while no worker takes it.
    const jobId = resume ? `${runId}-resume-${Math.floor(Date.now() / STALE_AFTER_MS)}` : runId;
    const queued = await tryEnqueue(massActionQueue, 'run', { runId }, { jobId });
    if (!queued) void runMassAction(runId).catch((err: Error) => logger.error({ err: err.message, runId }, 'Mass update failed'));
}

export const massActionService = createMassActionService({
    store: prismaMassActionStore,
    configs: () => formConfigService.getAllConfigs(true),
    select: (module, criteria, user, take) => MASS_RUNTIME[module].queries.massSelection(criteria, user, take),
    rows: async (module, ids, user) => (ids.length ? ((await MASS_RUNTIME[module].queries.rows({ ids }, user)) as object[]) : []),
    assertAssignee: async (username, actor) => {
        let stored: string | null;
        try {
            stored = await assertAssigneeValid(prisma as unknown as TransactionClient, username, { actor });
        } catch (err) {
            // The check flags the record form's Assigned To; here the field is the run's `assignTo`.
            if (err instanceof HttpError && err.errors) err.errors = err.errors.map((e) => (e.path[0] === 'assignedTo' ? { ...e, path: ['assignTo'] } : e));
            throw err;
        }
        if (!stored) throw new HttpError('Pick the new owner.', 400, { code: 'VALIDATION_ERROR', errors: [{ message: 'Pick the new owner.', path: ['assignTo'] }] });
        return stored;
    },
    userNames,
    runEntries: runEntryIds,
    dispatch: dispatchMassAction,
    audit: (entry) => auditService.enqueue(entry),
    notifyOwners: notifyNewOwners,
    invalidate: massRunnerDeps.invalidate,
    origin: currentAuditOrigin,
    today: businessToday,
    now: () => new Date(),
});

/** How often each API and worker process looks for interrupted runs. */
export const RESUME_SWEEP_MS = 30 * 1000;
let resumeTimer: NodeJS.Timeout | undefined;

/**
 * In the API and the standalone worker, from start-up: runs nobody processes any more (a restart or a crash
 * interrupted them; heartbeat older than STALE_AFTER_MS) carry on from their last chunk, re-queued (or in the API
 * process without Redis), checked now and every RESUME_SWEEP_MS. Several processes sweeping is safe: the claim is
 * atomic, so only one runner takes a run.
 */
export function startMassActionResume(): void {
    void massActionService.resumeStale();
    if (resumeTimer) return;
    resumeTimer = setInterval(() => void massActionService.resumeStale(), RESUME_SWEEP_MS);
    resumeTimer.unref();
}

/** At shutdown, before the workers stop. */
export function stopMassActionResume(): void {
    clearInterval(resumeTimer);
    resumeTimer = undefined;
}

