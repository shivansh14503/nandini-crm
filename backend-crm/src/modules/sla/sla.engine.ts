import { logger } from '../../config/logger.js';
import { prisma, type TransactionClient } from '../../config/prisma.js';
import { auditService } from '../../services/audit.service.js';
import { cacheService } from '../../services/cache.service.js';
import { importMemo } from '../../services/importScope.js';
import { SLA_USER } from '../audit/auditUsers.js';
import { businessCalendar } from '../business-hours/businessHours.service.js';
import type { BusinessCalendar } from '../business-hours/businessTime.js';
import { conditionRecord, recordValue } from '../conditions/conditionFields.js';
import { businessConditionContext } from '../conditions/conditions.validator.js';
import { evaluateConditions, isConditionGroup, type ConditionField, type ConditionGroup } from '../conditions/core/conditions.js';
import type { NotificationInput } from '../notifications/notification.producer.js';
import { notify } from '../notifications/notification.producer.js';
import { acquireLocks, runInTransaction } from '../shared/transactions.js';
import { TICKET_INCLUDE, toTicketDto, type TicketDto } from '../tickets/ticket.mapper.js';
import { TICKET_CLOSED_STATUSES } from '../tickets/ticket.validator.js';
import { SLA_CLOCK_LABELS, SLA_CONTRACT_TYPE_FIELD, SLA_REAPPLY_BATCH, SLA_SWEEP_BATCH, type SlaClockKey } from './sla.constants.js';
import { advanceTimer, dueEvents, nextCheckAt, NO_STAMPS, stampsAfterSave, type SlaEvent, type SlaStamps, type SlaTimer } from './sla.core.js';
import { activeSlaPolicies, slaConditionFields, type SlaPolicyDef } from './sla.policies.js';

/**
 * The SLA engine (AUT-04): gives a saved ticket its timer, re-matches open tickets after the policies change, and the
 * 15-minute `sla` sweep that sends the 75% warnings and breach notices and runs a policy's breach actions.
 */

type Db = TransactionClient;

export type TicketSlaRow = SlaTimer &
    SlaStamps & {
        ticketId: string;
        policyId: string;
        policyName: string;
        firstResponseMinutes: number | null;
        resolutionMinutes: number | null;
        escalatedAt: Date | null;
        nextCheckAt: Date | null;
        updatedAt: Date;
    };

const isClosed = (status: string) => TICKET_CLOSED_STATUSES.some((s) => s.toLowerCase() === status.trim().toLowerCase());

function usesField(group: ConditionGroup, key: string): boolean {
    return group.conditions.some((node) => (isConditionGroup(node) ? usesField(node, key) : node.field === key));
}

/** The Contract Type values of the organization's running contracts (started, not ended, not deleted). */
async function runningContractTypes(db: Db, organizationId: string | undefined, now: Date): Promise<string[]> {
    if (!organizationId) return [];
    const rows = await db.contract.findMany({
        where: { organizationId, isDeleted: false, AND: [{ OR: [{ startDate: null }, { startDate: { lte: now } }] }, { OR: [{ endDate: null }, { endDate: { gte: new Date(now.getTime() - 86_400_000) } }] }] },
        select: { contractTypeJson: true },
    });
    const types = new Set<string>();
    for (const row of rows) {
        try {
            const list = JSON.parse(row.contractTypeJson ?? '[]') as unknown;
            if (Array.isArray(list)) list.forEach((t) => types.add(String(t)));
        } catch {
            // A malformed list counts as none.
        }
    }
    return [...types];
}

/** The first active policy whose conditions the ticket meets, or null. */
export async function matchPolicy(db: Db, ticket: TicketDto, policies: readonly SlaPolicyDef[], fields: readonly ConditionField[], now: Date): Promise<SlaPolicyDef | null> {
    if (policies.length === 0) return null;
    const needsContracts = policies.some((p) => usesField(p.conditions, SLA_CONTRACT_TYPE_FIELD));
    const record = conditionRecord(
        { ...ticket, ...(needsContracts ? { [SLA_CONTRACT_TYPE_FIELD]: await runningContractTypes(db, ticket.organizationId, now) } : {}) } as unknown as Record<string, unknown>,
        ticket.createdBy,
        now,
    );
    const context = businessConditionContext(recordValue);
    return policies.find((p) => evaluateConditions(p.conditions, record, fields, context).matched) ?? null;
}

const timerOf = (row: TicketSlaRow): SlaTimer => ({
    startedAt: row.startedAt,
    pausedAt: row.pausedAt,
    pausedMinutes: row.pausedMinutes,
    responseDueAt: row.responseDueAt,
    responseWarnAt: row.responseWarnAt,
    respondedAt: row.respondedAt,
    resolveDueAt: row.resolveDueAt,
    resolveWarnAt: row.resolveWarnAt,
    resolvedAt: row.resolvedAt,
});

