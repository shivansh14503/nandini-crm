import { IMPORT_DUPLICATE_MODULE, canUndoImportOf, type ImportEntityType } from '@/components/common/import/types';
import { CRM_MODULE_KEYS, CRM_MODULE_LABELS, moduleNavLabel, type CrmModuleKey } from '@/types/formConfig.types';
import {
    IMPORT_UNDO_DAYS,
    isImportRunActive,
    isImportUndoActive,
    type ImportMatchBy,
    type ImportRunDto,
    type ImportRunEntity,
    type ImportRunStatus,
    type ImportUndoCounts,
    type ImportUndoStatus,
} from '@/types/importHistory.types';
import type { PermissionAction, PermissionModule } from '@/utils/permissions';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { useNow } from '@/hooks/useNow';
import { usePermissions } from '@/hooks/usePermissions';

/** The import wizard's modules, in navbar order: every CRM module but Development Projects (no import), sub-opportunities after opportunities, documents last. */
export const IMPORT_HISTORY_MODULES: readonly ImportEntityType[] = [
    ...CRM_MODULE_KEYS.filter((m): m is Exclude<CrmModuleKey, 'development-projects'> => m !== 'development-projects').flatMap((m): ImportEntityType[] =>
        m === 'opportunities' ? [m, 'sub-opportunities'] : [m],
    ),
    'documents',
];

/** Imported lists without a form of their own. */
const OTHER_LABELS: Partial<Record<ImportRunEntity, string>> = { users: 'Users', 'sub-opportunities': 'Sub-opportunities', documents: 'Documents' };
const isFormModule = (entity: ImportRunEntity): entity is Extract<ImportRunEntity, CrmModuleKey> => entity in CRM_MODULE_LABELS;

export const entityLabel = (entity: ImportRunEntity): string => OTHER_LABELS[entity] ?? (isFormModule(entity) ? moduleNavLabel(entity) : entity);

/** "lead" / "leads", "activity" / "activities", "user" / "users". */
export function entityNoun(entity: ImportRunEntity, count: number): string {
    const plural = (OTHER_LABELS[entity] ?? (isFormModule(entity) ? CRM_MODULE_LABELS[entity] : entity)).toLowerCase();
    if (count === 1) return plural.endsWith('ies') ? `${plural.slice(0, -3)}y` : plural.replace(/s$/, '');
    return plural;
}

const capitalise = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "Lead Number", "Email", "Mobile", "Partner Name": what an update import matched records by. */
export function matchByLabel(entity: ImportRunEntity, by: ImportMatchBy): string {
    if (by === 'number') return `${entityNoun(entity, 1).split(' ').map(capitalise).join(' ')} Number`;
    if (by === 'email') return 'Email';
    if (by === 'mobile') return 'Mobile';
    return 'Partner Name';
}

/** "Add new records", or "Update existing records · by Email (also adds unmatched rows)". */
export function modeLabel(run: Pick<ImportRunDto, 'entity' | 'mode' | 'matchBy' | 'addUnmatched'>): { title: string; detail: string | null } {
    if (run.mode !== 'update') return { title: 'Add new records', detail: null };
    const by = run.matchBy ? `by ${matchByLabel(run.entity, run.matchBy)}` : null;
    return { title: 'Update existing records', detail: [by, run.addUnmatched ? 'adds unmatched rows' : null].filter(Boolean).join(' · ') || null };
}

/** What the import did with rows that look like existing records (modules with duplicate rules); null elsewhere. */
export function duplicatesLabel(run: Pick<ImportRunDto, 'entity' | 'onWarn' | 'mode'>): string | null {
    if (run.entity === 'users' || !IMPORT_DUPLICATE_MODULE[run.entity]) return null;
    if (run.mode === 'update') return 'Skipped (new rows only)';
    return run.onWarn === 'create' ? 'Added anyway (audited)' : 'Skipped';
}

type PillStyle = { label: string; color: string; bg: string; border: string };

