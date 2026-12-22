import { z } from 'zod';
import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { MassAction } from '../../generated/prisma/client.js';
import { auditService, type AuditEntry } from '../../services/audit.service.js';
import { currentAuditOrigin, type AuditOrigin } from '../../services/auditContext.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import { assertAssigneeValid, canDo } from '../shared/accessControl.js';
import { userNames } from '../shared/userNames.js';
import { assertMayManageUser } from '../user-admin/manageGuard.js';
import { userAdminService, type StatusChangeResult } from '../user-admin/userAdmin.service.js';
import { LEAVER_MODULES, LEAVER_SCOPES, type LeaverModuleKey, type LeaverScope } from './leaver.items.js';
import { countLeaverRecords, leaverNames, leaverSqlContext, selectLeaverIds, type Leaver, type LeaverModuleCount } from './leaver.selection.js';
import { MASS_MODULES } from './massAction.modules.js';
import { ACTIVE_STATUSES, LEAVER_MODULE, leaverItemModule, type LeaverParams, type LeaverPart, type MassActionStore } from './massAction.runner.js';
import { dispatchMassAction, massActionService, toMassActionDto, type MassActionDto } from './massAction.service.js';
import { prismaMassActionStore, runningConflict } from './massAction.store.js';

/**
 * Leaver record transfer (admin plan SEC-11, Jira CRM-222), from Admin › Users: a deactivated user's records move to
 * new owners, one owner per module, open records or all of them, in ONE Mass Update run (`MassAction.module =
 * 'leaver'`, `subjectUserId` = the leaver). The run is the DAT-03 engine (massAction.runner.ts): frozen ids, one
 * record at a time through its module's service as the admin, resumable, cancellable, one MASS_ACTION audit entry
 * (also on the leaver's User trail) and a bell notification per new owner when it ends. Which records the leaver owns
 * is leaver.selection.ts.
 *
 * Every route sits behind the Users admin area. Starting one also needs: the admin may manage the user (SUPER_ADMIN_ONLY
 * / ADMIN_AREA_NOT_HELD, as every Users write), edit rights on each module moved, and each new owner must be an active
 * user the admin may assign to (SEC-07), not the leaver. One mass run at a time app-wide (409 MASS_ACTION_RUNNING).
 */

const ownerName = z.string().trim().min(1, { message: 'Pick the new owner.' }).max(50);

export const leaverTransferBodySchema = z
    .strictObject({
        scope: z.enum(LEAVER_SCOPES, { error: 'Pick open records or all records.' }),
        owners: z.partialRecord(z.enum(LEAVER_MODULES, { error: 'Not a module a transfer can move.' }), ownerName),
    })
    .refine((body) => Object.values(body.owners).some(Boolean), { message: 'Pick a new owner for at least one module.', path: ['owners'] });
export type LeaverTransferBody = z.infer<typeof leaverTransferBodySchema>;

/** `POST /:id/deactivate`: an optional body; no body (or `{}`) deactivates as before. */
export const deactivateBodySchema = z.strictObject({ transfer: leaverTransferBodySchema.optional() });

export interface LeaverModuleRow extends LeaverModuleCount {
    /** `Leads`, `Opportunities`. */
    label: string;
    /** `leads`, `opportunities`. */
    plural: string;
    /** False: nothing to move, or the admin can't edit that module (`reason`). */
    canTransfer: boolean;
    reason: string | null;
}

export interface UserRecordsDto {
    userId: number;
    username: string;
    fullName: string;
    isActive: boolean;
    modules: LeaverModuleRow[];
    latestTransfer: MassActionDto | null;
}

export type DeactivateResult = StatusChangeResult & {
    /** The transfer started with the deactivation (null when none was asked or it couldn't start). */
    transfer: MassActionDto | null;
    /** Why the asked transfer didn't start (the user is deactivated all the same). */
    transferError: { code: string; message: string } | null;
};

interface TargetUser {
    id: number;
    username: string;
    fullName: string;
    role: string;
    isActive: boolean;
}

