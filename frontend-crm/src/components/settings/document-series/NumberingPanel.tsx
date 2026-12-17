'use client';

import React, { useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Skeleton,
    TextField,
    Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import FormatListNumberedOutlinedIcon from '@mui/icons-material/FormatListNumberedOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { AppToast } from '@/components/common/AppToast';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';
import { errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useDocumentSeries, useSaveDocumentSeries } from '@/hooks/queries/useDocumentSeries';
import { formatFinancialYear, FY_FORMATS, SERIES_MODULES, suggestedPattern, type FyFormat, type SeriesModule } from '@/lib/numbering/numbering';
import { MONTH_NAMES } from '@/types/companySettings.types';
import type { DocumentSeriesConfig } from '@/types/documentSeries.types';
import { fmtDay, fmtInstant, useDisplayFormats } from '@/utils/formats';
import { holdUnsavedWork } from '@/utils/unsavedWork';
import { DocumentSeriesHeader } from './DocumentSeriesHeader';
import {
    companiesWithoutCode,
    draftFrom,
    earliestScheduleDay,
    lookAlikeWarnings,
    newDraftRow,
    numberOnDay,
    originalNext,
    previewSeries,
    rowChanged,
    toPayload,
    type DraftSeries,
    type NumberingDraft,
} from './numberingDraft';
import { SeriesEditorRow } from './SeriesEditorRow';

const fieldLabelSx = { fontSize: '0.75rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
const monoSx = { fontFamily: 'monospace', fontWeight: 700, overflowWrap: 'anywhere' } as const;
const moduleOrder = (module: SeriesModule) => SERIES_MODULES.indexOf(module);

function AddSeriesDialog({
    open,
    options,
    onClose,
    onAdd,
}: {
    open: boolean;
    options: { module: SeriesModule; label: string; nextCode: string }[];
    onClose: () => void;
    onAdd: (modules: SeriesModule[]) => void;
}) {
    const [selected, setSelected] = useState<SeriesModule[]>([]);
    const toggle = (module: SeriesModule) => setSelected((s) => (s.includes(module) ? s.filter((m) => m !== module) : [...s, module]));
    const close = () => {
        setSelected([]);
        onClose();
    };

    return (
        <Dialog open={open} onClose={close} fullWidth maxWidth="xs">
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Add series</DialogTitle>
            <DialogContent dividers>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mb: 1.5 }}>
                    Choose the modules to give their own series. Each starts with a suggested pattern you can change.
                </Typography>
                {options.length === 0 ? (
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)' }}>Every module already has a series.</Typography>
                ) : (
                    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                        {options.map((o) => (
                            <FormControlLabel
                                key={o.module}
                                control={<Checkbox size="small" checked={selected.includes(o.module)} onChange={() => toggle(o.module)} />}
                                label={
                                    <Box>
                                        <Typography component="span" sx={{ fontSize: '0.85rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                                            {o.label}
                                        </Typography>
                                        <Typography component="span" sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-muted)', ml: 1 }}>
                                            now {o.nextCode}
                                        </Typography>
                                    </Box>
                                }
                            />
                        ))}
                    </Box>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button variant="outlined" sx={secondaryButtonSx} onClick={close}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    sx={primaryButtonSx}
                    disabled={selected.length === 0}
                    onClick={() => {
                        onAdd(selected);
                        close();
                    }}
                >
                    Add {selected.length > 1 ? `${selected.length} series` : 'series'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

interface NumberChange {
    module: SeriesModule;
    label: string;
    now: string;
    after: string;
    /** `YYYY-MM-DD` a scheduled change takes over on; null = on save. */
    from: string | null;
}

/** Before a save that changes how saved series number: the next number now and after saving, per module. */
function ConfirmChangesDialog({ changes, saving, onCancel, onConfirm }: { changes: NumberChange[]; saving: boolean; onCancel: () => void; onConfirm: () => void }) {
    return (
        <Dialog open={changes.length > 0} onClose={onCancel} fullWidth maxWidth="sm">
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 700 }}>Change how records are numbered?</DialogTitle>
            <DialogContent dividers>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mb: 1.5 }}>
                    Records created after saving (or from a change&apos;s scheduled day) get the new numbers. Existing records keep theirs.
                </Typography>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
                    {changes.map((c) => (
                        <Box key={c.module} sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px', p: 1.25 }}>
                            <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', mb: 0.5 }}>{c.label}</Typography>
                            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, gap: 1 }}>
                                <Box>
                                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>Next number now</Typography>
                                    <Typography sx={{ ...monoSx, fontSize: '0.82rem', color: 'var(--crm-slate-700)' }}>{c.now}</Typography>
                                </Box>
                                <Box>
                                    <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        {c.from ? `First number from ${fmtDay(c.from)}` : 'Next number after saving'}
                                    </Typography>
                                    <Typography sx={{ ...monoSx, fontSize: '0.82rem', color: 'var(--crm-text-blue-700)' }}>{c.after}</Typography>
                                </Box>
                            </Box>
                        </Box>
                    ))}
                </Box>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5 }}>
                <Button variant="outlined" sx={secondaryButtonSx} onClick={onCancel} disabled={saving}>
                    Cancel
                </Button>
                <Button variant="contained" sx={primaryButtonSx} onClick={onConfirm} disabled={saving}>
                    Save changes
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/**
 * Admin → Document Series › Numbering (CRM-601, CRM-602): the financial year format every pattern shares (the companies'
 * Number codes and the financial year start are Company Details'), and each module's series: a pattern of fixed text
 * and blocks, how often its count starts again, per-company counting for quotations, an optional scheduled day, and a
 * live preview, all checked and built with the numbering core the server uses (`@/lib/numbering`).
 */
