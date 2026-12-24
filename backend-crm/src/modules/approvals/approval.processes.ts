import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { conditionFieldsFor } from '../conditions/conditionFields.js';
import { assertValidConditions } from '../conditions/conditions.validator.js';
import type { ConditionField, ConditionGroup } from '../conditions/core/conditions.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import { MAX_PROCESSES_PER_MODULE, MODULE_HOLDS, type ApprovalModule } from './approval.constants.js';
import { cancelPendingRequests } from './approval.requests.js';
import { approvalFields, parseHolds, stepIsEmpty, usesChangeOperator, type ApprovalProcessDef, type ApprovalStep } from './approval.core.js';
import type { ProcessCreateInput, ProcessDraftInput, ProcessUpdateInput } from './approval.validator.js';

/**
 * Approval processes (AUT-03): the ordered processes of a module, kept by Automation admins. A save checks the entry
 * conditions against the module's fields and every step against the people, roles and groups it names. Changes are
 * audited on `ApprovalProcess`. A process turned off or deleted cancels its waiting requests.
 */

type Db = TransactionClient | typeof prisma;

export interface ApprovalProcessRow {
    id: string;
    module: string;
    name: string;
    description: string | null;
    isActive: boolean;
    sortOrder: number;
    conditionsJson: string;
    stepsJson: string;
    reminderHours: number | null;
    escalateHours: number | null;
    escalateTo: string | null;
    fallbackApprover: string | null;
    whenNobody: string;
    exemptAdmins: boolean;
    holdsJson: string | null;
    createdBy: string;
    updatedBy: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface ApprovalProcessDto extends ApprovalProcessDef {
    sortOrder: number;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
}

const EMPTY: ConditionGroup = { match: 'all', conditions: [] };

function parseJson<T>(json: string | null, fallback: T): T {
    if (!json) return fallback;
    try {
        return JSON.parse(json) as T;
    } catch {
        return fallback;
    }
}

/** A stored step: steps saved before CRM-650 named one kind of approver in `type`. */
type StoredStep = Partial<ApprovalStep> & { type?: string };

/**
 * Steps as stored (a request's snapshot or a process's column), with every list present. A step saved before CRM-650
 * (`type: 'manager'`) asks the manager; its other `type`s kept only their own list, so they read the same. Pure.
 */
export function parseSteps(json: string | null): ApprovalStep[] {
    const raw = parseJson<StoredStep[]>(json, []);
    if (!Array.isArray(raw)) return [];
    return raw.map((s) => ({
        manager: s.manager === true || s.type === 'manager',
        users: Array.isArray(s.users) ? s.users.map(String) : [],
        roleIds: Array.isArray(s.roleIds) ? s.roleIds.map(Number) : [],
        groupIds: Array.isArray(s.groupIds) ? s.groupIds.map(Number) : [],
        mode: s.mode === 'all' ? 'all' : 'any',
    }));
}

export function toProcessDef(row: ApprovalProcessRow): ApprovalProcessDef {
    const conditions = parseJson<ConditionGroup>(row.conditionsJson, EMPTY);
    return {
        id: row.id,
        module: row.module as ApprovalModule,
        name: row.name,
        description: row.description,
        isActive: row.isActive,
        conditions: conditions && Array.isArray(conditions.conditions) ? conditions : EMPTY,
        steps: parseSteps(row.stepsJson),
        reminderHours: row.reminderHours,
        escalateHours: row.escalateHours,
        escalateTo: row.escalateTo,
        fallbackApprover: row.fallbackApprover,
        whenNobody: row.whenNobody === 'skip' ? 'skip' : 'admins',
        exemptAdmins: row.exemptAdmins,
        holds: parseHolds(row.module as ApprovalModule, row.holdsJson),
    };
}

export const toProcessDto = (row: ApprovalProcessRow): ApprovalProcessDto => ({
    ...toProcessDef(row),
    sortOrder: row.sortOrder,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
});

const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];

