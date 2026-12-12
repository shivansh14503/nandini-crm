import type { SlaClockKey } from './sla.constants.js';
import { clockOf, clockState, type SlaState, type SlaStamps, type SlaTimer } from './sla.core.js';

/** A ticket's SLA timer as the ticket list, drawer and record page show it (AUT-04). Pure. */

export interface SlaClockDto {
    state: SlaState;
    /** ISO instant; for a paused clock, where it stood when the pause began. */
    dueAt: string | null;
    /** When it was met (first response, resolved); null while running. */
    doneAt: string | null;
}

export interface TicketSlaDto {
    policyName: string;
    paused: boolean;
    response: SlaClockDto | null;
    resolve: SlaClockDto | null;
    /** Whichever clock is worst: breached, then warning, running, paused, met. */
    state: SlaState;
}

const iso = (d: Date | null) => (d ? d.toISOString() : null);

const RANK: Record<SlaState, number> = { breached: 5, warning: 4, running: 3, paused: 2, met: 1, none: 0 };

export function toTicketSlaDto(row: SlaTimer & SlaStamps & { policyName: string }, now = new Date()): TicketSlaDto {
    const clock = (key: SlaClockKey): SlaClockDto | null => {
        const view = clockOf(row, row, key);
        if (!view.dueAt) return null;
        return { state: clockState(row, row, key, now), dueAt: iso(view.dueAt), doneAt: iso(view.doneAt) };
    };
    const response = clock('response');
    const resolve = clock('resolve');
    const states = [response?.state ?? 'none', resolve?.state ?? 'none'];
    return {
        policyName: row.policyName,
        paused: Boolean(row.pausedAt),
        response,
        resolve,
        state: states.reduce((worst, s) => (RANK[s] > RANK[worst] ? s : worst), 'none' as SlaState),
    };
}
