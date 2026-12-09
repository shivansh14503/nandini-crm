import type { RecipientStatus, ReportSource, ScheduleFrequency, ScheduleRunOutcome, ScheduleTarget } from '@/types/reportSchedule.types';

/** Shared bits of Reports › Scheduled (RPT-04). */

export { hourLabel } from '@/components/settings/workflows/workflowUi';

/** One key per report or dashboard a schedule can send. */
export const targetKeyOf = (kind: ScheduleTarget, source: ReportSource | null, id: string) => `${kind}:${source ?? ''}:${id}`;

export function scheduleHint(frequency: ScheduleFrequency): string {
    const base = 'Sent within 15 minutes of the hour, in the company time zone.';
    if (frequency === 'workdays') return `${base} Working days follow Admin › Business Hours and the holidays.`;
    if (frequency === 'monthly') return `${base} Days 29 to 31 aren't offered (not every month has them): pick the last day instead.`;
    return base;
}

export const OUTCOME_LABELS: Record<ScheduleRunOutcome, string> = {
    done: 'Sent',
    partial: 'Partly sent',
    failed: 'Failed',
    skipped: 'Nothing sent',
};

export const OUTCOME_SX: Record<ScheduleRunOutcome, object> = {
    done: {
        backgroundColor: 'var(--mui-palette-success-soft)',
        color: 'var(--mui-palette-success-main)',
        borderColor: 'var(--mui-palette-success-softBorder)',
    },
    partial: {
        backgroundColor: 'var(--mui-palette-warning-soft)',
        color: 'var(--crm-amber-700)',
        borderColor: 'var(--mui-palette-warning-softBorder)',
    },
    failed: {
        backgroundColor: 'var(--mui-palette-error-soft)',
        color: 'var(--mui-palette-error-main)',
        borderColor: 'var(--mui-palette-error-softBorder)',
    },
    skipped: {
        backgroundColor: 'var(--mui-palette-background-subtle)',
        color: 'var(--mui-palette-text-secondary)',
        borderColor: 'var(--mui-palette-border-main)',
    },
};

export const STATUS_LABELS: Record<RecipientStatus, string> = {
    sent: 'Sent',
    skipped: 'Skipped',
    failed: 'Failed',
};

export const STATUS_COLOR: Record<RecipientStatus, string> = {
    sent: 'var(--mui-palette-success-main)',
    skipped: 'var(--mui-palette-text-secondary)',
    failed: 'var(--mui-palette-error-main)',
};

export const smallText = {
    fontSize: '0.78rem',
    color: 'var(--mui-palette-text-secondary)',
    overflowWrap: 'anywhere',
} as const;

/** "3 people and 1 role". */
export function recipientsText(users: number, roles: number): string {
    const parts = [users ? `${users} ${users === 1 ? 'person' : 'people'}` : '', roles ? `${roles} ${roles === 1 ? 'role' : 'roles'}` : ''].filter(Boolean);
    return parts.join(' and ') || 'nobody';
}