/** The module's active processes, in order. */
export async function activeProcesses(db: Db, module: string): Promise<ApprovalProcessDef[]> {
    const rows = (await db.approvalProcess.findMany({ where: { module, isActive: true }, orderBy: ORDER })) as ApprovalProcessRow[];
    return rows.map(toProcessDef);
}

const auditSnapshot = (def: ApprovalProcessDef) => ({
    name: def.name,
    description: def.description,
    isActive: def.isActive,
    conditions: def.conditions,
    steps: def.steps,
    reminderHours: def.reminderHours,
    escalateHours: def.escalateHours,
    escalateTo: def.escalateTo,
    fallbackApprover: def.fallbackApprover,
    whenNobody: def.whenNobody,
    exemptAdmins: def.exemptAdmins,
    holds: def.holds,
});

const stale = () => new HttpError('This process was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

const invalid = (errors: ApiFieldError[]) => new HttpError(errors[0].message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors });

/** Fields the entry conditions of a module can test. */
export async function approvalConditionFields(module: ApprovalModule): Promise<ConditionField[]> {
    return approvalFields(module, await conditionFieldsFor(module));
}

/** A process's body checked against its module. Returns the definition as it will be stored. */
export async function checkedProcess(db: Db, module: ApprovalModule, body: ProcessDraftInput): Promise<Omit<ApprovalProcessDef, 'id'>> {
    const fields = await approvalConditionFields(module);
    assertValidConditions(body.conditions, fields);
    if (usesChangeOperator(body.conditions)) {
        throw invalid([{ path: ['conditions'], message: 'An approval looks at the record as it is: "changed" conditions can’t be used here.' }]);
    }
    const errors: ApiFieldError[] = [];
    const usernames = new Set<string>();
    const roleIds = new Set<number>();
    const groupIds = new Set<number>();
    for (const step of body.steps) {
        step.users.forEach((u) => usernames.add(u));
        step.roleIds.forEach((r) => roleIds.add(r));
        step.groupIds.forEach((g) => groupIds.add(g));
    }
    if (body.escalateTo) usernames.add(body.escalateTo);
    if (body.fallbackApprover) usernames.add(body.fallbackApprover);
    const [users, roles, groups] = await Promise.all([
        usernames.size ? db.user.findMany({ where: { username: { in: [...usernames] } }, select: { username: true, isActive: true, isGroupUser: true } }) : Promise.resolve([]),
        roleIds.size ? db.role.findMany({ where: { id: { in: [...roleIds] } }, select: { id: true } }) : Promise.resolve([]),
        groupIds.size ? db.securityGroup.findMany({ where: { id: { in: [...groupIds] }, isActive: true }, select: { id: true } }) : Promise.resolve([]),
    ]);
    const userByKey = new Map(users.map((u) => [u.username.toLowerCase(), u]));
    const person = (name: string) => {
        const user = userByKey.get(name.toLowerCase());
        return user?.isActive && !user.isGroupUser ? user.username : null;
    };
    const roleSet = new Set(roles.map((r) => r.id));
    const groupSet = new Set(groups.map((g) => g.id));

    const steps: ApprovalStep[] = body.steps.map((step, i) => {
        const at = (key: string) => ['steps', String(i), key];
        const clean: ApprovalStep = { manager: step.manager, users: step.users.map((u) => person(u) ?? u), roleIds: step.roleIds, groupIds: step.groupIds, mode: step.mode };
        if (stepIsEmpty(clean)) errors.push({ path: at('users'), message: "Pick who approves this step: the requester's manager, people, roles or groups." });
        const missing = step.users.filter((u) => !person(u));
        if (missing.length) errors.push({ path: at('users'), message: `Not active users: ${missing.slice(0, 5).join(', ')}.` });
        if (step.roleIds.some((id) => !roleSet.has(id))) errors.push({ path: at('roleIds'), message: 'A role no longer exists. Reload and pick again.' });
        if (step.groupIds.some((id) => !groupSet.has(id))) errors.push({ path: at('groupIds'), message: 'A group no longer exists or is inactive. Reload and pick again.' });
        // Only the requester's manager can't be "all": it is one person.
        if (!step.manager || step.users.length || step.roleIds.length || step.groupIds.length) return clean;
        return { ...clean, mode: 'any' };
    });
    const named = (key: 'escalateTo' | 'fallbackApprover'): string | null => {
        const value = body[key];
        if (!value) return null;
        const username = person(value);
        if (!username) errors.push({ path: [key], message: `"${value}" is not an active user.` });
        return username;
    };
    const escalateTo = named('escalateTo');
    const fallbackApprover = named('fallbackApprover');
    if (errors.length) throw invalid(errors);
    return {
        module,
        name: body.name,
        description: body.description,
        isActive: body.isActive,
        conditions: body.conditions,
        steps,
        reminderHours: body.reminderHours,
        escalateHours: body.escalateHours,
        // Without an escalation time there is nobody to escalate to.
        escalateTo: body.escalateHours ? escalateTo : null,
        fallbackApprover,
        whenNobody: body.whenNobody,
        exemptAdmins: body.exemptAdmins,
        // Only the module's own holds; none sent: all of them.
        holds: body.holds ? MODULE_HOLDS[module].filter((hold) => body.holds?.includes(hold)) : [...MODULE_HOLDS[module]],
    };
}

