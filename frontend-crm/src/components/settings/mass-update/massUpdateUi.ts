import { CRM_MODULE_KEYS, CRM_MODULE_LABELS, moduleNavLabel, type CrmModuleKey } from '@/types/formConfig.types';
import { LEAVER_RUN_MODULE, type MassActionDetail, type MassActionDto, type MassActionModule, type MassActionStatus, type MassRunAction, type MassRunModule } from '@/types/massActions.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

/** Modules a mass run can change, in navbar order (documents are read-only and not offered). */
export const MASS_MODULES: readonly MassActionModule[] = CRM_MODULE_KEYS;

/** A leaver transfer run (Admin › Users) moves records of several modules. */
export const LEAVER_RUN_LABEL = 'Leaver transfer';

export const moduleLabel = (module: MassRunModule): string => (module === LEAVER_RUN_MODULE ? LEAVER_RUN_LABEL : moduleNavLabel(module));

/** "lead" / "leads", "activity" / "activities", "record(s)" for a leaver transfer. */
export function recordNoun(module: MassRunModule, count: number): string {
    if (module === LEAVER_RUN_MODULE) return count === 1 ? 'record' : 'records';
    const plural = (CRM_MODULE_LABELS[module] ?? module).toLowerCase();
    if (count === 1) return plural.endsWith('ies') ? `${plural.slice(0, -3)}y` : plural.replace(/s$/, '');
    return plural;
}

/** "128 leads". */
export const countOf = (module: MassRunModule, count: number): string => `${fmtCount(count)} ${recordNoun(module, count)}`;

/** The modules a finished run changed (a leaver transfer may touch any owner module), for refreshing their lists. */
export const runModules = (module: MassRunModule): readonly CrmModuleKey[] =>
    module === LEAVER_RUN_MODULE ? CRM_MODULE_KEYS.filter((m) => m !== 'products') : [module];

/** A detail's record as listed: "Leads · Acme lead" on a leaver transfer (each record names its module). */
export const detailRecordLabel = (detail: Pick<MassActionDetail, 'id' | 'label' | 'module'>): string =>
    detail.module ? `${moduleNavLabel(detail.module)} · ${detail.label || detail.id}` : detail.label || detail.id;

export const ACTION_LABEL: Record<MassRunAction, string> = {
    transfer: 'Change owner',
    update: 'Set a field',
    delete: 'Delete',
    undo: 'Undo',
};

/** A run's action as listed ("Bulk update" for a list's run, CRM-467). */
export const runActionLabel = (run: Pick<MassActionDto, 'action' | 'source'>): string =>
    run.source === 'list' && run.action === 'update' ? 'Bulk update' : (ACTION_LABEL[run.action] ?? run.action);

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