const tone = {
    info: { color: 'var(--mui-palette-info-main)', bg: 'var(--mui-palette-info-soft)', border: 'var(--mui-palette-info-softBorder)' },
    brand: { color: 'var(--crm-text-blue-700)', bg: 'var(--mui-palette-primary-soft)', border: 'var(--mui-palette-primary-softBorder)' },
    success: { color: 'var(--mui-palette-success-main)', bg: 'var(--mui-palette-success-soft)', border: 'var(--mui-palette-success-softBorder)' },
    warning: { color: 'var(--crm-amber-700)', bg: 'var(--mui-palette-warning-soft)', border: 'var(--mui-palette-warning-softBorder)' },
    error: { color: 'var(--mui-palette-error-main)', bg: 'var(--mui-palette-error-soft)', border: 'var(--mui-palette-error-softBorder)' },
    neutral: { color: 'var(--crm-slate-700)', bg: 'var(--mui-palette-background-subtle)', border: 'var(--mui-palette-border-main)' },
} as const;

export const STATUS_STYLE: Record<ImportRunStatus, PillStyle> = {
    queued: { label: 'Waiting to start', ...tone.info },
    running: { label: 'Importing', ...tone.brand },
    completed: { label: 'Completed', ...tone.success },
    cancelled: { label: 'Cancelled', ...tone.warning },
    failed: { label: 'Failed', ...tone.error },
    interrupted: { label: 'Interrupted', ...tone.warning },
};

export const STATUS_OPTIONS: { value: ImportRunStatus; label: string }[] = (Object.keys(STATUS_STYLE) as ImportRunStatus[]).map((value) => ({
    value,
    label: STATUS_STYLE[value].label,
}));

export const UNDO_STATUS_STYLE: Record<ImportUndoStatus, PillStyle> = {
    queued: { label: 'Undo waiting', ...tone.info },
    running: { label: 'Undoing', ...tone.brand },
    undone: { label: 'Undone', ...tone.neutral },
    partly_undone: { label: 'Partly undone', ...tone.warning },
    undo_failed: { label: 'Undo failed', ...tone.error },
};

/** What a listed row's outcome is called, with its color. */
export function rowOutcomeStyle(outcome: string): { label: string; color: string } {
    if (outcome === 'failed') return { label: 'Failed', color: 'var(--mui-palette-error-main)' };
    if (outcome === 'skipped_unmatched') return { label: 'Skipped: no match', color: 'var(--crm-amber-700)' };
    if (outcome.startsWith('skipped')) return { label: 'Skipped: possible duplicate', color: 'var(--crm-amber-700)' };
    if (outcome === 'updated') return { label: 'Updated', color: 'var(--mui-palette-success-main)' };
    if (outcome === 'unchanged') return { label: 'No change', color: 'var(--mui-palette-text-secondary)' };
    if (outcome.startsWith('created')) return { label: 'Added', color: 'var(--mui-palette-success-main)' };
    return { label: capitalise(outcome.replace(/_/g, ' ')), color: 'var(--crm-slate-700)' };
}

/** What one undo item ended as (PR D). */
export const UNDO_OUTCOME_LABEL: Record<string, string> = {
    deleted: 'Deleted',
    reverted: 'Put back',
    partial: 'Partly put back',
    kept: 'Kept',
    already: 'Already undone',
    failed: 'Failed',
};

export const formatWhen = (iso: string | null): string => (iso ? fmtInstant(iso) || '—' : '—');

export const runByName = (run: Pick<ImportRunDto, 'requestedBy' | 'requestedByName'>, names?: Map<string, string>): string =>
    run.requestedByName || names?.get(run.requestedBy.toLowerCase()) || run.requestedBy || '—';

/** "120 added · 4 updated · 3 skipped · 1 failed" (zero counts left out; "Nothing imported" when all are zero). */
export function countsSummary(run: Pick<ImportRunDto, 'created' | 'updated' | 'unchanged' | 'skipped' | 'failed'>): string {
    const parts = [
        run.created ? `${fmtCount(run.created)} added` : '',
        run.updated ? `${fmtCount(run.updated)} updated` : '',
        run.unchanged ? `${fmtCount(run.unchanged)} no change` : '',
        run.skipped ? `${fmtCount(run.skipped)} skipped` : '',
        run.failed ? `${fmtCount(run.failed)} failed` : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Nothing imported';
}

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

export const cellSx = { py: 0.9, fontSize: '0.82rem', color: 'var(--crm-slate-700)', verticalAlign: 'top' } as const;

/** Outlined toolbar / row action button (brand hover), at least 32 px tall for touch. */
export const actionButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.78rem',
    borderRadius: '8px',
    minHeight: 32,
    border: '1px solid var(--mui-palette-border-main)',
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': {
        borderColor: 'var(--crm-blue-300)',
        backgroundColor: 'var(--mui-palette-primary-soft)',
        color: 'var(--crm-text-blue-700)',
    },
} as const;