const processData = (def: Omit<ApprovalProcessDef, 'id'>) => ({
    name: def.name,
    description: def.description,
    isActive: def.isActive,
    conditionsJson: JSON.stringify(def.conditions),
    stepsJson: JSON.stringify(def.steps),
    reminderHours: def.reminderHours,
    escalateHours: def.escalateHours,
    escalateTo: def.escalateTo,
    fallbackApprover: def.fallbackApprover,
    whenNobody: def.whenNobody,
    exemptAdmins: def.exemptAdmins,
    holdsJson: JSON.stringify(def.holds),
});

export const approvalProcessesService = (() => {
    const write = async (before: ApprovalProcessRow, data: Partial<ReturnType<typeof processData>>, user: AuthUser): Promise<ApprovalProcessDto> => {
        const row = await runInTransaction(async (tx) => {
            const done = await tx.approvalProcess.updateMany({ where: { id: before.id, updatedAt: unchangedSince(before.updatedAt) }, data: { ...data, updatedAt: new Date(), updatedBy: user.username } });
            if (done.count === 0) throw stale();
            const after = (await tx.approvalProcess.findUnique({ where: { id: before.id } })) as ApprovalProcessRow;
            const changes = diffRecords(auditSnapshot(toProcessDef(before)), auditSnapshot(toProcessDef(after)));
            if (Object.keys(changes).length > 0) {
                const action = Object.keys(changes).length === 1 && changes.isActive ? 'STATUS_CHANGE' : 'UPDATE';
                await auditService.record(tx, { entityType: 'ApprovalProcess', entityId: before.id, action, changedBy: user.username, changes });
            }
            return after;
        });
        if (before.isActive && !row.isActive) await cancelPendingRequests({ processId: row.id }, `The approval process "${row.name}" was turned off`);
        return toProcessDto(row);
    };

    const find = async (id: string, updatedAt: string): Promise<ApprovalProcessRow> => {
        const before = (await prisma.approvalProcess.findUnique({ where: { id } })) as ApprovalProcessRow | null;
        if (!before) throw HttpError.notFound('Process not found');
        if (before.updatedAt.getTime() !== new Date(updatedAt).getTime()) throw stale();
        return before;
    };

    const list = async (module: ApprovalModule): Promise<ApprovalProcessDto[]> => {
        const rows = (await prisma.approvalProcess.findMany({ where: { module }, orderBy: ORDER })) as ApprovalProcessRow[];
        return rows.map(toProcessDto);
    };

    return {
        list,

        async create(body: ProcessCreateInput, user: AuthUser): Promise<ApprovalProcessDto> {
            const def = await checkedProcess(prisma, body.module, body);
            const row = await runInTransaction(async (tx) => {
                await acquireLocks(tx, [`approval-processes:${body.module}`]);
                const count = await tx.approvalProcess.count({ where: { module: body.module } });
                if (count >= MAX_PROCESSES_PER_MODULE) {
                    throw new HttpError(`A module can have at most ${MAX_PROCESSES_PER_MODULE} approval processes. Delete one first.`, StatusCodes.CONFLICT, { code: 'APPROVAL_PROCESS_LIMIT' });
                }
                const last = await tx.approvalProcess.aggregate({ where: { module: body.module }, _max: { sortOrder: true } });
                const created = (await tx.approvalProcess.create({
                    data: { module: body.module, sortOrder: (last._max.sortOrder ?? 0) + 1, ...processData(def), createdBy: user.username },
                })) as ApprovalProcessRow;
                await auditService.record(tx, {
                    entityType: 'ApprovalProcess',
                    entityId: created.id,
                    action: 'CREATE',
                    changedBy: user.username,
                    changes: { module: created.module, ...auditSnapshot(toProcessDef(created)) },
                });
                return created;
            });
            return toProcessDto(row);
        },

        async update(id: string, body: ProcessUpdateInput, user: AuthUser): Promise<ApprovalProcessDto> {
            const before = await find(id, body.updatedAt);
            return write(before, processData(await checkedProcess(prisma, before.module as ApprovalModule, body)), user);
        },

        /** The list's on / off switch: no other check (a process that was valid when saved stays so). */
        async setActive(id: string, isActive: boolean, updatedAt: string, user: AuthUser): Promise<ApprovalProcessDto> {
            return write(await find(id, updatedAt), { isActive }, user);
        },

        async remove(id: string, user: AuthUser): Promise<void> {
            const name = await runInTransaction(async (tx) => {
                const row = (await tx.approvalProcess.findUnique({ where: { id } })) as ApprovalProcessRow | null;
                if (!row) throw HttpError.notFound('Process not found');
                await tx.approvalProcess.delete({ where: { id } });
                await auditService.record(tx, {
                    entityType: 'ApprovalProcess',
                    entityId: id,
                    action: 'DELETE',
                    changedBy: user.username,
                    changes: { module: row.module, ...auditSnapshot(toProcessDef(row)) },
                });
                return row.name;
            });
            await cancelPendingRequests({ processId: id }, `The approval process "${name}" was deleted`);
        },

        /** New order of the module's processes: `ids` must be exactly its processes. */
        async reorder(module: ApprovalModule, ids: string[], user: AuthUser): Promise<ApprovalProcessDto[]> {
            await runInTransaction(async (tx) => {
                await acquireLocks(tx, [`approval-processes:${module}`]);
                const rows = (await tx.approvalProcess.findMany({ where: { module }, orderBy: ORDER })) as ApprovalProcessRow[];
                const known = new Set(rows.map((r) => r.id));
                if (ids.length !== rows.length || new Set(ids).size !== rows.length || ids.some((id) => !known.has(id))) {
                    throw new HttpError('The processes changed while you were ordering them. Reload and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
                }
                const before = rows.map((r) => r.name);
                for (const [i, id] of ids.entries()) {
                    const row = rows.find((r) => r.id === id) as ApprovalProcessRow;
                    if (row.sortOrder !== i + 1) await tx.approvalProcess.updateMany({ where: { id }, data: { sortOrder: i + 1 } });
                }
                const after = ids.map((id) => (rows.find((r) => r.id === id) as ApprovalProcessRow).name);
                if (before.join('\u0000') !== after.join('\u0000')) {
                    await auditService.record(tx, {
                        entityType: 'ApprovalProcess',
                        entityId: module,
                        action: 'UPDATE',
                        changedBy: user.username,
                        changes: { name: `Process order (${module})`, order: { from: before, to: after } },
                    });
                }
            });
            return list(module);
        },
    };
})();
