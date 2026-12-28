import type { ApprovalStep, RequestStatus, TaskStatus } from '@/types/approval.types';

export const REQUEST_STATUS_LABELS: Record<RequestStatus, string> = {
    pending: 'Waiting for approval',
    approved: 'Approved',
    rejected: 'Rejected',
    recalled: 'Recalled',
    cancelled: 'Cancelled',
};

const TONES = {
    success: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' },
    warning: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' },
    error: { backgroundColor: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', borderColor: 'var(--mui-palette-error-softBorder)' },
    neutral: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' },
} as const;

export const REQUEST_STATUS_SX: Record<RequestStatus, object> = {
    pending: TONES.warning,
    approved: TONES.success,
    rejected: TONES.error,
    recalled: TONES.neutral,
    cancelled: TONES.neutral,
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = { waiting: 'Waiting', approved: 'Approved', rejected: 'Rejected', closed: 'Not needed' };

export const TASK_STATUS_COLOR: Record<TaskStatus, string> = {
    waiting: 'var(--crm-amber-700)',
    approved: 'var(--mui-palette-success-main)',
    rejected: 'var(--mui-palette-error-main)',
    closed: 'var(--mui-palette-text-secondary)',
};

export const chipSx = { display: 'inline-flex', alignItems: 'center', px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap' } as const;

interface Names {
    users: ReadonlyMap<string, string>;
    roles: ReadonlyMap<number, string>;
    groups: ReadonlyMap<number, string>;
}

/** Who a step names, each in words, as the backend's `stepParts`. */
export function stepParts(step: ApprovalStep, names: Names): string[] {
    const parts: string[] = [];
    if (step.manager) parts.push("the requester's manager");
    parts.push(...step.users.map((u) => names.users.get(u.toLowerCase()) ?? u));
    if (step.roleIds.length) parts.push(`the role${step.roleIds.length > 1 ? 's' : ''} ${step.roleIds.map((id) => names.roles.get(id) ?? `#${id}`).join(', ')}`);
    if (step.groupIds.length) parts.push(`the group${step.groupIds.length > 1 ? 's' : ''} ${step.groupIds.map((id) => names.groups.get(id) ?? `#${id}`).join(', ')}`);
    return parts;
}

/** The step asks one person at most (its manager alone, or one named person): any / all makes no difference. */
export const stepAsksOne = (step: ApprovalStep): boolean => step.roleIds.length === 0 && step.groupIds.length === 0 && Number(step.manager) + step.users.length <= 1;

/** A step in words, as the backend's `describeStep` puts it. */
export function stepSummary(step: ApprovalStep, names: Names): string {
    const parts = stepParts(step, names);
    if (parts.length === 0) return '…';
    if (stepAsksOne(step)) return `${parts[0][0].toUpperCase()}${parts[0].slice(1)}`;
    return `${step.mode === 'all' ? 'All of' : 'Any one of'}: ${parts.join('; ')}`;
}

/** The any / all choice of a step that asks several people, in words. */
export const stepModeNote = (mode: ApprovalStep['mode'], people: number): string => (mode === 'all' ? 'Everyone must approve' : people === 2 ? 'Either one is enough' : 'Any one of them is enough');
