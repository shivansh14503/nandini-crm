'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, InputAdornment, MenuItem, Skeleton, Switch, TextField, Typography } from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useHealthWarningsSetting, useStorageStatus } from '@/hooks/queries/useSystemHealth';
import { ApiClientError } from '@/services/apiClient';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { HEALTH_WARNING_LIMITS, STORAGE_CRITICAL_PERCENT, STORAGE_WARNING_PERCENT, type HealthWarnings, type StorageStatus } from '@/types/systemHealth.types';
import { fmtInstant } from '@/utils/formats';
import { formatBytes, storageLimitLabel } from './systemHealthUi';

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** Size limit: automatic (from the SQL Server edition) or set by the admin. */
type LimitMode = 'auto' | 'manual';

/** The numbers as typed (text, so the fields can be cleared while typing). */
interface Draft {
    storageEnabled: boolean;
    limitMode: LimitMode;
    /** Whole GB; ignored while `limitMode` is `auto`. */
    limitGb: string;
    backupsEnabled: boolean;
    maxAgeHours: string;
    emailAdmins: boolean;
}
/** Errors by the setting's path (`backups.maxAgeHours`). */
type Errors = Record<string, string>;

const MAX_AGE_PATH = 'backups.maxAgeHours';
const LIMIT_PATH = 'storage.limitGb';
const { min: MIN_HOURS, max: MAX_HOURS } = HEALTH_WARNING_LIMITS.maxAgeHours;
const { min: MIN_GB, max: MAX_GB } = HEALTH_WARNING_LIMITS.limitGb;
/** Same grouping as the API's messages (`1,00,000`). */
const MAX_GB_TEXT = MAX_GB.toLocaleString('en-IN');
const GIB = 1024 ** 3;

const draftFrom = (v: HealthWarnings): Draft => ({
    storageEnabled: v.storage.enabled,
    limitMode: v.storage.limitGb === null ? 'auto' : 'manual',
    limitGb: v.storage.limitGb === null ? '' : String(v.storage.limitGb),
    backupsEnabled: v.backups.enabled,
    maxAgeHours: String(v.backups.maxAgeHours),
    emailAdmins: v.emailAdmins,
});
const valueFrom = (d: Draft): HealthWarnings => ({
    // Automatic saves null: the limit follows the SQL Server edition (and an upgrade of it) by itself.
    storage: { enabled: d.storageEnabled, limitGb: d.limitMode === 'manual' ? Number(d.limitGb) : null },
    backups: { enabled: d.backupsEnabled, maxAgeHours: Number(d.maxAgeHours) },
    emailAdmins: d.emailAdmins,
});
/** The GB typed while the limit is automatic doesn't count (switching back and forth changes nothing). */
const normalized = (d: Draft) => ({ ...d, limitGb: d.limitMode === 'manual' ? d.limitGb.trim() : '' });
const sameDraft = (a: Draft, b: Draft) => JSON.stringify(normalized(a)) === JSON.stringify(normalized(b));

function maxAgeIssue(raw: string): string | null {
    const n = Number(raw);
    const label = 'Maximum backup age';
    if (raw.trim() === '' || !Number.isFinite(n)) return `${label} must be a number.`;
    if (!Number.isInteger(n)) return `${label} must be a whole number.`;
    if (n < MIN_HOURS) return `${label} must be at least ${MIN_HOURS}.`;
    if (n > MAX_HOURS) return `${label} can be at most ${MAX_HOURS}.`;
    return null;
}

/** The API's messages for `storage.limitGb`. */
function limitIssue(raw: string): string | null {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return 'Size limit must be a number of GB.';
    if (!Number.isInteger(n)) return 'Size limit must be a whole number of GB.';
    if (n < MIN_GB) return `Size limit must be at least ${MIN_GB} GB.`;
    if (n > MAX_GB) return `Size limit can be at most ${MAX_GB_TEXT} GB.`;
    return null;
}

function draftIssues(d: Draft): Errors {
    const out: Errors = {};
    const maxAge = maxAgeIssue(d.maxAgeHours);
    if (maxAge) out[MAX_AGE_PATH] = maxAge;
    const limit = d.limitMode === 'manual' ? limitIssue(d.limitGb) : null;
    if (limit) out[LIMIT_PATH] = limit;
    return out;
}

/** The API's per-field messages (paths `value.backups.maxAgeHours`, `value.storage.limitGb`). */
function errorsOf(err: unknown): Errors {
    if (!(err instanceof ApiClientError)) return {};
    const out: Errors = {};
    for (const e of err.details?.errors ?? []) {
        const path = (e.path ?? []).filter((p) => p !== 'value').join('.');
        if (path && e.message) out[path] = e.message;
    }
    return out;
}

const isConflict = (err: unknown) => err instanceof ApiClientError && (err.status === 409 || err.details?.code === 'SETTING_VERSION_CONFLICT');

