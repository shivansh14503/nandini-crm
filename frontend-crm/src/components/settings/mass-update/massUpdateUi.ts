import { CRM_MODULE_KEYS, CRM_MODULE_LABELS, moduleNavLabel } from '@/types/formConfig.types';
import type { MassActionKind, MassActionModule, MassActionStatus } from '@/types/massActions.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

/** Modules a mass run can change, in navbar order (documents are read-only and not offered). */
export const MASS_MODULES: readonly MassActionModule[] = CRM_MODULE_KEYS;

export const moduleLabel = (module: MassActionModule): string => moduleNavLabel(module);

/** "lead" / "leads", "activity" / "activities", "partner company" / "partner companies". */
export function recordNoun(module: MassActionModule, count: number): string {
    const plural = (CRM_MODULE_LABELS[module] ?? module).toLowerCase();
    if (count === 1) return plural.endsWith('ies') ? `${plural.slice(0, -3)}y` : plural.replace(/s$/, '');
    return plural;
}

/** "128 leads". */
export const countOf = (module: MassActionModule, count: number): string => `${fmtCount(count)} ${recordNoun(module, count)}`;

export const ACTION_LABEL: Record<MassActionKind, string> = {
    transfer: 'Change owner',
    update: 'Set a field',
    delete: 'Delete',
};

export const STATUS_STYLE: Record<MassActionStatus, { label: string; color: string; bg: string; border: string }> = {
    queued: { label: 'Waiting to start', color: 'var(--mui-palette-info-main)', bg: 'var(--mui-palette-info-soft)', border: 'var(--mui-palette-info-softBorder)' },
    running: { label: 'Running', color: 'var(--crm-text-blue-700)', bg: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)' },
    completed: { label: 'Completed', color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
    cancelled: { label: 'Cancelled', color: 'var(--crm-amber-700)', bg: 'var(--mui-palette-warning-soft)', border: 'var(--mui-palette-warning-softBorder)' },
    failed: { label: 'Failed', color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
};

export const formatWhen = (iso: string | null): string => (iso ? fmtInstant(iso) || '—' : '—');

export const headCellSx = {
    fontSize: '0.72rem',
    fontWeight: 700,
    color: 'var(--crm-slate-600)',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    whiteSpace: 'nowrap',
    py: 1.1,
} as const;

export const cellSx = { py: 0.9, fontSize: '0.82rem', color: 'var(--crm-slate-700)' } as const;

/** Solid danger button (white text): deep red in both modes. */
export const dangerButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.82rem',
    borderRadius: '8px',
    boxShadow: 'none',
    color: '#ffffff',
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
} as const;

export const sectionTitleSx = { fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)' } as const;
export const hintSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;