export function NumberingPanel({ tabs, onDirtyChange }: { tabs: React.ReactNode; onDirtyChange: (dirty: boolean) => void }) {
    useDisplayFormats(); // previews' dates and "Last saved … on …" follow an admin's format change
    const query = useDocumentSeries();
    const save = useSaveDocumentSeries();
    const [draft, setDraft] = useState<NumberingDraft | null>(null);
    const [open, setOpen] = useState<SeriesModule | null>(null);
    const [addOpen, setAddOpen] = useState(false);
    const [confirm, setConfirm] = useState<NumberChange[]>([]);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save (React's "adjust state while rendering" pattern).
    const [syncedFrom, setSyncedFrom] = useState<DocumentSeriesConfig | undefined>(undefined);
    if (query.data && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft(draftFrom(query.data));
    }

    const config = query.data;
    const saved = useMemo(() => (config ? draftFrom(config) : null), [config]);
    const dirty = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved));
    const previews = useMemo(
        () => new Map(draft && config ? draft.rows.map((row) => [row.module, previewSeries(config, draft, row)]) : []),
        [draft, config],
    );
    const warnings = useMemo(() => (draft ? lookAlikeWarnings(draft.rows) : new Map<SeriesModule, string>()), [draft]);
    const hasErrors = [...previews.values()].some((p) => p.issues.length > 0);

    // Warn before leaving with unsaved changes, and keep the page mounted if the session ends mid-edit.
    useEffect(() => {
        if (!dirty) return;
        const releaseUnsavedWork = holdUnsavedWork();
        const handler = (e: BeforeUnloadEvent) => e.preventDefault();
        window.addEventListener('beforeunload', handler);
        return () => {
            window.removeEventListener('beforeunload', handler);
            releaseUnsavedWork();
        };
    }, [dirty]);
    useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);

    if (query.isLoading || (!draft && !query.isError)) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                {tabs}
                {[0, 1, 2, 3].map((i) => (
                    <Skeleton key={i} variant="rounded" height={i === 0 ? 120 : 48} />
                ))}
            </Box>
        );
    }
    // A failed background refetch keeps the loaded data: the editor (and the draft) stay, with a warning below.
    if (!draft || !config || !saved) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                {tabs}
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(query.error, 'Could not load document series.')}
                </Alert>
            </Box>
        );
    }

    const savedRows = new Map(saved.rows.map((r) => [r.module, r]));
    const savedSeries = new Map(config.series.map((s) => [s.module, s]));
    const inDraft = new Set(draft.rows.map((r) => r.module));
    const fy = config.currentFinancialYear;

    /** Modules using their original numbering in the draft, with what that numbering looks like. */
    const unadded = SERIES_MODULES.filter((m) => !inDraft.has(m)).map((module) => {
        const label = config.defaultNumbering.find((d) => d.module === module)?.label ?? savedSeries.get(module)?.label ?? module;
        return { module, label, nextCode: originalNext(config, draft.settings, module) };
    });

    const setSettings = (patch: Partial<NumberingDraft['settings']>) => setDraft((d) => (d ? { ...d, settings: { ...d.settings, ...patch } } : d));
    const setRow = (module: SeriesModule, patch: Partial<DraftSeries>) =>
        setDraft((d) => (d ? { ...d, rows: d.rows.map((row) => (row.module === module ? { ...row, ...patch } : row)) } : d));
    const removeRow = (module: SeriesModule) => setDraft((d) => (d ? { ...d, rows: d.rows.filter((row) => row.module !== module) } : d));
    const addRows = (modules: SeriesModule[]) => {
        setDraft((d) => {
            if (!d) return d;
            const added = modules.map(
                (module): DraftSeries =>
                    // Re-adding a series removed in this draft brings back its saved settings.
                    savedRows.get(module) ??
                    newDraftRow(module, unadded.find((u) => u.module === module)?.label ?? module, suggestedPattern(module, Boolean(d.settings.companyCode))),
            );
            return { ...d, rows: [...d.rows, ...added].sort((a, b) => moduleOrder(a.module) - moduleOrder(b.module)) };
        });
        setOpen(modules[0] ?? null);
    };

    // An example of today's numbers: from a series without a scheduled change, else a saved series' next number.
    const unscheduled = draft.rows.find((r) => !r.appliesFrom);
    const sample = (unscheduled ? previews.get(unscheduled.module)?.next : config.series[0]?.nextCode) ?? null;

    /**
     * Saved series whose numbers change with this save (pattern, reset, capitals, start, per-company counting, a moved
     * count, a new or moved scheduled change; or removed).
     */
    const numberChanges = (): NumberChange[] =>
        config.series.flatMap((s): NumberChange[] => {
            const row = draft.rows.find((r) => r.module === s.module);
            const base = { module: s.module, label: s.label, now: s.nextCode };
            if (!row) return [{ ...base, after: `${originalNext(config, draft.settings, s.module)} (original numbering)`, from: null }];
            const before = savedRows.get(s.module);
            if (row.appliesFrom) return before && rowChanged(row, before) ? [{ ...base, after: previews.get(s.module)?.next ?? '', from: row.appliesFrom }] : [];
            const after = previews.get(s.module)?.next ?? '';
            return after !== s.nextCode || (before && rowChanged(row, before)) ? [{ ...base, after, from: null }] : [];
        });

    const doSave = async () => {
        try {
            await save.mutateAsync(toPayload(config, draft));
            setConfirm([]);
            setToast({ open: true, message: 'Document series saved. New records will use the updated numbering.', severity: 'success' });
        } catch (err) {
            setConfirm([]);
            setToast({ open: true, message: errorMessage(err), severity: 'error' });
        }
    };
    const onSave = () => {
        const changes = numberChanges();
        if (changes.length > 0) setConfirm(changes);
        else void doSave();
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <DocumentSeriesHeader
                icon={<FormatListNumberedOutlinedIcon />}
                description={
                    <>
                        Build each module&apos;s record number from fixed text, dates, the financial year and a running number
                        {sample && (
                            <>
                                , e.g.{' '}
                                <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700, color: 'var(--crm-text-blue-700)' }}>
                                    {sample}
                                </Box>
                            </>
                        )}
                    </>
                }
                dirty={dirty}
                saving={save.isPending}
                blockedReason={hasErrors ? 'Fix the highlighted series first' : null}
                onCancel={() => setDraft(saved)}
                onSave={onSave}
            />

            {tabs}

            {query.isError && (
                <Alert
                    severity="warning"
                    sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    Could not refresh document series. Showing the last loaded settings.
                </Alert>
            )}

            <Alert severity="info" icon={<InfoOutlinedIcon fontSize="small" />} sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                Changes apply to records created after saving; existing numbers never change. A number already taken is skipped. Modules without a series
                keep their current numbering.
            </Alert>

            {/* Common settings */}
            <Box sx={{ ...surfaceSx, overflow: 'hidden' }}>
                <Box sx={panelHeaderSx}>
                    <Typography sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>Common settings</Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>Shared by every series.</Typography>
                </Box>
                <Box sx={{ p: 2, display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } }}>
                    <Box>
                        <Typography sx={fieldLabelSx}>Company codes</Typography>
                        <Box sx={{ minHeight: 40, display: 'flex', flexDirection: 'column', justifyContent: 'center', gap: 0.25 }}>
                            {config.companies.filter((c) => c.isActive).map((c) => (
                                <Typography key={c.companyName} component="span" sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                    <Box component="span" sx={{ fontFamily: 'monospace', fontWeight: 700, color: c.numberCode ? 'var(--crm-text-blue-700)' : 'var(--mui-palette-text-muted)' }}>
                                        {c.numberCode || 'none'}
                                    </Box>{' '}
                                    {c.companyName}
                                    {c.principal ? ' (principal)' : ''}
                                </Typography>
                            ))}
                            {config.companies.length === 0 && <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-muted)' }}>No companies yet</Typography>}
                        </Box>
                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 0.4 }}>
                            What {'{company}'} writes: a quotation&apos;s issuing company&apos;s Number code, else the principal company&apos;s. Set on{' '}
                            <Box component={NextLink} href={ROUTES.COMPANY_DETAILS} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                Company Details
                            </Box>
                            .
                        </Typography>
                    </Box>
                    <Box>
                        <Typography sx={fieldLabelSx}>Financial year starts in</Typography>
                        <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-900)', minHeight: 40, display: 'flex', alignItems: 'center' }}>
                            {MONTH_NAMES[draft.settings.fyStartMonth - 1]}
                        </Typography>
                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 0.4 }}>
                            Set for the whole CRM on{' '}
                            <Box component={NextLink} href={ROUTES.COMPANY_DETAILS} sx={{ color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                Company Details
                            </Box>
                            .
                        </Typography>
                    </Box>
                    <Box>
                        <Typography component="label" htmlFor="ds-fy-format" sx={fieldLabelSx}>
                            Financial year format
                        </Typography>
                        <TextField
                            id="ds-fy-format"
                            select
                            fullWidth
                            size="small"
                            value={draft.settings.fyFormat}
                            onChange={(e) => setSettings({ fyFormat: e.target.value as FyFormat })}
                            sx={inputSx}
                        >
                            {FY_FORMATS.map((format) => (
                                <MenuItem key={format} value={format} sx={{ fontSize: '0.85rem' }}>
                                    {formatFinancialYear(fy.startYear, draft.settings.fyStartMonth, format)}
                                    <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)', ml: 1, fontSize: '0.75rem' }}>
                                        ({format})
                                    </Box>
                                </MenuItem>
                            ))}
                        </TextField>
                        <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-secondary)', mt: 0.4 }}>
                            What the {'{fy}'} block writes. Current financial year: {formatFinancialYear(fy.startYear, draft.settings.fyStartMonth, draft.settings.fyFormat)}
                        </Typography>
                    </Box>
                </Box>
            </Box>

            {/* Series */}
            <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                    <Box sx={{ flex: 1, minWidth: 200 }}>
                        <Typography sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>Series</Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                            Open a module to change its pattern. Blocks in {'{ }'} are filled in when a record is created.
                        </Typography>
                    </Box>
                    <Button size="small" variant="contained" startIcon={<AddIcon />} sx={primaryButtonSx} disabled={unadded.length === 0} onClick={() => setAddOpen(true)}>
                        Add series
                    </Button>
                </Box>

                {draft.rows.length === 0 ? (
                    <Box sx={{ py: 5, px: 3, textAlign: 'center' }}>
                        <Typography sx={{ fontWeight: 700, color: 'var(--mui-palette-text-primary)', fontSize: '0.9rem' }}>No series yet</Typography>
                        <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.5 }}>
                            All modules use their current numbering. Add a series to build a module&apos;s numbers your way.
                        </Typography>
                        <Button variant="outlined" startIcon={<AddIcon />} sx={{ ...secondaryButtonSx, mt: 2 }} onClick={() => setAddOpen(true)}>
                            Add series
                        </Button>
                    </Box>
                ) : (
                    draft.rows.map((row) => {
                        const before = savedRows.get(row.module);
                        const preview = previews.get(row.module);
                        if (!preview) return null;
                        return (
                            <SeriesEditorRow
                                key={row.module}
                                row={row}
                                status={!before ? 'new' : rowChanged(row, before) ? 'unsaved' : null}
                                preview={preview}
                                warning={warnings.get(row.module) ?? null}
                                missingCodes={companiesWithoutCode(config, row)}
                                earliestScheduleDay={earliestScheduleDay(config)}
                                settings={draft.settings}
                                today={config.today}
                                open={open === row.module}
                                onToggle={() => setOpen((o) => (o === row.module ? null : row.module))}
                                onChange={(patch) => setRow(row.module, patch)}
                                onRemove={() => removeRow(row.module)}
                                numberOn={(day) => numberOnDay(config, draft, row, day)}
                            />
                        );
                    })
                )}

                {unadded.length > 0 && draft.rows.length > 0 && (
                    <Box sx={{ px: 2, py: 1.25, borderTop: '1px solid var(--mui-palette-border-main)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                            Using current numbering:{' '}
                            {unadded.map((u, i) => (
                                <React.Fragment key={u.module}>
                                    {i > 0 && ', '}
                                    {u.label}{' '}
                                    <Box component="span" sx={{ fontFamily: 'monospace', color: 'var(--crm-slate-600)' }}>
                                        ({u.nextCode})
                                    </Box>
                                </React.Fragment>
                            ))}
                        </Typography>
                    </Box>
                )}
            </Box>

            {config.settings.updatedAt && (
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)', textAlign: 'right' }}>
                    Last saved by {config.settings.updatedBy ?? 'unknown'} on {fmtInstant(config.settings.updatedAt, { legacyDate: 'D MMM YYYY', legacyTime: 'h:mm a' })}
                </Typography>
            )}

            <AddSeriesDialog open={addOpen} options={unadded} onClose={() => setAddOpen(false)} onAdd={addRows} />
            <ConfirmChangesDialog changes={confirm} saving={save.isPending} onCancel={() => setConfirm([])} onConfirm={() => void doSave()} />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