const stampsOf = (row: TicketSlaRow): SlaStamps => ({
    responseWarnedAt: row.responseWarnedAt,
    responseBreachedAt: row.responseBreachedAt,
    resolveWarnedAt: row.resolveWarnedAt,
    resolveBreachedAt: row.resolveBreachedAt,
});

interface ApplyDeps {
    policies: readonly SlaPolicyDef[];
    fields: readonly ConditionField[];
    calendar: (from: Date) => Promise<BusinessCalendar>;
}

/** The business calendar from a timer's start (an import loads it once per start day). */
const calendarFrom = (from: Date) => importMemo(`sla:calendar:${from.toISOString().slice(0, 10)}`, () => businessCalendar(from));

async function loadDeps(db: Db): Promise<ApplyDeps> {
    const [policies, fields] = await Promise.all([importMemo('sla:policies', () => activeSlaPolicies(db)), importMemo('sla:fields', () => slaConditionFields())]);
    return { policies, fields, calendar: calendarFrom };
}

/**
 * The ticket's timer after a save (inside the save's transaction). An open ticket is matched against the policies
 * again (a new policy keeps the clock's start and paused time); a closed one keeps its policy. No policy: no timer.
 */
export async function applyTicketSla(db: Db, ticket: TicketDto, now = new Date(), deps?: ApplyDeps): Promise<void> {
    const d = deps ?? (await loadDeps(db));
    const existing = (await db.ticketSla.findUnique({ where: { ticketId: ticket.id } })) as TicketSlaRow | null;
    const closed = isClosed(ticket.ticketStatus);
    let policy: SlaPolicyDef | null = null;
    if (closed && existing) {
        policy = d.policies.find((p) => p.id === existing.policyId) ?? null;
    } else {
        policy = await matchPolicy(db, ticket, d.policies, d.fields, now);
    }
    if (!policy) {
        // A closed ticket whose policy was turned off keeps the timer it ended with.
        if (existing && !closed) await db.ticketSla.delete({ where: { ticketId: ticket.id } });
        if (!existing || !closed) return;
        const stamps = stampsAfterSave(timerOf(existing), stampsOf(existing), now);
        const timer = advanceTimer(await d.calendar(existing.startedAt), timerOf(existing), targetsOfRow(existing), ticket.ticketStatus, closed, now);
        await db.ticketSla.update({ where: { ticketId: ticket.id }, data: { ...timer, ...stamps, nextCheckAt: nextCheckAt(timer, stamps) } });
        return;
    }
    const targets = { firstResponseMinutes: policy.firstResponseMinutes, resolutionMinutes: policy.resolutionMinutes, pauseStatuses: policy.pauseStatuses };
    const previous = existing ? timerOf(existing) : null;
    const timer = advanceTimer(await d.calendar(previous?.startedAt ?? now), previous, targets, ticket.ticketStatus, closed, now);
    const stamps = stampsAfterSave(timer, existing ? stampsOf(existing) : NO_STAMPS, now);
    const data = {
        policyId: policy.id,
        policyName: policy.name,
        firstResponseMinutes: policy.firstResponseMinutes,
        resolutionMinutes: policy.resolutionMinutes,
        ...timer,
        ...stamps,
        nextCheckAt: nextCheckAt(timer, stamps),
    };
    if (existing) await db.ticketSla.update({ where: { ticketId: ticket.id }, data });
    else await db.ticketSla.create({ data: { ticketId: ticket.id, ...data } });
}

/** A stored timer's targets (its policy's pause statuses are gone with the policy: nothing pauses). */
const targetsOfRow = (row: TicketSlaRow) => ({ firstResponseMinutes: row.firstResponseMinutes, resolutionMinutes: row.resolutionMinutes, pauseStatuses: [] as string[] });

// ── After the policies change ────────────────────────────────────────────────

let reapplying: Promise<number> | null = null;
let reapplyAgain = false;

/**
 * Matches every open ticket against the policies again (after a policy is added, changed, turned on or off, deleted
 * or moved). Runs in the background, in batches; a change during a run starts one more run after it.
 */
export function reapplySlaPolicies(): Promise<number> {
    if (reapplying) {
        reapplyAgain = true;
        return reapplying;
    }
    reapplying = (async () => {
        let total = 0;
        do {
            reapplyAgain = false;
            total += await reapplyOnce();
        } while (reapplyAgain);
        return total;
    })()
        .catch((err: unknown) => {
            logger.error({ err: (err as Error).message }, 'SLA policies could not be applied to the open tickets');
            return 0;
        })
        .finally(() => {
            reapplying = null;
        });
    return reapplying;
}