/** What the service reaches outside itself; faked in the tests. */
export interface LeaverServiceDeps {
    store: MassActionStore;
    loadUser: (id: number) => Promise<TargetUser | null>;
    /** 403 SUPER_ADMIN_ONLY / ADMIN_AREA_NOT_HELD unless `actor` may manage a user with `role`. */
    assertMayManage: (actor: AuthUser, role: string) => Promise<void>;
    /** The new owner as stored (400 when not an active user or outside the actor's assignment rules; path `owners.<module>`). */
    assertAssignee: (username: string, actor: AuthUser, module: LeaverModuleKey) => Promise<string>;
    userNames: (usernames: string[]) => Promise<Map<string, string>>;
    /** True when a user other than `userId` has `name` as username or full name (case-insensitive). */
    nameTaken: (userId: number, name: string) => Promise<boolean>;
    counts: (leaver: Leaver) => Promise<LeaverModuleCount[]>;
    /** The frozen items, and the moment the selection ran (its `now`: the series items' cut-off). */
    select: (leaver: Leaver, scope: LeaverScope, modules: LeaverModuleKey[]) => Promise<{ ids: string[]; selectedAt: Date }>;
    dispatch: (runId: string) => Promise<void>;
    resumeStale: () => Promise<void>;
    cancel: (runId: string, actor: AuthUser) => Promise<MassActionDto>;
    deactivate: (actor: AuthUser, id: number) => Promise<StatusChangeResult>;
    /** Deletes the (inactive) account: userAdminService.remove. */
    remove: (actor: AuthUser, id: number) => Promise<{ id: number; username: string }>;
    /** The User-trail entry written when a transfer starts (`auditService.enqueue`). */
    audit: (entry: AuditEntry) => Promise<void>;
    origin: () => AuditOrigin | undefined;
}

const fieldError = (message: string, status: number, code: string, path: string[]) => new HttpError(message, status, { code, errors: [{ message, path }] });
const sameUser = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const capital = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;
const userNotFound = () => HttpError.notFound('User not found.');

/** `Asha Rao's`, `Ravi Das'`. */
const possessive = (name: string) => (name.endsWith('s') ? `${name}'` : `${name}'s`);

/** "Move Asha Rao's open records (3 modules)". */
export function leaverSummary(leaverName: string, scope: LeaverScope, modules: number): string {
    return `Move ${possessive(leaverName)} ${scope === 'open' ? 'open ' : ''}records (${modules} ${modules === 1 ? 'module' : 'modules'})`;
}

interface TransferPlan {
    target: TargetUser;
    scope: LeaverScope;
    parts: LeaverPart[];
}

