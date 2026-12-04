'use client';

import React, { useState } from 'react';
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
    FormLabel,
    InputAdornment,
    MenuItem,
    Radio,
    RadioGroup,
    TextField,
    Typography,
} from '@mui/material';
import { LongTextInput } from '@/components/forms/LongTextInput';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useRecordRestoreDrill } from '@/hooks/queries/useSystemHealth';
import { ApiClientError } from '@/services/apiClient';
import {
    RESTORE_DRILL_MIN_DAY,
    RESTORE_DRILL_RESULT_LABELS,
    RESTORE_DRILL_STEPS,
    RESTORE_MINUTES_MAX,
    type BackupDto,
    type RestoreDrillInput,
    type RestoreDrillResult,
    type RestoreDrillStep,
} from '@/types/systemHealth.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { formatBytes } from './systemHealthUi';

type Notify = (message: string, severity?: 'success' | 'error') => void;

interface Draft {
    performedOn: string;
    result: RestoreDrillResult;
    /** finishedAt of the restored backup, '' when not recorded. */
    backupFinishedAt: string;
    /** As typed. */
    restoreMinutes: string;
    stepsDone: RestoreDrillStep[];
    note: string;
}
type Errors = Partial<Record<keyof Draft, string>>;

const emptyDraft = (today: string): Draft => ({ performedOn: today, result: 'passed', backupFinishedAt: '', restoreMinutes: '', stepsDone: [], note: '' });

function draftIssues(d: Draft, today: string): Errors {
    const out: Errors = {};
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d.performedOn)) out.performedOn = 'Enter the day of the drill.';
    else if (d.performedOn > today) out.performedOn = 'The drill date can’t be in the future.';
    else if (d.performedOn < RESTORE_DRILL_MIN_DAY) out.performedOn = 'The drill date can’t be before 2020.';
    if (d.restoreMinutes.trim() !== '') {
        const n = Number(d.restoreMinutes);
        if (!Number.isFinite(n) || !Number.isInteger(n)) out.restoreMinutes = 'Enter whole minutes.';
        else if (n < 0 || n > RESTORE_MINUTES_MAX) out.restoreMinutes = `Between 0 and ${fmtCount(RESTORE_MINUTES_MAX)} minutes (7 days).`;
    }
    return out;
}

function inputFrom(d: Draft): RestoreDrillInput {
    const order = RESTORE_DRILL_STEPS.map((s) => s.key) as RestoreDrillStep[];
    return {
        performedOn: d.performedOn,
        result: d.result,
        ...(d.backupFinishedAt ? { backupFinishedAt: d.backupFinishedAt } : {}),
        ...(d.restoreMinutes.trim() !== '' ? { restoreMinutes: Number(d.restoreMinutes) } : {}),
        stepsDone: order.filter((key) => d.stepsDone.includes(key)),
        ...(d.note.trim() ? { note: d.note } : {}),
    };
}

/** The API's per-field messages (last path segment: `performedOn`, `restoreMinutes`…). */
function errorsOf(err: unknown): Errors {
    if (!(err instanceof ApiClientError)) return {};
    const out: Errors = {};
    for (const e of err.details?.errors ?? []) {
        const key = (e.path ?? []).filter((p) => p !== 'body').at(0);
        const field = key === 'stepsDone' || key === 'note' || key === 'performedOn' || key === 'result' || key === 'backupFinishedAt' || key === 'restoreMinutes' ? key : null;
        if (field && e.message && !out[field]) out[field] = e.message;
    }
    return out;
}

const labelSx = { fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5, display: 'block' } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;
const buttonSize = { minHeight: 40 } as const;

/**
 * Log a restore drill (DAT-08): when it was done, whether it worked, which backup was restored, how long it took, which
 * checklist steps were done, and a note. Fits a phone: full width minus a margin, content scrolls inside.
 */
