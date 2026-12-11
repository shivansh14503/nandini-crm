import { z } from 'zod';
import { prisma } from '../../config/prisma.js';
import type { RuleTrial } from './autoAssign.core.js';
import { autoAssignModuleSchema } from './autoAssign.rules.js';

/**
 * Rule run log (admin plan F-05): reading the rows the engines write (`RuleRun`). The assignment engine is the first;
 * workflows, SLAs and approvals add theirs. A run row holds what each rule tested and what came of it, so "Why was
 * this assigned?" reads it as it was, even after the rule changed or was deleted.
 */

export const RUN_RETENTION_DAYS = 180;

export const runListQuerySchema = z.object({
    module: autoAssignModuleSchema,
    ruleId: z.string().trim().min(1).max(50).optional(),
    outcome: z.enum(['rule', 'fallback', 'creator']).optional(),
    /** Keyset: the last id of the previous page. */
    cursor: z.coerce.number().int().positive().optional(),
    limit: z.coerce.number().int().min(1).max(100).default(25),
});

export interface RunDetail {
    trials: RuleTrial[];
    businessOpen: boolean | null;
    fallback: { username: string; used: boolean; reason?: string } | null;
    /** The helpdesk team a ticket rule sent the ticket to. */
    team: string | null;
}

export interface RuleRunDto {
    id: string;
    at: string;
    engine: string;
    module: string;
    entityType: string;
    entityId: string;
    /** The record's number and name (null when it's gone). */
    entityCode: string | null;
    entityName: string | null;
    ruleId: string | null;
    ruleName: string | null;
    outcome: string;
    result: string | null;
    trigger: string | null;
    actor: string;
    detail: RunDetail;
}

interface RuleRunRow {
    id: bigint;
    engine: string;
    module: string;
    entityType: string;
    entityId: string;
    ruleId: string | null;
    ruleName: string | null;
    outcome: string;
    result: string | null;
    detailJson: string;
    trigger: string | null;
    actor: string;
    createdAt: Date;
}

function parseDetail(json: string): RunDetail {
    try {
        const raw = JSON.parse(json) as Partial<RunDetail>;
        return { trials: Array.isArray(raw.trials) ? raw.trials : [], businessOpen: raw.businessOpen ?? null, fallback: raw.fallback ?? null, team: typeof raw.team === 'string' ? raw.team : null };
    } catch {
        return { trials: [], businessOpen: null, fallback: null, team: null };
    }
}

/** Numbers and names of the records the runs are about (leads and tickets). */
async function labelsOf(rows: RuleRunRow[]): Promise<Map<string, { code: string | null; name: string | null }>> {
    const idsOf = (entityType: string) => [...new Set(rows.filter((r) => r.entityType === entityType).map((r) => r.entityId))];
    const leadIds = idsOf('Lead');
    const ticketIds = idsOf('Ticket');
    const [leads, tickets] = await Promise.all([
        leadIds.length ? prisma.lead.findMany({ where: { id: { in: leadIds } }, select: { id: true, leadCode: true, name: true } }) : [],
        ticketIds.length ? prisma.ticket.findMany({ where: { id: { in: ticketIds } }, select: { id: true, ticketNumber: true, ticketSubject: true } }) : [],
    ]);
    return new Map<string, { code: string | null; name: string | null }>([
        ...leads.map((l) => [l.id, { code: l.leadCode, name: l.name }] as const),
        ...tickets.map((t) => [t.id, { code: t.ticketNumber, name: t.ticketSubject }] as const),
    ]);
}

const toDto = (row: RuleRunRow, label?: { code: string | null; name: string | null }): RuleRunDto => ({
    id: row.id.toString(),
    at: row.createdAt.toISOString(),
    engine: row.engine,
    module: row.module,
    entityType: row.entityType,
    entityId: row.entityId,
    entityCode: label?.code ?? null,
    entityName: label?.name ?? null,
    ruleId: row.ruleId,
    ruleName: row.ruleName,
    outcome: row.outcome,
    result: row.result,
    trigger: row.trigger,
    actor: row.actor,
    detail: parseDetail(row.detailJson),
});

export const ruleRunsService = {
    /** The assignment runs of a module, newest first; one rule's with `ruleId`. */
    async list(query: z.infer<typeof runListQuerySchema>): Promise<{ items: RuleRunDto[]; nextCursor: string | null }> {
        const rows = (await prisma.ruleRun.findMany({
            where: {
                engine: 'assignment',
                module: query.module,
                ...(query.ruleId ? { ruleId: query.ruleId } : {}),
                ...(query.outcome ? { outcome: query.outcome } : {}),
                ...(query.cursor ? { id: { lt: BigInt(query.cursor) } } : {}),
            },
            orderBy: { id: 'desc' },
            take: query.limit + 1,
        })) as RuleRunRow[];
        const page = rows.slice(0, query.limit);
        const labels = await labelsOf(page);
        return { items: page.map((r) => toDto(r, labels.get(r.entityId))), nextCursor: rows.length > query.limit ? page[page.length - 1].id.toString() : null };
    },

    /** The latest assignment run of a record (null: it wasn't auto-assigned). */
    async latestFor(entityType: string, entityId: string): Promise<RuleRunDto | null> {
        const row = (await prisma.ruleRun.findFirst({ where: { engine: 'assignment', entityType, entityId }, orderBy: { id: 'desc' } })) as RuleRunRow | null;
        if (!row) return null;
        const labels = await labelsOf([row]);
        return toDto(row, labels.get(row.entityId));
    },

    /** Deletes runs older than RUN_RETENTION_DAYS (in batches). Returns how many went. */
    async purgeOld(now = new Date()): Promise<number> {
        const before = new Date(now.getTime() - RUN_RETENTION_DAYS * 86_400_000);
        let total = 0;
        for (let i = 0; i < 20; i += 1) {
            const ids = await prisma.ruleRun.findMany({ where: { createdAt: { lt: before } }, select: { id: true }, take: 1000, orderBy: { id: 'asc' } });
            if (ids.length === 0) break;
            const { count } = await prisma.ruleRun.deleteMany({ where: { id: { in: ids.map((r) => r.id) } } });
            total += count;
            if (ids.length < 1000) break;
        }
        return total;
    },
};