export const sectionTitleSx = { fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)', ...sectionTitleCaseSx } as const;
export const hintSx = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;

/** Solid danger confirm (white text): deep red in both modes. */
export const dangerButtonSx = {
    minHeight: 40,
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.82rem',
    borderRadius: '8px',
    boxShadow: 'none',
    color: '#ffffff',
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
    '&.Mui-disabled': { color: 'var(--mui-palette-text-muted)', background: 'var(--mui-palette-background-hover)' },
} as const;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * When "Undo this import" stops being offered: 30 days after the import finished (or, for a run that never finished,
 * was created), as the backend's `undoExpiresAt` (importUndo.items.ts) counts it.
 */
export function undoExpiresAt(run: Pick<ImportRunDto, 'finishedAt' | 'createdAt'>): number | null {
    const base = Date.parse(run.finishedAt ?? run.createdAt);
    return Number.isFinite(base) ? base + IMPORT_UNDO_DAYS * DAY_MS : null;
}

export type ImportUndoOffer = { kind: 'undo' | 'resume' | 'progress'; label: string } | null;

/**
 * Whether a run offers "Undo this import" to this admin (the server checks it all again): not a user import, not
 * still importing, not undone, within 30 days, something added or updated, and the module's Delete (added rows) and
 * Edit (updated rows) rights. A running undo offers its progress instead. The page itself needs the Data admin area.
 */
function importUndoOffer(
    run: ImportRunDto,
    can: (module: PermissionModule, action: PermissionAction) => boolean,
    now: number
): ImportUndoOffer {
    if (run.entity === 'users' || !canUndoImportOf(run.entity)) return null;
    if (isImportUndoActive(run)) return { kind: 'progress', label: 'Undo progress' };
    if (isImportRunActive(run) || run.undoStatus === 'undone') return null;
    if (run.created + run.updated <= 0 && !run.undoStatus) return null;
    const expires = undoExpiresAt(run);
    if (expires !== null && now > expires) return null;
    // The Admin › Roles module of an import entity has the same key.
    if (run.created > 0 && !can(run.entity, 'delete')) return null;
    if (run.updated > 0 && !can(run.entity, 'edit')) return null;
    if (run.undoStatus === 'partly_undone') return { kind: 'resume', label: 'Undo the rest…' };
    if (run.undoStatus === 'undo_failed') return { kind: 'resume', label: 'Retry undo…' };
    return { kind: 'undo', label: 'Undo…' };
}

/**
 * What a run offers this admin now: it goes when the 30 days run out, also on a page left open. Called where the button is
 * drawn, so the list around it isn't drawn again every minute.
 */
export function useImportUndoOffer(run: ImportRunDto | undefined): ImportUndoOffer {
    const { can } = usePermissions();
    const now = useNow(run !== undefined).getTime();
    return run ? importUndoOffer(run, can, now) : null;
}

/** Other lists an undo changes: a quotation import moved opportunities' stages; deleted leads cancel their follow-ups. */
const UNDO_ALSO_REFRESHES: Partial<Record<ImportRunEntity, readonly string[]>> = {
    quotations: ['/api/opportunities'],
    leads: ['/api/activities'],
    opportunities: ['/api/activities'],
};

/** The API lists an undo of this entity touches (for `notifyCrmUpdate`). */
export const undoTouchedEndpoints = (entity: ImportRunEntity): string[] =>
    entity === 'users' ? [] : [`/api/${entity}`, ...(UNDO_ALSO_REFRESHES[entity] ?? [])];

/** "120 deleted · 48 put back · 6 kept" (zero counts left out). */
export function undoCountsSummary(counts: ImportUndoCounts): string {
    const parts = [
        counts.deleted ? `${fmtCount(counts.deleted)} deleted` : '',
        counts.reverted ? `${fmtCount(counts.reverted)} put back` : '',
        counts.partial ? `${fmtCount(counts.partial)} partly put back` : '',
        counts.kept ? `${fmtCount(counts.kept)} kept` : '',
        counts.already ? `${fmtCount(counts.already)} already undone` : '',
        counts.failed ? `${fmtCount(counts.failed)} failed` : '',
    ].filter(Boolean);
    return parts.length ? parts.join(' · ') : 'Nothing to undo';
}