export function createLeaverService(deps: LeaverServiceDeps) {
    async function dto(row: MassAction, withDetails = true): Promise<MassActionDto> {
        return toMassActionDto(row, await deps.userNames([row.requestedBy]), withDetails);
    }

    /**
     * The leaver as the selection matches records: the username always, the full name only when no other user has it
     * as username or full name (a leaver "Ravi" must not take the records of a colleague whose username is "ravi").
     */
    async function leaverOf(target: TargetUser): Promise<Leaver> {
        const full = target.fullName.trim();
        const clash = Boolean(full) && !sameUser(full, target.username) && (await deps.nameTaken(target.id, full));
        return { id: target.id, username: target.username, fullName: clash ? '' : target.fullName };
    }

    async function loadTarget(id: number): Promise<TargetUser> {
        const target = await deps.loadUser(id);
        if (!target) throw userNotFound();
        return target;
    }

    /** Everything a transfer checks before anything changes (the deactivate route runs it before deactivating). */
    async function plan(actor: AuthUser, target: TargetUser, body: LeaverTransferBody, opts: { requireInactive: boolean }): Promise<TransferPlan> {
        if (target.id === actor.id) throw fieldError("You can't transfer your own records here.", 400, 'VALIDATION_ERROR', ['owners']);
        if (opts.requireInactive && target.isActive) throw fieldError('Deactivate the user first.', 400, 'VALIDATION_ERROR', ['owners']);
        await deps.assertMayManage(actor, target.role);
        const parts: LeaverPart[] = [];
        for (const module of LEAVER_MODULES) {
            const owner = body.owners[module];
            if (!owner) continue;
            const info = MASS_MODULES[module];
            if (!canDo(actor, info.permission, 'edit')) {
                throw fieldError(`You need edit rights on ${info.plural} to move them.`, 403, 'FORBIDDEN', ['owners', module]);
            }
            const assignTo = await deps.assertAssignee(owner, actor, module);
            if (sameUser(assignTo, target.username)) {
                throw fieldError(`Pick someone other than ${target.fullName || target.username}.`, 400, 'VALIDATION_ERROR', ['owners', module]);
            }
            parts.push({ module, assignTo, assignToName: '' });
        }
        const names = await deps.userNames([...new Set(parts.map((p) => p.assignTo))]);
        for (const part of parts) part.assignToName = names.get(part.assignTo.toLowerCase()) || part.assignTo;
        return { target, scope: body.scope, parts };
    }

    /** Freezes the ids, creates the run (one at a time app-wide) and hands it to the queue. */
    async function start(actor: AuthUser, { target, scope, parts }: TransferPlan): Promise<MassActionDto> {
        if ((await deps.store.countActive()) > 0) {
            await deps.resumeStale();
            throw runningConflict();
        }
        const leaver = await leaverOf(target);
        const leaverName = target.fullName.trim() || target.username;
        const { ids, selectedAt } = await deps.select(
            leaver,
            scope,
            parts.map((p) => p.module),
        );
        if (ids.length === 0) {
            const message = `${leaverName} has no ${scope === 'open' ? 'open ' : ''}records to move in these modules.`;
            throw new HttpError(message, 400, { code: 'MASS_ACTION_NOTHING' });
        }
        const params: LeaverParams = {
            kind: 'leaver',
            leaverUserId: target.id,
            leaver: target.username,
            leaverName,
            scope,
            parts,
            ownerNames: leaverNames(leaver),
            selectedAt: selectedAt.toISOString(),
        };
        const moved = new Set(ids.map(leaverItemModule).filter(Boolean));
        const summary = leaverSummary(leaverName, scope, moved.size);
        const origin = deps.origin();
        const row = await deps.store.createExclusive({
            module: LEAVER_MODULE,
            action: 'transfer',
            criteriaJson: JSON.stringify({ conditions: {} }),
            paramsJson: JSON.stringify(params),
            summary,
            idsJson: JSON.stringify(ids),
            total: ids.length,
            originJson: origin ? JSON.stringify(origin) : null,
            requestedById: actor.id,
            requestedBy: actor.username,
            subjectUserId: target.id,
        });
        // The leaver's own trail shows who started it (the outcome is added when the run ends).
        await deps
            .audit({
                entityType: 'User',
                entityId: String(target.id),
                action: 'MASS_ACTION',
                changedBy: actor.username,
                changes: {
                    entity: LEAVER_MODULE,
                    action: 'transfer',
                    summary,
                    outcome: 'queued',
                    total: ids.length,
                    runId: row.id,
                    scope,
                    owners: Object.fromEntries(parts.map((p) => [p.module, p.assignTo])),
                },
            })
            .catch((err: Error) => logger.warn({ err: err.message, runId: row.id }, 'Could not audit a record transfer'));
        await deps.dispatch(row.id);
        return dto((await deps.store.get(row.id)) ?? row);
    }

    return {
        /** GET /api/admin/users/:id/records: what the user owns per module, what the admin may move, the latest transfer. */
        async records(actor: AuthUser, id: number): Promise<UserRecordsDto> {
            const target = await loadTarget(id);
            const [counts, latest] = await Promise.all([deps.counts(await leaverOf(target)), deps.store.latestForSubject(id)]);
            const modules = counts.map((count): LeaverModuleRow => {
                const info = MASS_MODULES[count.module];
                const label = capital(info.plural);
                const allowed = canDo(actor, info.permission, 'edit');
                const any = count.all + (count.series ?? 0) > 0;
                return { ...count, label, plural: info.plural, canTransfer: allowed && any, reason: allowed ? null : `Needs edit rights on ${label}` };
            });
            return {
                userId: target.id,
                username: target.username,
                fullName: target.fullName,
                isActive: target.isActive,
                modules,
                latestTransfer: latest ? await dto(latest) : null,
            };
        },

        /** POST /api/admin/users/:id/transfer: starts a transfer of an inactive user's records (202). */
        async transfer(actor: AuthUser, id: number, body: unknown): Promise<MassActionDto> {
            const input = leaverTransferBodySchema.parse(body ?? {});
            const target = await loadTarget(id);
            return start(actor, await plan(actor, target, input, { requireInactive: true }));
        },

        /** GET /api/admin/users/:id/transfer: the user's latest transfer with its details (404 when none). */
        async latest(id: number): Promise<MassActionDto> {
            const row = await deps.store.latestForSubject(id);
            if (!row) throw HttpError.notFound('No record transfer for this user.');
            return dto(row);
        },

        /** POST /api/admin/users/:id/transfer/cancel: cancels the latest transfer (409 MASS_ACTION_FINISHED when it ended). */
        async cancelLatest(actor: AuthUser, id: number): Promise<MassActionDto> {
            const target = await loadTarget(id);
            await deps.assertMayManage(actor, target.role);
            const row = await deps.store.latestForSubject(id);
            if (!row) throw HttpError.notFound('No record transfer for this user.');
            return deps.cancel(row.id, actor);
        },

        /**
         * POST /api/admin/users/:id/deactivate with an optional `{ transfer }`: the transfer is checked first (a bad owner
         * answers 400 and nobody is deactivated), then the user is deactivated as before, then the run starts. A run that
         * can't start then (another one started meanwhile, nothing to move) doesn't undo the deactivation: it comes back
         * as `transferError`.
         */
        async deactivate(actor: AuthUser, id: number, body: unknown): Promise<DeactivateResult> {
            const { transfer } = deactivateBodySchema.parse(body ?? {});
            // Your own account: the deactivate's own refusal (SELF_LOCKOUT) answers.
            const checked = transfer && id !== actor.id ? await plan(actor, await loadTarget(id), transfer, { requireInactive: false }) : null;
            const result = await deps.deactivate(actor, id);
            if (!checked) return { ...result, transfer: null, transferError: null };
            try {
                return { ...result, transfer: await start(actor, checked), transferError: null };
            } catch (err) {
                if (err instanceof HttpError) return { ...result, transfer: null, transferError: { code: err.code ?? 'BAD_REQUEST', message: err.message } };
                logger.error({ err: (err as Error).message, userId: id }, 'Could not start a record transfer');
                return { ...result, transfer: null, transferError: { code: 'INTERNAL_ERROR', message: 'The record transfer could not be started. Start it again from the user’s menu.' } };
            }
        },

        /**
         * DELETE /api/admin/users/:id (CRM-465): deletes a deactivated user who owns no records. 409 USER_HAS_RECORDS
         * (with the count per module) while they own any, so nothing is left owned by a name that no longer exists:
         * move them first with a transfer. 409 MASS_ACTION_RUNNING while their transfer still runs. The rest is
         * userAdminService.remove.
         */
        async remove(actor: AuthUser, id: number): Promise<{ id: number; username: string }> {
            const target = await loadTarget(id);
            if (target.id !== actor.id && !target.isActive) {
                await deps.assertMayManage(actor, target.role);
                const latest = await deps.store.latestForSubject(id);
                if (latest && (ACTIVE_STATUSES as readonly string[]).includes(latest.status)) {
                    throw new HttpError('Their record transfer is still running. Wait for it to finish.', 409, { code: 'MASS_ACTION_RUNNING' });
                }
                const owned = (await deps.counts(await leaverOf(target))).filter((c) => c.all + (c.series ?? 0) > 0);
                if (owned.length) {
                    const list = owned.map((c) => `${c.all + (c.series ?? 0)} ${MASS_MODULES[c.module].plural}`).join(', ');
                    const name = target.fullName.trim() || target.username;
                    throw new HttpError(`${name} still owns records (${list}). Move them with Transfer records first.`, 409, { code: 'USER_HAS_RECORDS' });
                }
            }
            return deps.remove(actor, id);
        },
    };
}

