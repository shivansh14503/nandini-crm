'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, FormControlLabel, InputAdornment, Skeleton, Switch, TextField, Typography } from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { ApiClientError } from '@/services/apiClient';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { ALERT_RULE_LIMITS as L, ALERT_RULES_SETTING_KEY, type AlertRules } from '@/types/securityAlert.types';
import { fmtCount, fmtInstant } from '@/utils/formats';

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** Numbers as typed (text, so a field can be cleared while typing). */
interface Draft {
    failedSignIns: { enabled: boolean; threshold: string; windowMinutes: string };
    deletes: { enabled: boolean; threshold: string; windowMinutes: string };
    largeExport: { enabled: boolean; rows: string };
    recordsOpened: { enabled: boolean; records: string; timesUsual: string };
    newDevice: { enabled: boolean };
    adminGranted: { enabled: boolean };
    virusFound: { enabled: boolean };
    cooldownMinutes: string;
    emailAdmins: boolean;
}
/** Errors by the setting's path (`failedSignIns.threshold`, `cooldownMinutes`). */
type Errors = Record<string, string>;

const draftFrom = (r: AlertRules): Draft => ({
    failedSignIns: { enabled: r.failedSignIns.enabled, threshold: String(r.failedSignIns.threshold), windowMinutes: String(r.failedSignIns.windowMinutes) },
    deletes: { enabled: r.deletes.enabled, threshold: String(r.deletes.threshold), windowMinutes: String(r.deletes.windowMinutes) },
    largeExport: { enabled: r.largeExport.enabled, rows: String(r.largeExport.rows) },
    recordsOpened: { enabled: r.recordsOpened.enabled, records: String(r.recordsOpened.records), timesUsual: String(r.recordsOpened.timesUsual) },
    newDevice: { enabled: r.newDevice.enabled },
    adminGranted: { enabled: r.adminGranted.enabled },
    virusFound: { enabled: r.virusFound?.enabled ?? true },
    cooldownMinutes: String(r.cooldownMinutes),
    emailAdmins: r.emailAdmins,
});
const rulesFrom = (d: Draft): AlertRules => ({
    failedSignIns: { enabled: d.failedSignIns.enabled, threshold: Number(d.failedSignIns.threshold), windowMinutes: Number(d.failedSignIns.windowMinutes) },
    deletes: { enabled: d.deletes.enabled, threshold: Number(d.deletes.threshold), windowMinutes: Number(d.deletes.windowMinutes) },
    largeExport: { enabled: d.largeExport.enabled, rows: Number(d.largeExport.rows) },
    recordsOpened: { enabled: d.recordsOpened.enabled, records: Number(d.recordsOpened.records), timesUsual: Number(d.recordsOpened.timesUsual) },
    newDevice: { enabled: d.newDevice.enabled },
    adminGranted: { enabled: d.adminGranted.enabled },
    virusFound: { enabled: d.virusFound.enabled },
    cooldownMinutes: Number(d.cooldownMinutes),
    emailAdmins: d.emailAdmins,
});
const sameDraft = (a: Draft, b: Draft) => JSON.stringify(a) === JSON.stringify(b);

interface NumberSpec {
    path: string;
    label: string;
    unit: string;
    range: { min: number; max: number | null };
    hint: string;
    get: (d: Draft) => string;
    set: (d: Draft, value: string) => Draft;
}

