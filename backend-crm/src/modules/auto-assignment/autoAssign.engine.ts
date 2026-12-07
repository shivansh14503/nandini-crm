import { prisma, type TransactionClient } from '../../config/prisma.js';
import type { AuthUser } from '../../types/user.types.js';
import { currentAuditOrigin } from '../../services/auditContext.js';
import { HttpError } from '../../utils/httpError.js';
import { businessNow } from '../../validators/notInPast.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import { isOpenAt } from '../business-hours/businessTime.js';
import { conditionFieldsFromForm, type ConditionField } from '../conditions/core/conditions.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { formConfigService } from '../form-configs/formConfig.service.js';
import { loadRatingConfig } from '../leads/lead.followUp.js';
import { descendantIds } from '../security-groups/securityGroup.tree.js';
import { acquireLocks } from '../shared/transactions.js';
import { decideAssignment, type AssignmentDecision, type AssignmentRuleDef, type Candidate } from './autoAssign.core.js';
import { loadAutoAssignment, type AutoAssignModule } from './autoAssign.setting.js';
import { loadRules } from './autoAssign.rules.js';

/**
 * Auto-assignment engine, database side (AUT-02): loads the module's rules, its condition fields, the people of a
 * rule and the round-robin turn, runs the core (`autoAssign.core.ts`) and writes the run log row (F-05). Runs inside
 * the record's create transaction, so the turn it takes and the log row commit with the record.
 */

type Db = TransactionClient | typeof prisma;

/** The Entity type each module's records have in the audit and run logs. */
export const ENTITY_TYPES: Readonly<Record<AutoAssignModule, string>> = { leads: 'Lead' };

/** Fields a module's rules can test (Form Builder fields, record fields; users as options of user fields). */
export async function conditionFieldsFor(module: AutoAssignModule): Promise<ConditionField[]> {
    const [configs, users] = await Promise.all([
        formConfigService.getAllConfigs(true),
        prisma.user.findMany({ where: { isActive: true }, select: { username: true, fullName: true }, orderBy: { fullName: 'asc' } }),
    ]);
    return conditionFieldsFromForm(
        configs.fieldsByModule[module] ?? [],
        configs.categories.map((c) => ({ key: c.key, options: c.options })),
        users.map((u) => ({ value: u.username, label: u.fullName.trim() || u.username })),
    );
}

const DAY_MS = 86_400_000;

/** A record (create input or saved row) with the record fields every module has, for the conditions. */
export function conditionRecord(record: Record<string, unknown>, creator: string, now: Date): Record<string, unknown> {
    const asDate = (v: unknown) => (v instanceof Date ? v : typeof v === 'string' && v ? new Date(v) : null);
    const createdAt = asDate(record.createdAt) ?? now;
    const updatedAt = asDate(record.updatedAt) ?? createdAt;
    const days = (from: Date) => Math.max(0, Math.floor((now.getTime() - from.getTime()) / DAY_MS));
    return {
        ...record,
        createdAt: createdAt.toISOString(),
        updatedAt: updatedAt.toISOString(),
        createdBy: record.createdBy ?? creator,
        ageDays: days(createdAt),
        unmodifiedDays: days(updatedAt),
    };
}

/** A field's value: the record's own, else its custom field. */
export function recordValue(record: unknown, key: string): unknown {
    const r = (record ?? {}) as Record<string, unknown>;
    if (r[key] !== undefined) return r[key];
    const custom = r.customFields as Record<string, unknown> | undefined;
    return custom?.[key];
}

const lower = (u: string) => u.trim().toLowerCase();

/** Usernames of the members of `groupIds` and their active sub-groups (inactive groups count for nothing). */
async function groupMembers(db: Db, groupIds: number[]): Promise<string[]> {
    if (groupIds.length === 0) return [];
    const groups = await db.securityGroup.findMany({ select: { id: true, parentId: true, isActive: true } });
    const active = new Set(groups.filter((g) => g.isActive).map((g) => g.id));
    const ids = new Set<number>();
    for (const id of groupIds) {
        if (!active.has(id)) continue;
        ids.add(id);
        for (const d of descendantIds(groups, id, { activeOnly: true })) ids.add(d);
    }
    if (ids.size === 0) return [];
    const members = await db.securityGroupMember.findMany({ where: { groupId: { in: [...ids] } }, select: { user: { select: { username: true } } } });
    return members.map((m) => m.user.username);
}

