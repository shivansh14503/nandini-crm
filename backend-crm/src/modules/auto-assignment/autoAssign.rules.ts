import { StatusCodes } from 'http-status-codes';
import { z } from 'zod';
import { FIELD_MAX_LENGTH as L } from '../../config/fieldLimits.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService, diffRecords } from '../../services/audit.service.js';
import type { AuthUser } from '../../types/user.types.js';
import { HttpError } from '../../utils/httpError.js';
import type { ConditionField, ConditionGroup } from '../conditions/core/conditions.js';
import { assertValidConditions, conditionGroupSchema } from '../conditions/conditions.validator.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { unchangedSince } from '../shared/unchangedSince.js';
import { ASSIGN_METHODS, type AssignMethod, type AssignmentPool, type AssignmentRuleDef } from './autoAssign.core.js';
import { AUTO_ASSIGN_MODULES, type AutoAssignModule } from './autoAssign.setting.js';

/**
 * Auto-assignment rules (AUT-02): the ordered rules of a module, kept by Automation admins. Changes are audited as
 * CONFIG on `AssignmentRule`. Conditions are checked against the module's fields when saved; people and groups must
 * exist (an inactive person is allowed in a pool, and passed over when picking). A ticket rule can name a helpdesk
 * team (CRM-436).
 */

export const MAX_RULES_PER_MODULE = 100;
export const MAX_POOL_USERS = 200;
export const MAX_POOL_GROUPS = 50;

/** Methods that pick from a pool of people and groups. */
const POOL_METHODS: ReadonlySet<AssignMethod> = new Set(['roundRobin', 'leastOpen']);
/** Modules whose rules can send the record to a helpdesk team. */
const TEAM_MODULES: ReadonlySet<AutoAssignModule> = new Set(['tickets']);

type Db = TransactionClient | typeof prisma;

export const autoAssignModuleSchema = z.enum(AUTO_ASSIGN_MODULES, { error: `Module must be one of: ${AUTO_ASSIGN_MODULES.join(', ')}.` });
const nameSchema = z.string().trim().min(1, { message: 'Give the rule a name.' }).max(120, { message: 'A rule name cannot exceed 120 characters.' });
const poolSchema = z.object({
    users: z
        .array(z.string().trim().min(1).max(L.username))
        .max(MAX_POOL_USERS, { message: `A rule can name at most ${MAX_POOL_USERS} people.` })
        .default([])
        .transform((users) => [...new Map(users.map((u) => [u.toLowerCase(), u])).values()]),
    groupIds: z
        .array(z.number().int().positive())
        .max(MAX_POOL_GROUPS, { message: `A rule can name at most ${MAX_POOL_GROUPS} groups.` })
        .default([])
        .transform((ids) => [...new Set(ids)]),
});

const ruleBody = {
    name: nameSchema,
    isActive: z.boolean().default(true),
    conditions: conditionGroupSchema.default({ match: 'all', conditions: [] }),
    onlyDuringBusinessHours: z.boolean().default(false),
    method: z.enum(ASSIGN_METHODS, { error: 'Pick how the rule assigns: one person, take turns or fewest open records.' }),
    assignee: z.string().trim().min(1).max(L.username).nullish(),
    pool: poolSchema.default({ users: [], groupIds: [] }),
    /** Ticket rules: the helpdesk team the ticket goes to. */
    teamId: z.number().int().positive().nullish(),
};

export const ruleModuleQuerySchema = z.object({ module: autoAssignModuleSchema });
export const ruleIdParamSchema = z.object({ id: z.string().trim().min(1).max(50) });
export const ruleCreateSchema = z.object({ module: autoAssignModuleSchema, ...ruleBody });
/** A rule as the editor sends it to "Test on a record" (not saved). */
export const ruleDraftSchema = z.object({ id: z.string().trim().max(50).optional(), ...ruleBody });
export const ruleUpdateSchema = z.object({
    name: nameSchema.optional(),
    isActive: z.boolean().optional(),
    conditions: conditionGroupSchema.optional(),
    onlyDuringBusinessHours: z.boolean().optional(),
    method: z.enum(ASSIGN_METHODS).optional(),
    assignee: z.string().trim().min(1).max(L.username).nullish(),
    pool: poolSchema.optional(),
    teamId: z.number().int().positive().nullish(),
    /** The `updatedAt` the client read: a rule changed since answers 409 STALE_WRITE. */
    updatedAt: z.iso.datetime({ offset: true, error: 'updatedAt must be the rule’s last update time.' }),
});
export const ruleOrderSchema = z.object({ module: autoAssignModuleSchema, ids: z.array(z.string().trim().min(1).max(50)).max(MAX_RULES_PER_MODULE) });