const NUMBERS: Record<'signInThreshold' | 'signInWindow' | 'deleteThreshold' | 'deleteWindow' | 'exportRows' | 'recordsOpened' | 'timesUsual' | 'cooldown', NumberSpec> = {
    signInThreshold: {
        path: 'failedSignIns.threshold',
        label: 'Failed sign-ins',
        unit: 'attempts',
        range: L.failedSignInsThreshold,
        hint: 'From one IP address. At most the sign-in limit (10 unless the server changed it).',
        get: (d) => d.failedSignIns.threshold,
        set: (d, v) => ({ ...d, failedSignIns: { ...d.failedSignIns, threshold: v } }),
    },
    signInWindow: {
        path: 'failedSignIns.windowMinutes',
        label: 'Within',
        unit: 'minutes',
        range: L.windowMinutes,
        hint: 'Counted over this many minutes.',
        get: (d) => d.failedSignIns.windowMinutes,
        set: (d, v) => ({ ...d, failedSignIns: { ...d.failedSignIns, windowMinutes: v } }),
    },
    deleteThreshold: {
        path: 'deletes.threshold',
        label: 'Records deleted',
        unit: 'records',
        range: L.deletesThreshold,
        hint: 'By one user, this many or more.',
        get: (d) => d.deletes.threshold,
        set: (d, v) => ({ ...d, deletes: { ...d.deletes, threshold: v } }),
    },
    deleteWindow: {
        path: 'deletes.windowMinutes',
        label: 'Within',
        unit: 'minutes',
        range: L.windowMinutes,
        hint: 'Counted over this many minutes.',
        get: (d) => d.deletes.windowMinutes,
        set: (d, v) => ({ ...d, deletes: { ...d.deletes, windowMinutes: v } }),
    },
    exportRows: {
        path: 'largeExport.rows',
        label: 'Rows in one export',
        unit: 'rows',
        range: L.exportRows,
        hint: 'A list export or an Audit Log export of this many rows or more.',
        get: (d) => d.largeExport.rows,
        set: (d, v) => ({ ...d, largeExport: { ...d.largeExport, rows: v } }),
    },
    recordsOpened: {
        path: 'recordsOpened.records',
        label: 'Records opened in a day',
        unit: 'records',
        range: L.recordsOpened,
        hint: 'By one user, this many or more. The same record counts once.',
        get: (d) => d.recordsOpened.records,
        set: (d, v) => ({ ...d, recordsOpened: { ...d.recordsOpened, records: v } }),
    },
    timesUsual: {
        path: 'recordsOpened.timesUsual',
        label: 'And more than usual',
        unit: 'times',
        range: L.timesUsual,
        hint: 'So many times what they open on a usual day of the last two weeks.',
        get: (d) => d.recordsOpened.timesUsual,
        set: (d, v) => ({ ...d, recordsOpened: { ...d.recordsOpened, timesUsual: v } }),
    },
    cooldown: {
        path: 'cooldownMinutes',
        label: 'Quiet period',
        unit: 'minutes',
        range: L.cooldownMinutes,
        hint: 'At most one alert per rule and IP address or user in this time, or in the rule’s window when that is longer. Admin grants, viruses and new devices always alert.',
        get: (d) => d.cooldownMinutes,
        set: (d, v) => ({ ...d, cooldownMinutes: v }),
    },
};

function numberIssue(spec: NumberSpec, raw: string): string | null {
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return `${spec.label} must be a number.`;
    if (!Number.isInteger(n)) return `${spec.label} must be a whole number.`;
    if (n < spec.range.min) return `${spec.label} must be at least ${fmtCount(spec.range.min)}.`;
    if (spec.range.max !== null && n > spec.range.max) return `${spec.label} can be at most ${fmtCount(spec.range.max)}.`;
    return null;
}

function draftIssues(d: Draft): Errors {
    const out: Errors = {};
    for (const spec of Object.values(NUMBERS)) {
        const issue = numberIssue(spec, spec.get(d));
        if (issue) out[spec.path] = issue;
    }
    return out;
}

/** The API's per-field messages (paths `value.failedSignIns.threshold`). */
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

function NumberField({ spec, draft, errors, disabled, onChange }: { spec: NumberSpec; draft: Draft; errors: Errors; disabled: boolean; onChange: (next: Draft) => void }) {
    const id = `alert-rules-${spec.path.replace(/\./g, '-')}`;
    const error = errors[spec.path];
    const range = spec.range.max === null ? `${fmtCount(spec.range.min)} or more` : `${fmtCount(spec.range.min)} to ${fmtCount(spec.range.max)}`;
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography component="label" htmlFor={id} sx={labelSx}>
                {spec.label}
            </Typography>
            <TextField
                id={id}
                type="number"
                size="small"
                fullWidth
                value={spec.get(draft)}
                disabled={disabled}
                onChange={(e) => onChange(spec.set(draft, e.target.value))}
                error={Boolean(error)}
                helperText={error ?? `${spec.hint} (${range})`}
                sx={{ ...inputSx, '& .MuiFormHelperText-root': { mx: 0, mt: 0.75, ...(error ? {} : hintSx) } }}
                slotProps={{
                    htmlInput: { min: spec.range.min, ...(spec.range.max !== null ? { max: spec.range.max } : {}), step: 1, inputMode: 'numeric' },
                    input: { endAdornment: <InputAdornment position="end">{spec.unit}</InputAdornment> },
                }}
            />
        </Box>
    );
}

