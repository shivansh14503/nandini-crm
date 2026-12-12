import type { ConditionField, ConditionGroup, ConditionOption } from '@/lib/conditions/conditions';

/**
 * SLA policies and ticket timers (AUT-04, Jira CRM-437): the contract of `/api/admin/sla-policies` and the `sla` of a
 * ticket read (backend-crm/src/modules/sla, docs/api-plan.md §2.30).
 */

/** The longest target, in business minutes (2,000 hours). */
export const MAX_TARGET_MINUTES = 120_000;
export const MAX_PAUSE_STATUSES = 20;

export interface SlaPolicyInput {
    name: string;
    description: string | null;
    isActive: boolean;
    conditions: ConditionGroup;
    /** Business minutes; null: no target. */
    firstResponseMinutes: number | null;
    resolutionMinutes: number | null;
    /** Ticket Status values that stop the clock. */
    pauseStatuses: string[];
    /** Username the ticket goes to on its first breach; null: it stays. */
    escalateTo: string | null;
    /** Ticket Priority set on its first breach; null: it stays. */
    escalatePriority: string | null;
}

export interface SlaPolicy extends SlaPolicyInput {
    id: string;
    sortOrder: number;
    createdBy: string;
    updatedBy: string | null;
    updatedAt: string;
}

export interface SlaPolicyOptions {
    fields: ConditionField[];
    /** The statuses that may pause the clock (all but New, Resolved, Closed). */
    statuses: ConditionOption[];
    priorities: ConditionOption[];
}

export type SlaState = 'none' | 'running' | 'warning' | 'paused' | 'met' | 'breached';

export interface SlaClock {
    state: SlaState;
    /** ISO instant. */
    dueAt: string | null;
    /** When it was met; null while running. */
    doneAt: string | null;
}

/** A ticket's SLA timer; `state` is the worse of the two clocks. */
export interface TicketSla {
    policyName: string;
    paused: boolean;
    response: SlaClock | null;
    resolve: SlaClock | null;
    state: SlaState;
}

export const SLA_REPORT_DAYS = [7, 30, 90, 365] as const;
export type SlaReportDays = (typeof SLA_REPORT_DAYS)[number];

export interface SlaTally {
    met: number;
    breached: number;
    /** Running, due soon or paused. */
    open: number;
}

export interface SlaReportRow {
    key: string;
    label: string;
    tickets: number;
    response: SlaTally;
    resolve: SlaTally;
    /** Share of decided clocks that were met, 0–100; null when none is decided yet. */
    metPercent: number | null;
}

/** GET /api/admin/sla-policies/report: tickets whose clock started in the last `days` days. */
export interface SlaReport {
    days: number;
    /** `YYYY-MM-DD`: the first day counted. */
    from: string;
    total: SlaReportRow;
    byPolicy: SlaReportRow[];
    byTeam: SlaReportRow[];
}