async function reapplyOnce(): Promise<number> {
    let cursor: string | undefined;
    let total = 0;
    for (;;) {
        const rows = await prisma.ticket.findMany({
            where: { isDeleted: false, ticketStatus: { notIn: [...TICKET_CLOSED_STATUSES] }, ...(cursor ? { id: { gt: cursor } } : {}) },
            orderBy: { id: 'asc' },
            take: SLA_REAPPLY_BATCH,
            include: TICKET_INCLUDE,
        });
        if (rows.length === 0) break;
        await runInTransaction(async (tx) => {
            const deps = { policies: await activeSlaPolicies(tx), fields: await slaConditionFields(), calendar: calendarFrom };
            const now = new Date();
            for (const row of rows) await applyTicketSla(tx, toTicketDto(row), now, deps);
        });
        total += rows.length;
        cursor = rows[rows.length - 1].id;
    }
    if (total > 0) await cacheService.invalidateEntityCaches('tickets');
    return total;
}

// ── The sweep ────────────────────────────────────────────────────────────────

export interface SlaSweepResult {
    looked: number;
    warned: number;
    breached: number;
    escalated: number;
}

interface TicketFacts {
    id: string;
    ticketNumber: string;
    ticketSubject: string | null;
    organizationName: string;
    assignedTo: string;
    ticketPriority: string | null;
    teamId: number | null;
    isDeleted: boolean;
}

const STAMP: Record<SlaClockKey, Record<SlaEvent['kind'], keyof SlaStamps>> = {
    response: { warning: 'responseWarnedAt', breach: 'responseBreachedAt' },
    resolve: { warning: 'resolveWarnedAt', breach: 'resolveBreachedAt' },
};

/**
 * Every 15 minutes on the `crm-events` queue: timers whose next moment has come send the 75% warning or the breach
 * notice (each once per clock) to the assignee, the team lead and the assignee's manager; the first breach of a
 * ticket runs its policy's breach actions (reassign, raise priority).
 */
export async function sweepSla(now = new Date()): Promise<SlaSweepResult> {
    const result: SlaSweepResult = { looked: 0, warned: 0, breached: 0, escalated: 0 };
    const rows = (await prisma.ticketSla.findMany({ where: { nextCheckAt: { lte: now } }, orderBy: { nextCheckAt: 'asc' }, take: SLA_SWEEP_BATCH })) as TicketSlaRow[];
    if (rows.length === 0) return result;
    const policies = new Map((await prisma.slaPolicy.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.policyId))] } } })).map((p) => [p.id, p]));
    let changed = false;
    for (const row of rows) {
        result.looked++;
        try {
            const outcome = await sweepOne(row, policies.get(row.policyId) ?? null, now);
            result.warned += outcome.warned;
            result.breached += outcome.breached;
            if (outcome.escalated) {
                result.escalated++;
                changed = true;
            }
        } catch (err) {
            logger.error({ ticketId: row.ticketId, err: (err as Error).message }, 'SLA check failed on a ticket');
        }
    }
    if (changed) await cacheService.invalidateEntityCaches('tickets');
    return result;
}

async function sweepOne(
    row: TicketSlaRow,
    policy: { escalateTo: string | null; escalatePriority: string | null } | null,
    now: Date,
): Promise<{ warned: number; breached: number; escalated: boolean }> {
    const outcome = { warned: 0, breached: 0, escalated: false };
    const notices: NotificationInput[] = [];
    await runInTransaction(async (tx) => {
        await acquireLocks(tx, [`ticket-sla:${row.ticketId}`]);
        const fresh = (await tx.ticketSla.findUnique({ where: { ticketId: row.ticketId } })) as TicketSlaRow | null;
        if (!fresh || fresh.updatedAt.getTime() !== row.updatedAt.getTime()) return;
        const ticket = (await tx.ticket.findUnique({
            where: { id: row.ticketId },
            select: { id: true, ticketNumber: true, ticketSubject: true, organizationName: true, assignedTo: true, ticketPriority: true, teamId: true, isDeleted: true },
        })) as TicketFacts | null;
        const timer = timerOf(fresh);
        const stamps = stampsOf(fresh);
        const events = ticket && !ticket.isDeleted ? dueEvents(timer, stamps, now) : [];
        for (const event of events) stamps[STAMP[event.clock][event.kind]] = now;
        let escalatedAt = fresh.escalatedAt;
        let newAssignee: string | null = null;
        if (ticket && events.some((e) => e.kind === 'breach') && !escalatedAt) {
            escalatedAt = now;
            newAssignee = await escalate(tx, ticket, policy, now);
            outcome.escalated = newAssignee !== null;
        }
        await tx.ticketSla.update({ where: { ticketId: row.ticketId }, data: { ...stamps, escalatedAt, nextCheckAt: ticket && !ticket.isDeleted ? nextCheckAt(timer, stamps) : null } });
        if (!ticket || events.length === 0) return;
        // The person a breach handed the ticket to hears about it too.
        const recipients = await recipientsOf(tx, ticket);
        if (newAssignee && newAssignee !== ticket.assignedTo) {
            for (const name of await recipientsOf(tx, { ...ticket, assignedTo: newAssignee })) if (!recipients.some((r) => r.toLowerCase() === name.toLowerCase())) recipients.push(name);
        }
        for (const event of events) {
            if (event.kind === 'warning') outcome.warned++;
            else outcome.breached++;
            notices.push(...recipients.map((username) => slaNotice(ticket, fresh, event, username, now)));
        }
    });
    if (notices.length) {
        try {
            await notify(notices);
        } catch (err) {
            logger.error({ err: (err as Error).message }, 'SLA notifications could not be written');
        }
    }
    return outcome;
}