/** One rule: its switch, what it watches, and its numbers (greyed while the rule is off). */
function RuleSection({
    title,
    description,
    enabled,
    disabled,
    onToggle,
    children,
}: {
    title: string;
    description: string;
    enabled: boolean;
    disabled: boolean;
    onToggle: (enabled: boolean) => void;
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
                    control={<Switch size="small" checked={enabled} disabled={disabled} onChange={(e) => onToggle(e.target.checked)} slotProps={{ input: { 'aria-label': `${title} alert` } }} />}
                    label={enabled ? 'On' : 'Off'}
                    labelPlacement="start"
                    sx={{ m: 0, minHeight: 40, gap: 0.5, flexShrink: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--crm-slate-700)' } }}
                />
            </Box>
            {children && (
                <Box sx={{ px: 2, pt: 1.5, pb: 2, display: 'grid', columnGap: 2.5, rowGap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' }, opacity: enabled ? 1 : 0.6 }}>
                    {children}
                </Box>
            )}
        </Box>
    );
}

/**
 * Alert rules (SEC-12): which security alerts are raised and when, from the Audit Log's Alerts tab. One company setting
 * (`security.alertRules`, versioned: a save after another admin's answers 409).
 */
export function AlertRulesDialog({ open, onClose, notify }: { open: boolean; onClose: () => void; notify: Notify }) {
    const { query, save } = useAdminSetting<AlertRules>(ALERT_RULES_SETTING_KEY);
    const [draft, setDraft] = useState<Draft | null>(null);
    const [serverErrors, setServerErrors] = useState<Errors>({});
    const [conflict, setConflict] = useState(false);

    // A fresh copy each time the dialog opens or the saved rules change.
    const [syncedFrom, setSyncedFrom] = useState<{ dto: AdminSettingDto<AlertRules> | undefined; open: boolean }>({ dto: undefined, open: false });
    if (query.data && (query.data !== syncedFrom.dto || open !== syncedFrom.open)) {
        setSyncedFrom({ dto: query.data, open });
        setDraft(draftFrom(query.data.value));
        setServerErrors({});
        setConflict(false);
    }

    const saved = query.data ? draftFrom(query.data.value) : null;
    const dirty = Boolean(draft && saved && !sameDraft(draft, saved));
    const pending = save.isPending;
    const local = draft ? draftIssues(draft) : {};
    const errors: Errors = { ...Object.fromEntries(Object.entries(local).filter(([k]) => dirty || serverErrors[k])), ...serverErrors };
    const canSave = dirty && Object.keys(local).length === 0 && !pending;

    const close = () => {
        if (pending) return;
        if (dirty && !window.confirm('You have unsaved alert rule changes. Close and lose them?')) return;
        onClose();
    };
    const edit = (next: Draft) => {
        setDraft(next);
        setServerErrors({});
    };
    const onSave = async () => {
        if (!draft) return;
        try {
            await save.mutateAsync(rulesFrom(draft));
            notify('Alert rules saved.');
            onClose();
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setServerErrors(errorsOf(err));
            notify(errorMessage(err, 'Could not save the alert rules.'), 'error');
        }
    };

    const setting = query.data;
    const changedBy = setting?.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const changedAt = fmtInstant(setting?.updatedAt);
    const field = (key: keyof typeof NUMBERS) => draft && <NumberField spec={NUMBERS[key]} draft={draft} errors={errors} disabled={pending} onChange={edit} />;

    return (
        <Dialog open={open} onClose={close} fullWidth maxWidth="sm" aria-labelledby="alert-rules-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="alert-rules-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5 }}>
                Alert rules
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '4px !important', pb: 2.5 }}>
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 }}>
                    When a rule matches, every admin of the Monitoring area gets a bell notification (and an email when turned on below), and the alert is listed
                    here. {setting && !setting.isDefault ? `Last changed${changedBy ? ` by ${changedBy}` : ''}${changedAt ? ` on ${changedAt}` : ''}.` : ''}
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
                        Someone else changed the alert rules while you were editing. Reload to see their version (your changes here are dropped).
                    </Alert>
                )}

                {query.isPending ? (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }} aria-busy="true">
                        {[0, 1, 2, 3].map((i) => (
                            <Skeleton key={i} variant="rounded" height={90} sx={{ borderRadius: '10px' }} />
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
                        {errorMessage(query.error, 'Could not load the alert rules.')}
                    </Alert>
                ) : (
                    <>
                        <RuleSection
                            title="Failed sign-ins"
                            description="Wrong passwords, locked accounts and unknown usernames from one IP address."
                            enabled={draft.failedSignIns.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, failedSignIns: { ...draft.failedSignIns, enabled } })}
                        >
                            {field('signInThreshold')}
                            {field('signInWindow')}
                        </RuleSection>
                        <RuleSection
                            title="Many deletes"
                            description="Records deleted by one user, from lists, Mass Update or anywhere else."
                            enabled={draft.deletes.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, deletes: { ...draft.deletes, enabled } })}
                        >
                            {field('deleteThreshold')}
                            {field('deleteWindow')}
                        </RuleSection>
                        <RuleSection
                            title="Large export"
                            description="One export from a list screen or from the Audit Log."
                            enabled={draft.largeExport.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, largeExport: { ...draft.largeExport, enabled } })}
                        >
                            {field('exportRows')}
                        </RuleSection>
                        <RuleSection
                            title="Many records opened"
                            description="One user opens far more records in a day than they usually do, one by one, without exporting them."
                            enabled={draft.recordsOpened.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, recordsOpened: { ...draft.recordsOpened, enabled } })}
                        >
                            {field('recordsOpened')}
                            {field('timesUsual')}
                        </RuleSection>
                        <RuleSection
                            title="Sign-in from a new device"
                            description="A browser and an IP address the user hasn’t signed in from before. The user is told about every new browser, whatever is set here."
                            enabled={draft.newDevice.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, newDevice: { enabled } })}
                        />
                        <RuleSection
                            title="Admin access granted"
                            description="Someone gains admin areas or full admin: a role change, a new, bulk-added or reactivated user, a role edit, or a deleted role whose people moved. Critical."
                            enabled={draft.adminGranted.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, adminGranted: { enabled } })}
                        />
                        <RuleSection
                            title="Virus found"
                            description="The virus scanner finds a virus in an upload (the upload is refused) or in a stored file (its downloads are blocked). Critical."
                            enabled={draft.virusFound.enabled}
                            disabled={pending}
                            onToggle={(enabled) => edit({ ...draft, virusFound: { enabled } })}
                        />

                        <Box
                            sx={{
                                display: 'grid',
                                columnGap: 2.5,
                                rowGap: 2.5,
                                gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' },
                                alignItems: 'start',
                                flexShrink: 0,
                                pt: 2,
                                borderTop: '1px solid var(--mui-palette-border-light)',
                            }}
                        >
                            {field('cooldown')}
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={labelSx}>Email</Typography>
                                <FormControlLabel
                                    control={<Switch size="small" checked={draft.emailAdmins} disabled={pending} onChange={(e) => edit({ ...draft, emailAdmins: e.target.checked })} />}
                                    label="Email the Monitoring admins too"
                                    sx={{ m: 0, minHeight: 40, gap: 1, '& .MuiFormControlLabel-label': { fontSize: '0.82rem', color: 'var(--crm-slate-900)' } }}
                                />
                                <Typography sx={{ ...hintSx, mt: 0.75 }}>The bell always gets the alert. Emails go out even past the daily email limit.</Typography>
                            </Box>
                        </Box>
                    </>
                )}
            </DialogContent>
            <DialogActions sx={{ px: 3, pt: 2, pb: 2.5, gap: 1, flexWrap: 'wrap', borderTop: '1px solid var(--mui-palette-border-light)' }}>
                <Button variant="outlined" onClick={close} disabled={pending} sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void onSave()} disabled={!canSave} sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    {pending ? 'Saving…' : 'Save rules'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