const buttonSize = { minHeight: 40 } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;
const labelSx = { fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5, display: 'block' } as const;

/** One kind of warning: its switch, what it watches, and its settings (greyed while off). */
function WarningSection({
    title,
    description,
    enabled,
    disabled,
    onToggle,
    dimWhenOff = true,
    children,
}: {
    title: string;
    description: string;
    enabled: boolean;
    disabled: boolean;
    onToggle: (enabled: boolean) => void;
    /** Grey the settings while the warning is off (false: they matter either way). */
    dimWhenOff?: boolean;
    children?: React.ReactNode;
}) {
    return (
        // flexShrink 0: in the dialog's scrolling column a card keeps its full height, or its helper text gets clipped.
        <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflow: 'hidden', flexShrink: 0 }}>
            <Box
                sx={{
                    px: 2,
                    py: 1.25,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1.5,
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                    ...(children ? { borderBottom: '1px solid var(--mui-palette-border-light)' } : {}),
                }}
            >
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)' }}>{title}</Typography>
                    <Typography sx={{ ...hintSx, mt: 0.25 }}>{description}</Typography>
                </Box>
                <FormControlLabel
                    control={<Switch size="small" checked={enabled} disabled={disabled} onChange={(e) => onToggle(e.target.checked)} slotProps={{ input: { 'aria-label': `${title}` } }} />}
                    label={enabled ? 'On' : 'Off'}
                    labelPlacement="start"
                    sx={{ m: 0, minHeight: 40, gap: 0.5, flexShrink: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--crm-slate-700)' } }}
                />
            </Box>
            {children && <Box sx={{ px: 2, pt: 1.5, pb: 2, opacity: enabled || !dimWhenOff ? 1 : 0.6 }}>{children}</Box>}
        </Box>
    );
}

/** "Automatic" in words: the limit the SQL Server edition sets on this server (when the Storage tab has been read). */
function automaticText(status: StorageStatus | undefined): string {
    if (!status) return 'The SQL Server Express cap (10 GB, or 50 GB from SQL Server 2025); no limit on other editions.';
    const auto = status.automaticLimit;
    if (auto.limitBytes === null) return `On this server: none (${storageLimitLabel(null, 'none', status.database.edition).replace(/^No/, 'no')}).`;
    return `On this server: ${storageLimitLabel(auto.limitBytes, auto.source)}.`;
}

/**
 * Size limit (CRM-259): automatic (the SQL Server edition's cap, saved as null) or a whole number of GB the admin sets,
 * used on any edition. It sets the Storage tab's percentage as well as the warnings.
 */
function SizeLimitField({
    draft,
    error,
    disabled,
    status,
    onChange,
    onLimitTouched,
}: {
    draft: Draft;
    error: string | undefined;
    disabled: boolean;
    status: StorageStatus | undefined;
    onChange: (next: Draft) => void;
    /** The admin typed in or left the GB field: from then on an empty or bad value shows its error. */
    onLimitTouched: () => void;
}) {
    const cap = status?.automaticLimit.limitBytes ?? null;
    const typed = Number(draft.limitGb);
    const aboveCap = draft.limitMode === 'manual' && !error && cap !== null && Number.isFinite(typed) && typed * GIB > cap;
    const changeMode = (limitMode: LimitMode) => {
        // Start from the automatic limit when there is one, so "Set it myself" opens on a sensible number.
        const limitGb = limitMode === 'manual' && draft.limitGb.trim() === '' && cap !== null ? String(Math.round(cap / GIB)) : draft.limitGb;
        onChange({ ...draft, limitMode, limitGb });
    };
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap', alignItems: 'flex-start' }}>
                <Box sx={{ flex: '1 1 240px', minWidth: 0, maxWidth: { xs: '100%', sm: 320 } }}>
                    <Typography component="label" id="health-warnings-limit-mode-label" htmlFor="health-warnings-limit-mode" sx={labelSx}>
                        Size limit
                    </Typography>
                    <TextField
                        id="health-warnings-limit-mode"
                        select
                        size="small"
                        fullWidth
                        value={draft.limitMode}
                        disabled={disabled}
                        onChange={(e) => changeMode(e.target.value as LimitMode)}
                        sx={inputSx}
                        slotProps={{ select: { labelId: 'health-warnings-limit-mode-label' } }}
                    >
                        <MenuItem value="auto">Automatic (from the SQL Server edition)</MenuItem>
                        <MenuItem value="manual">Set it myself</MenuItem>
                    </TextField>
                </Box>
                {draft.limitMode === 'manual' && (
                    <Box sx={{ flex: '1 1 160px', minWidth: 0, maxWidth: { xs: '100%', sm: 200 } }}>
                        <Typography component="label" htmlFor="health-warnings-limit-gb" sx={labelSx}>
                            Limit
                        </Typography>
                        <TextField
                            id="health-warnings-limit-gb"
                            type="number"
                            size="small"
                            fullWidth
                            value={draft.limitGb}
                            disabled={disabled}
                            onChange={(e) => {
                                onLimitTouched();
                                onChange({ ...draft, limitGb: e.target.value });
                            }}
                            onBlur={onLimitTouched}
                            error={Boolean(error)}
                            sx={inputSx}
                            slotProps={{
                                htmlInput: { min: MIN_GB, max: MAX_GB, step: 1, inputMode: 'numeric', 'aria-describedby': 'health-warnings-limit-help' },
                                input: { endAdornment: <InputAdornment position="end">GB</InputAdornment> },
                            }}
                        />
                    </Box>
                )}
            </Box>
            <Typography
                id="health-warnings-limit-help"
                role={error ? 'alert' : undefined}
                sx={{ mt: 0.75, ...(error ? { fontSize: '0.75rem', color: 'var(--mui-palette-error-main)', lineHeight: 1.45 } : hintSx) }}
            >
                {error ??
                    (draft.limitMode === 'auto'
                        ? automaticText(status)
                        : `Whole GB, ${MIN_GB} to ${MAX_GB_TEXT}. Used on any edition, e.g. to watch a Standard edition database against a disk budget.`)}{' '}
                {!error && 'It also sets the percentage on the Storage tab.'}
            </Typography>
            {aboveCap && cap !== null && status && (
                <Alert severity="warning" sx={{ mt: 1.5, borderRadius: '10px', fontSize: '0.78rem', flexShrink: 0 }}>
                    Above the {storageLimitLabel(cap, status.automaticLimit.source)}, which still applies: saving fails once the data reaches {formatBytes(cap)}.
                </Alert>
            )}
        </Box>
    );
}

