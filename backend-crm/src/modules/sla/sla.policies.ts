import { StatusCodes } from 'http-status-codes';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError, type ApiFieldError } from '../../utils/httpError.js';
import { conditionFieldsFor } from '../conditions/conditionFields.js';
import { assertValidConditions } from '../conditions/conditions.validator.js';
import type { ConditionField, ConditionGroup, ConditionOption } from '../conditions/core/conditions.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { MAX_SLA_POLICIES, SLA_CONTRACT_TYPE_FIELD, SLA_UNANSWERED_STATUS } from './sla.constants.js';
import type { SlaPolicyInput } from './sla.validator.js';

/**
 * SLA policies (AUT-04): the ordered policies kept by Service setup admins. A save checks the conditions against the
 * ticket's fields and the statuses, priority and person the policy names. Changes are audited on `SlaPolicy`.
 */

type Db = TransactionClient | typeof prisma;

export interface SlaPolicyRow {
    id: string;
    name: string;
    description: string | null;
    isActive: boolean;
    sortOrder: number;
    conditionsJson: string;
    firstResponseMinutes: number | null;
    resolutionMinutes: number | null;
    pauseStatusesJson: string;
    escalateTo: string | null;
    escalatePriority: string | null;
    createdBy: string;
    updatedBy: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface SlaPolicyDef {
    id: string;
    name: string;
    description: string | null;
    isActive: boolean;
    conditions: ConditionGroup;
    firstResponseMinutes: number | null;
    resolutionMinutes: number | null;
    pauseStatuses: string[];
    escalateTo: string | null;
    escalatePriority: string | null;
}

export interface SlaPolicyDto extends SlaPolicyDef {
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

export function toPolicyDef(row: SlaPolicyRow): SlaPolicyDef {
    const conditions = parseJson<ConditionGroup>(row.conditionsJson, EMPTY);
    const pauseStatuses = parseJson<unknown>(row.pauseStatusesJson, []);
    return {
        id: row.id,
        name: row.name,
        description: row.description,
        isActive: row.isActive,
        conditions: conditions && Array.isArray(conditions.conditions) ? conditions : EMPTY,
        firstResponseMinutes: row.firstResponseMinutes,
        resolutionMinutes: row.resolutionMinutes,
        pauseStatuses: Array.isArray(pauseStatuses) ? pauseStatuses.map(String) : [],
        escalateTo: row.escalateTo,
        escalatePriority: row.escalatePriority,
    };
}

const toPolicyDto = (row: SlaPolicyRow): SlaPolicyDto => ({
    ...toPolicyDef(row),
    sortOrder: row.sortOrder,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
});

const ORDER = [{ sortOrder: 'asc' as const }, { createdAt: 'asc' as const }];
const LOCK = 'sla-policies';

/** The active policies, in order. */
export async function activeSlaPolicies(db: Db): Promise<SlaPolicyDef[]> {
    const rows = (await db.slaPolicy.findMany({ where: { isActive: true }, orderBy: ORDER })) as SlaPolicyRow[];
    return rows.map(toPolicyDef);
}

/**
 * Fields a policy's conditions can test: the ticket's own, and the Contract Type of the organization's running
 * contracts (a ticket has no contract of its own).
 */
export async function slaConditionFields(): Promise<ConditionField[]> {
    const [ticket, contract] = await Promise.all([conditionFieldsFor('tickets'), conditionFieldsFor('contracts')]);
    const contractType = contract.find((f) => f.key === 'contractType');
    return contractType ? [...ticket, { ...contractType, key: SLA_CONTRACT_TYPE_FIELD, label: 'Contract Type (the organization’s running contracts)' }] : ticket;
}

export interface SlaPolicyOptions {
    fields: ConditionField[];
    /** Ticket statuses that can pause the clock (every status but New and the closed ones). */
    statuses: ConditionOption[];
    priorities: ConditionOption[];
}

const optionsOf = (fields: readonly ConditionField[], key: string): ConditionOption[] => [...(fields.find((f) => f.key === key)?.options ?? [])];
const sameText = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

export async function slaPolicyOptions(): Promise<SlaPolicyOptions> {
    const fields = await slaConditionFields();
    const fixed = [SLA_UNANSWERED_STATUS, ...TICKET_CLOSED_STATUSES];
    return {
        fields,
        statuses: optionsOf(fields, 'ticketStatus').filter((o) => !fixed.some((s) => sameText(s, o.value))),
        priorities: optionsOf(fields, 'ticketPriority'),
    };
}

const auditSnapshot = (def: SlaPolicyDef) => ({
    name: def.name,
    description: def.description,
    isActive: def.isActive,
    conditions: def.conditions,
    firstResponseMinutes: def.firstResponseMinutes,
    resolutionMinutes: def.resolutionMinutes,
    pauseStatuses: def.pauseStatuses,
    escalateTo: def.escalateTo,
    escalatePriority: def.escalatePriority,
});

const stale = () => new HttpError('This policy was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
const invalid = (errors: ApiFieldError[]) => new HttpError(errors[0].message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors });

/** A policy's body checked against the ticket module. Returns the policy as it will be stored. */
async function checkedPolicy(db: Db, body: SlaPolicyInput): Promise<Omit<SlaPolicyDef, 'id'>> {
    const options = await slaPolicyOptions();
    assertValidConditions(body.conditions, options.fields);
    const errors: ApiFieldError[] = [];
    if (body.firstResponseMinutes === null && body.resolutionMinutes === null) {
        errors.push({ path: ['resolutionMinutes'], message: 'Set a first response time, a resolution time, or both.' });
    }
    if (body.firstResponseMinutes !== null && body.resolutionMinutes !== null && body.firstResponseMinutes > body.resolutionMinutes) {
        errors.push({ path: ['firstResponseMinutes'], message: 'The first response time can’t be longer than the resolution time.' });
    }
    const pauseStatuses = body.pauseStatuses.map((status) => options.statuses.find((o) => sameText(o.value, status))?.value ?? null);
    if (pauseStatuses.includes(null)) errors.push({ path: ['pauseStatuses'], message: 'Pick the pausing statuses from the list.' });
    const priority = body.escalatePriority ? (options.priorities.find((o) => sameText(o.value, body.escalatePriority as string))?.value ?? null) : null;
    if (body.escalatePriority && !priority) errors.push({ path: ['escalatePriority'], message: 'Pick a Ticket Priority from the list.' });
    let escalateTo: string | null = null;
    if (body.escalateTo) {
        const user = await db.user.findFirst({ where: { username: body.escalateTo }, select: { username: true, isActive: true, isGroupUser: true } });
        if (!user?.isActive || user.isGroupUser) errors.push({ path: ['escalateTo'], message: `"${body.escalateTo}" is not an active user.` });
        else escalateTo = user.username;
    }
    if (errors.length) throw invalid(errors);
    return {
        name: body.name,
        description: body.description,
        isActive: body.isActive,
        conditions: body.conditions,
        firstResponseMinutes: body.firstResponseMinutes,
        resolutionMinutes: body.resolutionMinutes,
        pauseStatuses: pauseStatuses as string[],
        escalateTo,
        escalatePriority: priority,
    };
}

const policyData = (def: Omit<SlaPolicyDef, 'id'>) => ({
    name: def.name,
    description: def.description,
    isActive: def.isActive,
    conditionsJson: JSON.stringify(def.conditions),
    firstResponseMinutes: def.firstResponseMinutes,
    resolutionMinutes: def.resolutionMinutes,
    pauseStatusesJson: JSON.stringify(def.pauseStatuses),
    escalateTo: def.escalateTo,
    escalatePriority: def.escalatePriority,
});

export const slaPoliciesService = (() => {
    const write = async (before: SlaPolicyRow, data: Partial<ReturnType<typeof policyData>>, user: AuthUser): Promise<SlaPolicyDto> => {
        const row = await runInTransaction(async (tx) => {
            const done = await tx.slaPolicy.updateMany({ where: { id: before.id, updatedAt: unchangedSince(before.updatedAt) }, data: { ...data, updatedAt: new Date(), updatedBy: user.username } });
            if (done.count === 0) throw stale();
            const after = (await tx.slaPolicy.findUnique({ where: { id: before.id } })) as SlaPolicyRow;
            const changes = diffRecords(auditSnapshot(toPolicyDef(before)), auditSnapshot(toPolicyDef(after)));
            if (Object.keys(changes).length > 0) {
                const action = Object.keys(changes).length === 1 && changes.isActive ? 'STATUS_CHANGE' : 'UPDATE';
                await auditService.record(tx, { entityType: 'SlaPolicy', entityId: before.id, action, changedBy: user.username, changes });
            }
            return after;
        });
        return toPolicyDto(row);
    };

    const find = async (id: string, updatedAt: string): Promise<SlaPolicyRow> => {
        const before = (await prisma.slaPolicy.findUnique({ where: { id } })) as SlaPolicyRow | null;
        if (!before) throw HttpError.notFound('Policy not found');
        if (before.updatedAt.getTime() !== new Date(updatedAt).getTime()) throw stale();
        return before;
    };

    const list = async (): Promise<SlaPolicyDto[]> => ((await prisma.slaPolicy.findMany({ orderBy: ORDER })) as SlaPolicyRow[]).map(toPolicyDto);

    return {
        list,

        async create(body: SlaPolicyInput, user: AuthUser): Promise<SlaPolicyDto> {
            const def = await checkedPolicy(prisma, body);
            const row = await runInTransaction(async (tx) => {
                await acquireLocks(tx, [LOCK]);
                if ((await tx.slaPolicy.count()) >= MAX_SLA_POLICIES) {
                    throw new HttpError(`There can be at most ${MAX_SLA_POLICIES} SLA policies. Delete one first.`, StatusCodes.CONFLICT, { code: 'SLA_POLICY_LIMIT' });
                }
                const last = await tx.slaPolicy.aggregate({ _max: { sortOrder: true } });
                const created = (await tx.slaPolicy.create({ data: { sortOrder: (last._max.sortOrder ?? 0) + 1, ...policyData(def), createdBy: user.username } })) as SlaPolicyRow;
                await auditService.record(tx, { entityType: 'SlaPolicy', entityId: created.id, action: 'CREATE', changedBy: user.username, changes: auditSnapshot(toPolicyDef(created)) });
                return created;
            });
            return toPolicyDto(row);
        },

        async update(id: string, body: SlaPolicyInput & { updatedAt: string }, user: AuthUser): Promise<SlaPolicyDto> {
            const before = await find(id, body.updatedAt);
            return write(before, policyData(await checkedPolicy(prisma, body)), user);
        },

        /** The list's on / off switch: no other check (a policy that was valid when saved stays so). */
        async setActive(id: string, isActive: boolean, updatedAt: string, user: AuthUser): Promise<SlaPolicyDto> {
            return write(await find(id, updatedAt), { isActive }, user);
        },

        async remove(id: string, user: AuthUser): Promise<void> {
            await runInTransaction(async (tx) => {
                const row = (await tx.slaPolicy.findUnique({ where: { id } })) as SlaPolicyRow | null;
                if (!row) throw HttpError.notFound('Policy not found');
                await tx.slaPolicy.delete({ where: { id } });
                await auditService.record(tx, { entityType: 'SlaPolicy', entityId: id, action: 'DELETE', changedBy: user.username, changes: auditSnapshot(toPolicyDef(row)) });
            });
        },

        /** New order of the policies: `ids` must be exactly the policies. */
        async reorder(ids: string[], user: AuthUser): Promise<SlaPolicyDto[]> {
            await runInTransaction(async (tx) => {
                await acquireLocks(tx, [LOCK]);
                const rows = (await tx.slaPolicy.findMany({ orderBy: ORDER })) as SlaPolicyRow[];
                const byId = new Map(rows.map((r) => [r.id, r]));
                if (ids.length !== rows.length || new Set(ids).size !== rows.length || ids.some((id) => !byId.has(id))) {
                    throw new HttpError('The policies changed while you were ordering them. Reload and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
                }
                const before = rows.map((r) => r.name);
                for (const [i, id] of ids.entries()) {
                    if ((byId.get(id) as SlaPolicyRow).sortOrder !== i + 1) await tx.slaPolicy.updateMany({ where: { id }, data: { sortOrder: i + 1 } });
                }
                const after = ids.map((id) => (byId.get(id) as SlaPolicyRow).name);
                if (before.join('\u0000') !== after.join('\u0000')) {
                    await auditService.record(tx, { entityType: 'SlaPolicy', entityId: 'order', action: 'UPDATE', changedBy: user.username, changes: { name: 'Policy order', order: { from: before, to: after } } });
                }
            });
            return list();
        },
    };
})();
