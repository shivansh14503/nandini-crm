import { z } from 'zod';
import { ENV } from '../../config/env.js';
import { prisma } from '../../config/prisma.js';
import { addDays, zonedDayOf, zonedWallClockToInstant } from '../../utils/zonedTime.js';
import type { SlaClockKey } from './sla.constants.js';
import { clockState, type SlaStamps, type SlaTimer } from './sla.core.js';

/**
 * The SLA report (AUT-04): how the tickets whose clock started in the last N days did, per policy and per helpdesk
 * team. A clock counts as met, breached, or still open (running, due soon or paused).
 */

export const SLA_REPORT_DAYS = [7, 30, 90, 365] as const;
export const slaReportQuerySchema = z.object({ days: z.coerce.number().int().refine((d) => (SLA_REPORT_DAYS as readonly number[]).includes(d), { message: 'Pick 7, 30, 90 or 365 days.' }).default(30) });

export interface SlaTally {
    met: number;
    breached: number;
    open: number;
}

export interface SlaReportRow {
    key: string;
    label: string;
    tickets: number;
    response: SlaTally;
    resolve: SlaTally;
    /** Share of decided clocks (met or breached, both kinds) that were met, 0–100; null when none is decided yet. */
    metPercent: number | null;
}

export interface SlaReport {
    days: number;
    /** `YYYY-MM-DD` (business time zone): the first day counted. */
    from: string;
    total: SlaReportRow;
    byPolicy: SlaReportRow[];
    byTeam: SlaReportRow[];
}

export type SlaReportInput = SlaTimer & SlaStamps & { policyId: string; policyName: string; teamKey: string; teamName: string };

const emptyRow = (key: string, label: string): SlaReportRow => ({ key, label, tickets: 0, response: { met: 0, breached: 0, open: 0 }, resolve: { met: 0, breached: 0, open: 0 }, metPercent: null });

function count(row: SlaReportRow, timer: SlaReportInput, now: Date): void {
    row.tickets++;
    for (const clock of ['response', 'resolve'] as SlaClockKey[]) {
        const state = clockState(timer, timer, clock, now);
        if (state === 'none') continue;
        const tally = row[clock];
        if (state === 'met') tally.met++;
        else if (state === 'breached') tally.breached++;
        else tally.open++;
    }
}

function finish(row: SlaReportRow): SlaReportRow {
    const met = row.response.met + row.resolve.met;
    const decided = met + row.response.breached + row.resolve.breached;
    return { ...row, metPercent: decided ? Math.round((met / decided) * 1000) / 10 : null };
}

/** The report's rows from the timers. Pure. */
export function summarizeSla(timers: readonly SlaReportInput[], now: Date): Pick<SlaReport, 'total' | 'byPolicy' | 'byTeam'> {
    const total = emptyRow('all', 'All tickets');
    const policies = new Map<string, SlaReportRow>();
    const teams = new Map<string, SlaReportRow>();
    for (const timer of timers) {
        count(total, timer, now);
        if (!policies.has(timer.policyId)) policies.set(timer.policyId, emptyRow(timer.policyId, timer.policyName));
        count(policies.get(timer.policyId) as SlaReportRow, timer, now);
        if (!teams.has(timer.teamKey)) teams.set(timer.teamKey, emptyRow(timer.teamKey, timer.teamName));
        count(teams.get(timer.teamKey) as SlaReportRow, timer, now);
    }
    const sorted = (map: Map<string, SlaReportRow>) => [...map.values()].map(finish).sort((a, b) => b.tickets - a.tickets || a.label.localeCompare(b.label));
    return { total: finish(total), byPolicy: sorted(policies), byTeam: sorted(teams) };
}

export async function slaReport(query: unknown, now = new Date()): Promise<SlaReport> {
    const { days } = slaReportQuerySchema.parse(query ?? {});
    const from = addDays(zonedDayOf(now, ENV.BUSINESS_TIMEZONE), 1 - days);
    const rows = await prisma.ticketSla.findMany({
        where: { startedAt: { gte: zonedWallClockToInstant(`${from}T00:00`, ENV.BUSINESS_TIMEZONE) }, ticket: { isDeleted: false } },
        include: { ticket: { select: { teamId: true, team: { select: { name: true } } } } },
    });
    const timers: SlaReportInput[] = rows.map((row) => ({
        ...row,
        teamKey: row.ticket.teamId === null ? 'none' : String(row.ticket.teamId),
        teamName: row.ticket.team?.name ?? 'No helpdesk team',
    }));
    return { days, from, ...summarizeSla(timers, now) };
}