/**
 * Warning settings of Storage & Backups (DAT-07 / DAT-08): which warnings the hourly check raises and whether they are
 * emailed. One company setting (`system.healthWarnings`, versioned: a save after another admin's answers 409).
 */
export function HealthWarningSettingsDialog({ open, onClose, notify }: { open: boolean; onClose: () => void; notify: Notify }) {
    const { query, save, refreshStatus } = useHealthWarningsSetting();
    // What "Automatic" means on this server (shared with the Storage tab's query, so usually already loaded).
    const storageStatus = useStorageStatus(open).data;
    const [draft, setDraft] = useState<Draft | null>(null);
    const [serverErrors, setServerErrors] = useState<Errors>({});
    const [conflict, setConflict] = useState(false);
    // The GB field's "must be a number" waits until the admin worked the field, so picking "Set it myself" with no
    // automatic cap to start from (Standard edition, storage status not loaded) doesn't open on a red error.
    const [limitTouched, setLimitTouched] = useState(false);

    // A fresh copy each time the dialog opens or the saved setting changes.
    const [syncedFrom, setSyncedFrom] = useState<{ dto: AdminSettingDto<HealthWarnings> | undefined; open: boolean }>({ dto: undefined, open: false });
    if (query.data && (query.data !== syncedFrom.dto || open !== syncedFrom.open)) {
        setSyncedFrom({ dto: query.data, open });
        setDraft(draftFrom(query.data.value));
        setServerErrors({});
        setConflict(false);
        setLimitTouched(false);
    }

    const saved = query.data ? draftFrom(query.data.value) : null;
    const dirty = Boolean(draft && saved && !sameDraft(draft, saved));
    const pending = save.isPending;
    const local = draft ? draftIssues(draft) : {};
    // Held back only while the field is still empty and untouched; Save stays off meanwhile (canSave checks `local`).
    const hideUntouchedLimit = (k: string) => k === LIMIT_PATH && !limitTouched && draft?.limitGb.trim() === '';
    const errors: Errors = { ...Object.fromEntries(Object.entries(local).filter(([k]) => (dirty || serverErrors[k]) && !hideUntouchedLimit(k))), ...serverErrors };
    const canSave = dirty && Object.keys(local).length === 0 && !pending;

    const close = () => {
        if (pending) return;
        if (dirty && !window.confirm('You have unsaved warning setting changes. Close and lose them?')) return;
        onClose();
    };
    const edit = (next: Draft) => {
        setDraft(next);
        setServerErrors({});
    };
    const onSave = async () => {
        if (!draft) return;
        try {
            await save.mutateAsync(valueFrom(draft));
            // The Storage tab's limit and level, the Backups tab's max age and level, and both tabs' "admins are warned" lines follow the setting.
            void refreshStatus();
            notify('Warning settings saved.');
            onClose();
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setServerErrors(errorsOf(err));
            notify(errorMessage(err, 'Could not save the warning settings.'), 'error');
        }
    };

    const setting = query.data;
    const changedBy = setting?.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const changedAt = fmtInstant(setting?.updatedAt);
    const maxAgeError = errors[MAX_AGE_PATH];
    const limitError = errors[LIMIT_PATH];

    return (
        <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby="health-warnings-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="health-warnings-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5 }}>
                Warning settings
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important', pb: 2.5 }}>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 }}>
                    The CRM checks the database size and the backup history every hour. A warning goes to every admin of the Monitoring area by bell (and email when
                    turned on below), at most once a week per storage level and once a day for backups.{' '}
                    {setting && !setting.isDefault ? `Last changed${changedBy ? ` by ${changedBy}` : ''}${changedAt ? ` on ${changedAt}` : ''}.` : ''}
                </Typography>

                {conflict && (
                    <Alert
                        severity="warning"
                        sx={{ borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }}
                        action={
                            <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                                Reload
                            </Button>
                        }
                    >
                        Someone else changed the warning settings while you were editing. Reload to see their version (your changes here are dropped).
                    </Alert>
                )}

                {query.isPending ? (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} aria-busy="true">
                        {[0, 1, 2].map((i) => (
                            <Skeleton key={i} variant="rounded" height={80} sx={{ borderRadius: '10px' }} />
                        ))}
                    </Box>
                ) : !draft ? (
                    <Alert
                        severity="error"
                        sx={{ borderRadius: '10px', alignItems: 'center' }}
                        action={
                            <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()}>
                                Try again
                            </Button>
                        }
                    >
                        {errorMessage(query.error, 'Could not load the warning settings.')}
                    </Alert>
                ) : (
                    <>
                        <WarningSection
                            title="Database size"
                            description={`When the data files reach ${STORAGE_WARNING_PERCENT}% and ${STORAGE_CRITICAL_PERCENT}% of the size limit below. Without a limit (an edition with no cap and none set here) it never warns.`}
                            enabled={draft.storageEnabled}
                            disabled={pending}
                            onToggle={(storageEnabled) => edit({ ...draft, storageEnabled })}
                            dimWhenOff={false}
                        >
                            <SizeLimitField draft={draft} error={limitError} disabled={pending} status={storageStatus} onChange={edit} onLimitTouched={() => setLimitTouched(true)} />
                        </WarningSection>
                        <WarningSection
                            title="Backups"
                            description="When the last full backup in SQL Server's backup history is older than the age below, or there is none."
                            enabled={draft.backupsEnabled}
                            disabled={pending}
                            onToggle={(backupsEnabled) => edit({ ...draft, backupsEnabled })}
                        >
                            <Box sx={{ maxWidth: { xs: '100%', sm: 280 } }}>
                                <Typography component="label" htmlFor="health-warnings-max-age" sx={labelSx}>
                                    Maximum backup age
                                </Typography>
                                <TextField
                                    id="health-warnings-max-age"
                                    type="number"
                                    size="small"
                                    fullWidth
                                    value={draft.maxAgeHours}
                                    disabled={pending}
                                    onChange={(e) => edit({ ...draft, maxAgeHours: e.target.value })}
                                    error={Boolean(maxAgeError)}
                                    helperText={maxAgeError ?? `A daily backup plus some slack: 26 hours by default (${MIN_HOURS} to ${MAX_HOURS}).`}
                                    sx={{ ...inputSx, '& .MuiFormHelperText-root': { mx: 0, mt: 0.75, ...(maxAgeError ? {} : hintSx) } }}
                                    slotProps={{
                                        htmlInput: { min: MIN_HOURS, max: MAX_HOURS, step: 1, inputMode: 'numeric' },
                                        input: { endAdornment: <InputAdornment position="end">hours</InputAdornment> },
                                    }}
                                />
                            </Box>
                        </WarningSection>

                        <Box sx={{ minWidth: 0, flexShrink: 0, pt: 2, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                            <Typography sx={labelSx}>Email</Typography>
                            <FormControlLabel
                                control={<Switch size="small" checked={draft.emailAdmins} disabled={pending} onChange={(e) => edit({ ...draft, emailAdmins: e.target.checked })} />}
                                label="Email the Monitoring admins too"
                                sx={{ m: 0, minHeight: 40, gap: 1, '& .MuiFormControlLabel-label': { fontSize: '0.82rem', color: 'var(--crm-slate-900)' } }}
                            />
                            <Typography sx={{ ...hintSx, mt: 0.75 }}>The bell always gets the warning.</Typography>
                        </Box>
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pt: 2, pb: 2.5, gap: 1, flexWrap: 'wrap', borderTop: '1px solid var(--mui-palette-border-light)' }}>
                <Button variant="outlined" onClick={close} disabled={pending} sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void onSave()} disabled={!canSave} sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    {pending ? 'Saving…' : 'Save settings'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