/** The people named, with their state today (business day) and, for `leastOpen`, their open records. */
async function candidatesOf(db: Db, module: AutoAssignModule, usernames: string[], today: string, withOpenCounts: boolean): Promise<Candidate[]> {
    const unique = [...new Map(usernames.filter(Boolean).map((u) => [lower(u), u.trim()])).values()];
    if (unique.length === 0) return [];
    const rows = await db.user.findMany({
        where: { username: { in: unique } },
        select: { username: true, isActive: true, preference: { select: { outOfOfficeFrom: true, outOfOfficeTo: true } } },
    });
    const byKey = new Map(rows.map((r) => [lower(r.username), r]));
    const day = (d: Date | null | undefined) => (d ? d.toISOString().slice(0, 10) : null);
    let open = new Map<string, number>();
    if (withOpenCounts && module === 'leads') {
        const { closingStatuses } = await loadRatingConfig(db);
        const counts = await db.lead.groupBy({
            by: ['assignedTo'],
            where: { isDeleted: false, assignedTo: { in: rows.map((r) => r.username) }, status: { notIn: [...closingStatuses] } },
            _count: { _all: true },
        });
        open = new Map(counts.map((c) => [lower(c.assignedTo ?? ''), c._count._all]));
    }
    return unique.map((u) => {
        const row = byKey.get(lower(u));
        if (!row) return { username: u, exists: false, active: false, outOfOffice: false };
        const from = day(row.preference?.outOfOfficeFrom);
        const to = day(row.preference?.outOfOfficeTo);
        return {
            username: row.username,
            active: row.isActive,
            outOfOffice: Boolean(from && to && from <= today && today <= to),
            ...(withOpenCounts ? { openCount: open.get(lower(row.username)) ?? 0 } : {}),
        };
    });
}

export interface AutoAssignInput {
    module: AutoAssignModule;
    /** The new record's values (create input), or a saved record (test mode). */
    record: Record<string, unknown>;
    actor: AuthUser;
    now?: Date;
    /** Test mode: nothing is locked, written or turned. */
    dryRun?: boolean;
    /** Rules to try instead of the saved ones (test mode with a rule being edited). */
    rules?: AssignmentRuleDef[];
    /** Test mode of one rule: no fallback owner. */
    noFallback?: boolean;
    /** Gets the record when neither a rule nor the fallback owner does; default the actor (a channel names its owner). */
    creator?: string;
}

/** Runs the module's rules for a record. With `dryRun` false the round-robin turn is taken (locked, then stored). */
export async function runAutoAssignment(db: Db, input: AutoAssignInput): Promise<AssignmentDecision> {
    const now = input.now ?? new Date();
    const today = businessNow().slice(0, 10);
    const [settings, fields, rules] = await Promise.all([loadAutoAssignment(), conditionFieldsFor(input.module), input.rules ? Promise.resolve(input.rules) : loadRules(db, input.module)]);
    // Only a module with auto-assignment on hands a blank Assigned To to the rules (a test runs either way).
    if (!input.dryRun && !settings[input.module].enabled) {
        throw HttpError.badRequest('Assigned Representative is required.', [{ message: 'Assigned Representative is required.', path: ['assignedTo'] }]);
    }
    const fallbackName = input.noFallback ? null : settings[input.module].fallbackOwner;
    const fallback = fallbackName ? ((await candidatesOf(db, input.module, [fallbackName], today, false))[0] ?? null) : null;
    const decision = await decideAssignment(rules, conditionRecord(input.record, input.actor.username, now), {
        fields,
        context: businessConditionContext(recordValue),
        isOpen: async () => isOpenAt(await businessCalendar(now), now),
        candidates: async (rule) => {
            const names = rule.method === 'user' ? [rule.assignee ?? ''] : [...rule.pool.users, ...(await groupMembers(db, rule.pool.groupIds))];
            return candidatesOf(db, input.module, names, today, rule.method === 'leastOpen');
        },
        lastPicked: async (rule) => {
            if (!input.dryRun) await acquireLocks(db as TransactionClient, [`assignment-rule:${rule.id}`]);
            return (await db.assignmentCursor.findUnique({ where: { ruleId: rule.id }, select: { lastUsername: true } }))?.lastUsername ?? null;
        },
        fallback,
        creator: input.creator ?? input.actor.username,
    });
    if (!input.dryRun && decision.cursor) {
        const { ruleId, username } = decision.cursor;
        await db.assignmentCursor.upsert({ where: { ruleId }, create: { ruleId, lastUsername: username }, update: { lastUsername: username, updatedAt: new Date() } });
    }
    return decision;
}

/** The run log row (F-05) of an assignment, written once the record has its id. */
export async function writeAssignmentRun(tx: TransactionClient, module: AutoAssignModule, entityId: string, decision: AssignmentDecision, actor: AuthUser): Promise<void> {
    await tx.ruleRun.create({
        data: {
            engine: 'assignment',
            module,
            entityType: ENTITY_TYPES[module],
            entityId,
            ruleId: decision.rule?.id ?? null,
            ruleName: decision.rule?.name.slice(0, 120) ?? null,
            outcome: decision.outcome,
            result: decision.username.slice(0, 200),
            detailJson: JSON.stringify({ trials: decision.trials, businessOpen: decision.businessOpen, fallback: decision.fallback ?? null }),
            trigger: currentAuditOrigin()?.source ?? null,
            actor: actor.username.slice(0, 50),
        },
    });
}