/** The assignee, the team's lead and the assignee's manager (active people, once each). */
async function recipientsOf(tx: Db, ticket: TicketFacts): Promise<string[]> {
    const names = new Set<string>();
    const person = { isActive: true, isGroupUser: false };
    if (ticket.assignedTo) {
        const assignee = await tx.user.findFirst({ where: { username: ticket.assignedTo }, select: { username: true, isActive: true, isGroupUser: true, reportsTo: { select: { username: true, isActive: true, isGroupUser: true } } } });
        if (assignee?.isActive && !assignee.isGroupUser) names.add(assignee.username);
        if (assignee?.reportsTo?.isActive && !assignee.reportsTo.isGroupUser) names.add(assignee.reportsTo.username);
    }
    if (ticket.teamId) {
        const team = await tx.securityGroup.findUnique({ where: { id: ticket.teamId }, select: { teamLeadId: true } });
        if (team?.teamLeadId) {
            const lead = await tx.user.findFirst({ where: { id: team.teamLeadId, ...person }, select: { username: true } });
            if (lead) names.add(lead.username);
        }
    }
    return [...new Map([...names].map((n) => [n.toLowerCase(), n])).values()];
}

function slaNotice(ticket: TicketFacts, row: TicketSlaRow, event: SlaEvent, username: string, now: Date): NotificationInput {
    const what = `${ticket.ticketNumber}${ticket.ticketSubject ? ` ${ticket.ticketSubject}` : ''}`;
    const clock = SLA_CLOCK_LABELS[event.clock].toLowerCase();
    const dueAt = event.clock === 'response' ? row.responseDueAt : row.resolveDueAt;
    return {
        username,
        kind: 'sla_alert',
        title: event.kind === 'breach' ? `SLA breached: ${clock} of ${what}` : `SLA at 75%: ${clock} of ${what}`,
        body: [ticket.organizationName, row.policyName].filter(Boolean).join(' · '),
        entityModule: 'tickets',
        entityId: ticket.id,
        dueAt,
        actor: SLA_USER,
        dedupeKey: `sla:${ticket.id}:${event.clock}:${event.kind}:${(dueAt ?? now).getTime()}:${username.toLowerCase()}`,
    };
}

/**
 * A breach's actions: the ticket goes to the policy's person and gets its priority. Returns the assignee afterwards,
 * or null when nothing changed.
 */
async function escalate(tx: Db, ticket: TicketFacts, policy: { escalateTo: string | null; escalatePriority: string | null } | null, now: Date): Promise<string | null> {
    if (!policy) return null;
    const data: { assignedTo?: string; ticketPriority?: string } = {};
    if (policy.escalateTo && policy.escalateTo.toLowerCase() !== ticket.assignedTo.toLowerCase()) {
        const user = await tx.user.findFirst({ where: { username: policy.escalateTo, isActive: true, isGroupUser: false }, select: { username: true } });
        if (user) data.assignedTo = user.username;
    }
    if (policy.escalatePriority && policy.escalatePriority !== ticket.ticketPriority) data.ticketPriority = policy.escalatePriority;
    if (Object.keys(data).length === 0) return null;
    await tx.ticket.update({ where: { id: ticket.id }, data: { ...data, updatedBy: SLA_USER, updatedAt: now } });
    const changes: Record<string, { from: unknown; to: unknown }> = {};
    if (data.assignedTo) changes.assignedTo = { from: ticket.assignedTo, to: data.assignedTo };
    if (data.ticketPriority) changes.ticketPriority = { from: ticket.ticketPriority ?? '', to: data.ticketPriority };
    await auditService.record(tx, { entityType: 'Ticket', entityId: ticket.id, action: 'UPDATE', changedBy: SLA_USER, changes });
    return data.assignedTo ?? ticket.assignedTo;
}