export function RestoreDrillDialog({ open, onClose, fullBackups, notify }: { open: boolean; onClose: () => void; fullBackups: BackupDto[]; notify: Notify }) {
    const today = useBusinessToday();
    const record = useRecordRestoreDrill();
    const [draft, setDraft] = useState<Draft>(() => emptyDraft(today));
    const [serverErrors, setServerErrors] = useState<Errors>({});
    const [touched, setTouched] = useState(false);

    // A fresh form each time the dialog opens.
    const [wasOpen, setWasOpen] = useState(open);
    if (open !== wasOpen) {
        setWasOpen(open);
        if (open) {
            setDraft(emptyDraft(today));
            setServerErrors({});
            setTouched(false);
        }
    }

    const pending = record.isPending;
    const local = draftIssues(draft, today);
    const errors: Errors = { ...(touched ? local : {}), ...serverErrors };
    const dirty = JSON.stringify(draft) !== JSON.stringify(emptyDraft(today));

    const edit = (patch: Partial<Draft>) => {
        setDraft((d) => ({ ...d, ...patch }));
        setTouched(true);
        setServerErrors({});
    };
    const toggleStep = (key: RestoreDrillStep, on: boolean) =>
        edit({ stepsDone: on ? [...draft.stepsDone.filter((k) => k !== key), key] : draft.stepsDone.filter((k) => k !== key) });

    const close = () => {
        if (pending) return;
        if (dirty && !window.confirm('Close without logging this restore drill?')) return;
        onClose();
    };
    const onSave = async () => {
        setTouched(true);
        if (Object.keys(local).length > 0) return;
        try {
            await record.mutateAsync(inputFrom(draft));
            notify('Restore drill logged.');
            onClose();
        } catch (err) {
            setServerErrors(errorsOf(err));
            notify(errorMessage(err, 'Could not log the restore drill.'), 'error');
        }
    };

    const allSteps = draft.stepsDone.length === RESTORE_DRILL_STEPS.length;

    return (
        <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby="restore-drill-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="restore-drill-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5 }}>
                Log a restore drill
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important' }}>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 }}>
                    Record a restore you tried on a test database. Every Monitoring admin sees it on the Backups tab.
                </Typography>

                <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor="restore-drill-date" sx={labelSx}>
                            Date of the drill
                        </Typography>
                        <TextField
                            id="restore-drill-date"
                            type="date"
                            size="small"
                            fullWidth
                            value={draft.performedOn}
                            onChange={(e) => edit({ performedOn: e.target.value })}
                            disabled={pending}
                            error={Boolean(errors.performedOn)}
                            helperText={errors.performedOn}
                            sx={inputSx}
                            slotProps={{ htmlInput: { min: RESTORE_DRILL_MIN_DAY, max: today } }}
                        />
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <FormLabel id="restore-drill-result" sx={{ ...labelSx, '&.Mui-focused': { color: 'var(--crm-slate-700)' } }}>
                            Result
                        </FormLabel>
                        <RadioGroup row aria-labelledby="restore-drill-result" value={draft.result} onChange={(e) => edit({ result: e.target.value as RestoreDrillResult })}>
                            {(['passed', 'failed'] as const).map((r) => (
                                <FormControlLabel
                                    key={r}
                                    value={r}
                                    disabled={pending}
                                    control={<Radio size="small" />}
                                    label={RESTORE_DRILL_RESULT_LABELS[r]}
                                    sx={{ minHeight: 40, mr: 2, '& .MuiFormControlLabel-label': { fontSize: '0.84rem', color: 'var(--crm-slate-900)' } }}
                                />
                            ))}
                        </RadioGroup>
                        {errors.result && <Typography sx={{ ...hintSx, color: 'var(--mui-palette-error-main)' }}>{errors.result}</Typography>}
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor="restore-drill-backup" sx={labelSx}>
                            Which backup (optional)
                        </Typography>
                        <TextField
                            id="restore-drill-backup"
                            select
                            size="small"
                            fullWidth
                            value={draft.backupFinishedAt}
                            onChange={(e) => edit({ backupFinishedAt: e.target.value })}
                            disabled={pending}
                            error={Boolean(errors.backupFinishedAt)}
                            helperText={errors.backupFinishedAt ?? (fullBackups.length === 0 ? 'No full backups on record.' : undefined)}
                            sx={inputSx}
                        >
                            <MenuItem value="">Not recorded</MenuItem>
                            {fullBackups.map((b) => (
                                <MenuItem key={b.finishedAt} value={b.finishedAt}>
                                    {fmtInstant(b.finishedAt)} · {formatBytes(b.compressedBytes ?? b.sizeBytes)}
                                    {b.copyOnly ? ' · copy only' : ''}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <Box sx={{ minWidth: 0 }}>
                        <Typography component="label" htmlFor="restore-drill-minutes" sx={labelSx}>
                            Restore took (optional)
                        </Typography>
                        <TextField
                            id="restore-drill-minutes"
                            type="number"
                            size="small"
                            fullWidth
                            value={draft.restoreMinutes}
                            onChange={(e) => edit({ restoreMinutes: e.target.value })}
                            disabled={pending}
                            error={Boolean(errors.restoreMinutes)}
                            helperText={errors.restoreMinutes}
                            sx={inputSx}
                            slotProps={{
                                htmlInput: { min: 0, max: RESTORE_MINUTES_MAX, step: 1, inputMode: 'numeric' },
                                input: { endAdornment: <InputAdornment position="end">minutes</InputAdornment> },
                            }}
                        />
                    </Box>
                </Box>

                <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', justifyContent: 'space-between' }}>
                        <Typography sx={{ ...labelSx, mb: 0 }}>
                            Steps done ({draft.stepsDone.length} of {RESTORE_DRILL_STEPS.length})
                        </Typography>
                        <Button
                            size="small"
                            variant="outlined"
                            disabled={pending}
                            onClick={() => edit({ stepsDone: allSteps ? [] : RESTORE_DRILL_STEPS.map((s) => s.key) })}
                            sx={{ ...secondaryButtonSx, minHeight: 32 }}
                        >
                            {allSteps ? 'Clear all' : 'Tick all'}
                        </Button>
                    </Box>
                    <Box sx={{ display: 'flex', flexDirection: 'column', mt: 0.5 }}>
                        {RESTORE_DRILL_STEPS.map((step, i) => (
                            <FormControlLabel
                                key={step.key}
                                disabled={pending}
                                control={<Checkbox size="small" checked={draft.stepsDone.includes(step.key)} onChange={(e) => toggleStep(step.key, e.target.checked)} />}
                                label={`${i + 1}. ${step.label}`}
                                sx={{ alignItems: 'flex-start', m: 0, minHeight: 36, '& .MuiCheckbox-root': { mt: -0.5 }, '& .MuiFormControlLabel-label': { fontSize: '0.82rem', color: 'var(--crm-slate-900)', pt: 0.4, lineHeight: 1.45 } }}
                            />
                        ))}
                    </Box>
                    {errors.stepsDone && <Typography sx={{ ...hintSx, color: 'var(--mui-palette-error-main)' }}>{errors.stepsDone}</Typography>}
                </Box>

                <LongTextInput
                    label="Note"
                    inputLabel="Note (optional)"
                    value={draft.note}
                    onChange={(note) => edit({ note })}
                    disabled={pending}
                    placeholder="What went wrong or what to do differently next time."
                    error={errors.note}
                />

                {draft.result === 'failed' && (
                    <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                        A failed restore means the backups may not save you. Fix the cause and try another drill soon.
                    </Alert>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={close} disabled={pending} sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void onSave()} disabled={pending} sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    {pending ? 'Saving…' : 'Log drill'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