export interface AssignmentRuleRow {
    id: string;
    module: string;
    name: string;
    sortOrder: number;
    isActive: boolean;
    conditionsJson: string;
    onlyDuringBusinessHours: boolean;
    method: string;
    assignee: string | null;
    poolJson: string | null;
    teamId: number | null;
    createdBy: string;
    updatedBy: string | null;
    createdAt: Date;
    updatedAt: Date;
}

export interface AssignmentRuleDto extends AssignmentRuleDef {
    module: AutoAssignModule;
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

export function parsePool(json: string | null): AssignmentPool {
    const raw = parseJson<Partial<AssignmentPool>>(json, {});
    return {
        users: Array.isArray(raw.users) ? raw.users.filter((u): u is string => typeof u === 'string') : [],
        groupIds: Array.isArray(raw.groupIds) ? raw.groupIds.filter((g): g is number => typeof g === 'number') : [],
    };
}

export function toRuleDef(row: AssignmentRuleRow): AssignmentRuleDef {
    const conditions = parseJson<ConditionGroup>(row.conditionsJson, EMPTY);
    return {
        id: row.id,
        name: row.name,
        isActive: row.isActive,
        conditions: conditions && Array.isArray(conditions.conditions) ? conditions : EMPTY,
        onlyDuringBusinessHours: row.onlyDuringBusinessHours,
        method: (ASSIGN_METHODS as readonly string[]).includes(row.method) ? (row.method as AssignMethod) : 'user',
        assignee: row.assignee,
        pool: parsePool(row.poolJson),
        teamId: row.teamId,
    };
}

export const toRuleDto = (row: AssignmentRuleRow): AssignmentRuleDto => ({
    ...toRuleDef(row),
    module: row.module as AutoAssignModule,
    sortOrder: row.sortOrder,
    createdBy: row.createdBy,
    updatedBy: row.updatedBy,
    updatedAt: row.updatedAt.toISOString(),
});

/** Every rule of the module, in order (inactive ones too: the run log shows them as skipped). */
export async function loadRules(db: Db, module: AutoAssignModule): Promise<AssignmentRuleDef[]> {
    const rows = (await db.assignmentRule.findMany({ where: { module }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })) as AssignmentRuleRow[];
    return rows.map(toRuleDef);
}

const auditSnapshot = (def: AssignmentRuleDef) => ({
    name: def.name,
    isActive: def.isActive,
    conditions: def.conditions,
    onlyDuringBusinessHours: def.onlyDuringBusinessHours,
    method: def.method,
    assignee: def.method === 'user' ? def.assignee : null,
    pool: POOL_METHODS.has(def.method) ? def.pool : null,
    teamId: def.teamId ?? null,
});

const stale = () => new HttpError('This rule was changed by someone else. Reopen it and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });

const fieldError = (path: string[], message: string) => new HttpError(message, StatusCodes.BAD_REQUEST, { code: 'VALIDATION_ERROR', errors: [{ path, message }] });

/** The helpdesk team a rule names, checked: tickets only, and an active team (Admin › Service setup › Helpdesk Teams). */
async function checkedTeam(db: Db, module: AutoAssignModule, method: AssignMethod, teamId: number | null | undefined): Promise<number | null> {
    if (!TEAM_MODULES.has(module)) {
        if (method === 'queue' || teamId) throw fieldError([method === 'queue' ? 'method' : 'teamId'], 'Only ticket rules can send a record to a helpdesk team.');
        return null;
    }
    if (!teamId) {
        if (method === 'queue') throw fieldError(['teamId'], 'Pick the Helpdesk Team whose queue the ticket waits in.');
        return null;
    }
    const team = await db.securityGroup.findFirst({ where: { id: teamId, isHelpdeskTeam: true, isActive: true }, select: { id: true } });
    if (!team) throw fieldError(['teamId'], 'This helpdesk team no longer exists. Reload and pick again.');
    return team.id;
}

/** The rule's shape as stored: who it assigns to (and the team it sends a ticket to), checked against users and groups. */
async function checkedTarget(
    db: Db,
    module: AutoAssignModule,
    method: AssignMethod,
    assignee: string | null | undefined,
    pool: AssignmentPool,
    team: number | null | undefined,
): Promise<{ assignee: string | null; poolJson: string | null; teamId: number | null }> {
    const teamId = await checkedTeam(db, module, method, team);
    if (method === 'queue') return { assignee: null, poolJson: null, teamId };
    if (method === 'user') {
        if (!assignee) throw fieldError(['assignee'], 'Pick the person the rule assigns to.');
        const user = await db.user.findFirst({ where: { username: assignee, isActive: true }, select: { username: true } });
        if (!user) throw fieldError(['assignee'], `"${assignee}" is not an active user.`);
        return { assignee: user.username, poolJson: null, teamId };
    }
    if (pool.users.length === 0 && pool.groupIds.length === 0) throw fieldError(['pool'], 'Pick the people or the security groups the rule takes turns between.');
    const [users, groups] = await Promise.all([
        pool.users.length ? db.user.findMany({ where: { username: { in: pool.users } }, select: { username: true } }) : Promise.resolve([]),
        pool.groupIds.length ? db.securityGroup.findMany({ where: { id: { in: pool.groupIds } }, select: { id: true } }) : Promise.resolve([]),
    ]);
    const known = new Map(users.map((u) => [u.username.toLowerCase(), u.username]));
    const missing = pool.users.filter((u) => !known.has(u.toLowerCase()));
    if (missing.length) throw fieldError(['pool', 'users'], `Unknown users: ${missing.slice(0, 5).join(', ')}.`);
    const groupIds = new Set(groups.map((g) => g.id));
    if (pool.groupIds.some((id) => !groupIds.has(id))) throw fieldError(['pool', 'groupIds'], 'A security group no longer exists. Reload and pick again.');
    return { assignee: null, poolJson: JSON.stringify({ users: pool.users.map((u) => known.get(u.toLowerCase()) as string), groupIds: pool.groupIds }), teamId };
}

export interface AssignmentRulesDeps {
    fields: (module: AutoAssignModule) => Promise<ConditionField[]>;
}

export function createAssignmentRulesService(deps: AssignmentRulesDeps) {
    return {
        async list(module: AutoAssignModule): Promise<AssignmentRuleDto[]> {
            const rows = (await prisma.assignmentRule.findMany({ where: { module }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })) as AssignmentRuleRow[];
            return rows.map(toRuleDto);
        },

        /** A draft rule (the editor's "Test on a record") checked like a save, without saving. */
        async draft(body: z.infer<typeof ruleDraftSchema>, module: AutoAssignModule): Promise<AssignmentRuleDef> {
            assertValidConditions(body.conditions, await deps.fields(module));
            const target = await checkedTarget(prisma, module, body.method, body.assignee, body.pool, body.teamId);
            return {
                id: body.id || 'draft',
                name: body.name,
                isActive: true,
                conditions: body.conditions,
                onlyDuringBusinessHours: body.onlyDuringBusinessHours,
                method: body.method,
                assignee: target.assignee,
                pool: parsePool(target.poolJson),
                teamId: target.teamId,
            };
        },

        async create(body: z.infer<typeof ruleCreateSchema>, user: AuthUser): Promise<AssignmentRuleDto> {
            assertValidConditions(body.conditions, await deps.fields(body.module));
            const row = await runInTransaction(async (tx) => {
                await acquireLocks(tx, [`assignment-rules:${body.module}`]);
                const target = await checkedTarget(tx, body.module, body.method, body.assignee, body.pool, body.teamId);
                const count = await tx.assignmentRule.count({ where: { module: body.module } });
                if (count >= MAX_RULES_PER_MODULE) {
                    throw new HttpError(`A module can have at most ${MAX_RULES_PER_MODULE} rules. Delete one first.`, StatusCodes.CONFLICT, { code: 'ASSIGNMENT_RULE_LIMIT' });
                }
                const last = await tx.assignmentRule.aggregate({ where: { module: body.module }, _max: { sortOrder: true } });
                const created = (await tx.assignmentRule.create({
                    data: {
                        module: body.module,
                        name: body.name,
                        sortOrder: (last._max.sortOrder ?? 0) + 1,
                        isActive: body.isActive,
                        conditionsJson: JSON.stringify(body.conditions),
                        onlyDuringBusinessHours: body.onlyDuringBusinessHours,
                        method: body.method,
                        ...target,
                        createdBy: user.username,
                    },
                })) as AssignmentRuleRow;
                await auditService.record(tx, {
                    entityType: 'AssignmentRule',
                    entityId: created.id,
                    action: 'CREATE',
                    changedBy: user.username,
                    changes: { module: created.module, ...auditSnapshot(toRuleDef(created)) },
                });
                return created;
            });
            return toRuleDto(row);
        },

        async update(id: string, body: z.infer<typeof ruleUpdateSchema>, user: AuthUser): Promise<AssignmentRuleDto> {
            const before = (await prisma.assignmentRule.findUnique({ where: { id } })) as AssignmentRuleRow | null;
            if (!before) throw HttpError.notFound('Rule not found');
            if (before.updatedAt.getTime() !== new Date(body.updatedAt).getTime()) throw stale();
            const prev = toRuleDef(before);
            const module = before.module as AutoAssignModule;
            if (body.conditions) assertValidConditions(body.conditions, await deps.fields(module));
            const row = await runInTransaction(async (tx) => {
                const method = body.method ?? prev.method;
                const touchesTarget = body.method !== undefined || body.assignee !== undefined || body.pool !== undefined || body.teamId !== undefined;
                const target = touchesTarget
                    ? await checkedTarget(tx, module, method, body.assignee !== undefined ? body.assignee : prev.assignee, body.pool ?? prev.pool, body.teamId !== undefined ? body.teamId : prev.teamId)
                    : { assignee: before.assignee, poolJson: before.poolJson, teamId: before.teamId };
                const done = await tx.assignmentRule.updateMany({
                    where: { id, updatedAt: unchangedSince(before.updatedAt) },
                    data: {
                        ...(body.name !== undefined ? { name: body.name } : {}),
                        ...(body.isActive !== undefined ? { isActive: body.isActive } : {}),
                        ...(body.conditions ? { conditionsJson: JSON.stringify(body.conditions) } : {}),
                        ...(body.onlyDuringBusinessHours !== undefined ? { onlyDuringBusinessHours: body.onlyDuringBusinessHours } : {}),
                        method,
                        ...target,
                        updatedAt: new Date(),
                        updatedBy: user.username,
                    },
                });
                if (done.count === 0) throw stale();
                const after = (await tx.assignmentRule.findUnique({ where: { id } })) as AssignmentRuleRow;
                // A new pool starts its turns afresh.
                if (target.poolJson !== before.poolJson || method !== prev.method) await tx.assignmentCursor.deleteMany({ where: { ruleId: id } });
                const changes = diffRecords(auditSnapshot(prev), auditSnapshot(toRuleDef(after)));
                if (Object.keys(changes).length > 0) {
                    const action = Object.keys(changes).length === 1 && changes.isActive ? 'STATUS_CHANGE' : 'UPDATE';
                    await auditService.record(tx, { entityType: 'AssignmentRule', entityId: id, action, changedBy: user.username, changes });
                }
                return after;
            });
            return toRuleDto(row);
        },

        async remove(id: string, user: AuthUser): Promise<void> {
            await runInTransaction(async (tx) => {
                const row = (await tx.assignmentRule.findUnique({ where: { id } })) as AssignmentRuleRow | null;
                if (!row) throw HttpError.notFound('Rule not found');
                await tx.assignmentRule.delete({ where: { id } });
                await auditService.record(tx, {
                    entityType: 'AssignmentRule',
                    entityId: id,
                    action: 'DELETE',
                    changedBy: user.username,
                    changes: { module: row.module, ...auditSnapshot(toRuleDef(row)) },
                });
            });
        },

        /** New order of the module's rules: `ids` must be exactly its rules. */
        async reorder(body: z.infer<typeof ruleOrderSchema>, user: AuthUser): Promise<AssignmentRuleDto[]> {
            await runInTransaction(async (tx) => {
                await acquireLocks(tx, [`assignment-rules:${body.module}`]);
                const rows = (await tx.assignmentRule.findMany({ where: { module: body.module }, orderBy: [{ sortOrder: 'asc' }, { createdAt: 'asc' }] })) as AssignmentRuleRow[];
                const ids = new Set(rows.map((r) => r.id));
                if (body.ids.length !== rows.length || new Set(body.ids).size !== rows.length || body.ids.some((id) => !ids.has(id))) {
                    throw new HttpError('The rules changed while you were ordering them. Reload and try again.', StatusCodes.CONFLICT, { code: 'STALE_WRITE' });
                }
                const before = rows.map((r) => r.name);
                for (const [i, id] of body.ids.entries()) {
                    const row = rows.find((r) => r.id === id) as AssignmentRuleRow;
                    if (row.sortOrder !== i + 1) await tx.assignmentRule.updateMany({ where: { id }, data: { sortOrder: i + 1 } });
                }
                const after = body.ids.map((id) => (rows.find((r) => r.id === id) as AssignmentRuleRow).name);
                if (before.join('\u0000') !== after.join('\u0000')) {
                    await auditService.record(tx, {
                        entityType: 'AssignmentRule',
                        entityId: body.module,
                        action: 'UPDATE',
                        changedBy: user.username,
                        changes: { name: `Rule order (${body.module})`, order: { from: before, to: after } },
                    });
                }
            });
            return this.list(body.module);
        },
    };
}