// ── Production wiring ────────────────────────────────────────────────────────

export const leaverService = createLeaverService({
    store: prismaMassActionStore,
    loadUser: (id) => prisma.user.findUnique({ where: { id }, select: { id: true, username: true, fullName: true, role: true, isActive: true } }),
    assertMayManage: async (actor, role) => {
        await assertMayManageUser(prisma, actor, role, null);
    },
    assertAssignee: async (username, actor, module) => {
        let stored: string | null;
        try {
            stored = await assertAssigneeValid(prisma as unknown as TransactionClient, username, { actor });
        } catch (err) {
            // The check flags a record form's Assigned To; here the field is that module's new owner.
            if (err instanceof HttpError && err.errors) err.errors = err.errors.map((e) => (e.path[0] === 'assignedTo' ? { ...e, path: ['owners', module] } : e));
            throw err;
        }
        if (!stored) throw fieldError('Pick the new owner.', 400, 'VALIDATION_ERROR', ['owners', module]);
        return stored;
    },
    userNames,
    nameTaken: async (userId, name) =>
        // Equality under the database collation: case-insensitive.
        Boolean(await prisma.user.findFirst({ where: { id: { not: userId }, OR: [{ username: name }, { fullName: name }] }, select: { id: true } })),
    counts: (leaver) => countLeaverRecords(leaver),
    select: async (leaver, scope, modules) => {
        // One context: the stored `selectedAt` is exactly the `now` the selection's SQL used.
        const ctx = await leaverSqlContext();
        return { ids: await selectLeaverIds(leaver, scope, modules, ctx), selectedAt: ctx.now };
    },
    dispatch: (runId) => dispatchMassAction(runId),
    resumeStale: () => massActionService.resumeStale(),
    cancel: (runId, actor) => massActionService.cancel({ id: runId }, actor),
    deactivate: (actor, id) => userAdminService.deactivate(actor, id),
    remove: (actor, id) => userAdminService.remove(actor, id),
    audit: (entry) => auditService.enqueue(entry),
    origin: currentAuditOrigin,
});
