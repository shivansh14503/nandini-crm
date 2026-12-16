'use client';

import React, { useEffect, useState } from 'react';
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
    InputAdornment,
    Skeleton,
    TextField,
    Typography,
} from '@mui/material';
import PasswordOutlinedIcon from '@mui/icons-material/PasswordOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { AppToast } from '@/components/common/AppToast';
import { PasswordRulesChecklist } from '@/components/common/PasswordRulesChecklist';
import { PasswordInput } from '@/components/profile/ChangePasswordCard';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { PASSWORD_POLICY_QUERY_KEY } from '@/hooks/queries/usePasswordPolicy';
import { ApiClientError } from '@/services/apiClient';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { fmtInstant } from '@/utils/formats';
import { PASSWORD_POLICY_LIMITS as L, publicPasswordPolicy, type PasswordPolicy } from '@/utils/passwordPolicy';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** The company setting this page edits (backend auth/passwordPolicy.ts). */
const SETTING_KEY = 'security.passwordPolicy';
const LEAVE_MESSAGE = 'You have unsaved password policy changes. Leave this page and lose them?';

/** The number fields, as typed (strings, so a field can be cleared while typing). */
const NUMBER_FIELDS = {
    minLength: { label: 'Minimum length', unit: 'characters', range: L.minLength },
    historyCount: { label: 'Remembered passwords', unit: 'passwords', range: L.historyCount },
    expiryDays: { label: 'Password expiry', unit: 'days', range: L.expiryDays },
    'lockout.maxAttempts': { label: 'Wrong passwords before locking', unit: 'tries', range: L.maxAttempts },
    'lockout.windowMinutes': { label: 'Counting window', unit: 'minutes', range: L.windowMinutes },
    'lockout.lockMinutes': { label: 'Lock length', unit: 'minutes', range: L.lockMinutes },
} as const;
type NumberField = keyof typeof NUMBER_FIELDS;

const CHECKS = [
    { key: 'requireLetter', label: 'At least one letter' },
    { key: 'requireUppercase', label: 'At least one capital letter' },
    { key: 'requireLowercase', label: 'At least one small letter' },
    { key: 'requireDigit', label: 'At least one number' },
    { key: 'requireSymbol', label: 'At least one symbol (such as @ # $ !)' },
    { key: 'blockUsername', label: 'Not the username' },
] as const;
type CheckKey = (typeof CHECKS)[number]['key'];

type Draft = Record<CheckKey, boolean> & Record<NumberField, string>;
type FieldErrors = Partial<Record<NumberField, string>>;

const draftFrom = (p: PasswordPolicy): Draft => ({
    requireLetter: p.requireLetter,
    requireUppercase: p.requireUppercase,
    requireLowercase: p.requireLowercase,
    requireDigit: p.requireDigit,
    requireSymbol: p.requireSymbol,
    blockUsername: p.blockUsername,
    minLength: String(p.minLength),
    historyCount: String(p.historyCount),
    expiryDays: String(p.expiryDays),
    'lockout.maxAttempts': String(p.lockout.maxAttempts),
    'lockout.windowMinutes': String(p.lockout.windowMinutes),
    'lockout.lockMinutes': String(p.lockout.lockMinutes),
});

const sameDraft = (a: Draft, b: Draft) => (Object.keys(a) as (keyof Draft)[]).every((k) => a[k] === b[k]);

/** The message for a number field outside its range, as the API words it; null when it is fine. */
function numberIssue(field: NumberField, raw: string): string | null {
    const { label, range } = NUMBER_FIELDS[field];
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return `${label} must be a number.`;
    if (!Number.isInteger(n)) return `${label} must be a whole number.`;
    if (n < range.min) return `${label} must be at least ${range.min}.`;
    if (n > range.max) return `${label} can be at most ${range.max}.`;
    return null;
}

function draftIssues(draft: Draft): FieldErrors {
    const out: FieldErrors = {};
    for (const field of Object.keys(NUMBER_FIELDS) as NumberField[]) {
        const issue = numberIssue(field, draft[field]);
        if (issue) out[field] = issue;
    }
    return out;
}

/** A valid draft as the setting's value. */
const policyFrom = (d: Draft): PasswordPolicy => ({
    minLength: Number(d.minLength),
    requireLetter: d.requireLetter,
    requireDigit: d.requireDigit,
    requireUppercase: d.requireUppercase,
    requireLowercase: d.requireLowercase,
    requireSymbol: d.requireSymbol,
    blockUsername: d.blockUsername,
    historyCount: Number(d.historyCount),
    expiryDays: Number(d.expiryDays),
    lockout: { maxAttempts: Number(d['lockout.maxAttempts']), windowMinutes: Number(d['lockout.windowMinutes']), lockMinutes: Number(d['lockout.lockMinutes']) },
});

/** The server's per-field messages (400 VALIDATION_ERROR, paths like `value.lockout.maxAttempts`). */
function fieldErrorsOf(err: unknown): FieldErrors {
    if (!(err instanceof ApiClientError)) return {};
    const out: FieldErrors = {};
    for (const e of err.details?.errors ?? []) {
        const path = (e.path ?? []).filter((p) => p !== 'value').join('.');
        if (path in NUMBER_FIELDS && e.message) out[path as NumberField] = e.message;
    }
    return out;
}

const isConflict = (err: unknown) => err instanceof ApiClientError && (err.status === 409 || err.details?.code === 'SETTING_VERSION_CONFLICT');

const buttonSize = { minHeight: 40 } as const;
const hintSx = { fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45 } as const;
const checkLabelSx = { m: 0, minHeight: 40, '& .MuiFormControlLabel-label': { fontSize: '0.85rem', color: 'var(--crm-slate-900)' } } as const;

const resetButtonSx = {
    ...secondaryButtonSx,
    ...buttonSize,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

const dangerButtonSx = {
    ...primaryButtonSx,
    ...buttonSize,
    color: '#ffffff',
    background: 'var(--crm-fill-red-700)',
    '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' },
    '&.Mui-disabled': { background: 'var(--mui-palette-background-hover)', color: 'var(--mui-palette-text-muted)' },
} as const;

function Section({ id, title, subtitle, children }: { id: string; title: string; subtitle: string; children: React.ReactNode }) {
    return (
        <Box component="section" aria-labelledby={id} sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0, scrollMarginTop: 16 }}>
            <Box sx={panelHeaderSx}>
                <Typography id={id} component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                    {title}
                </Typography>
                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>{subtitle}</Typography>
            </Box>
            <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>{children}</Box>
        </Box>
    );
}

const fieldGridSx = { display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } } as const;

function NumberInput({
    field,
    draft,
    error,
    hint,
    disabled,
    onChange,
}: {
    field: NumberField;
    draft: Draft;
    error?: string;
    hint: string;
    disabled: boolean;
    onChange: (field: NumberField, value: string) => void;
}) {
    const { label, unit, range } = NUMBER_FIELDS[field];
    const id = `password-policy-${field.replace('.', '-')}`;
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography component="label" htmlFor={id} sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5, display: 'block' }}>
                {label}
            </Typography>
            <TextField
                id={id}
                type="number"
                size="small"
                fullWidth
                value={draft[field]}
                disabled={disabled}
                onChange={(e) => onChange(field, e.target.value)}
                error={Boolean(error)}
                helperText={error ?? `${hint} (${range.min} to ${range.max})`}
                sx={{ ...inputSx, '& .MuiFormHelperText-root': { mx: 0, ...(error ? {} : hintSx) } }}
                slotProps={{
                    htmlInput: { min: range.min, max: range.max, step: 1, inputMode: 'numeric' },
                    input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> },
                }}
            />
        </Box>
    );
}

function ResetDialog({ open, pending, onClose, onConfirm }: { open: boolean; pending: boolean; onClose: () => void; onConfirm: () => void }) {
    return (
        <Dialog open={open} onClose={pending ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="password-policy-reset-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="password-policy-reset-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                Go back to the built-in rules?
            </DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                    New passwords need 8 characters with a letter and a number, and can&apos;t be the username. Passwords stop expiring, old ones
                    aren&apos;t checked, and 5 wrong passwords in 15 minutes lock an account for 15 minutes.
                </Typography>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={pending} sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={onConfirm} disabled={pending} sx={{ ...dangerButtonSx, flex: { xs: 1, sm: 'none' } }}>
                    {pending ? 'Resetting…' : 'Reset'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

function LoadingState() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }} aria-busy="true">
            <Skeleton variant="rounded" height={84} sx={{ borderRadius: '12px' }} />
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: '1fr', md: 'minmax(0, 1fr) minmax(0, 340px)' } }}>
                <Skeleton variant="rounded" height={420} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={260} sx={{ borderRadius: '12px' }} />
            </Box>
        </Box>
    );
}

/**
 * Admin › Password & Sign-in (admin plan SEC-01): what a new password must contain, how many old ones it can't repeat,
 * when passwords expire, and how many wrong passwords lock an account. One company setting (versioned: a save after
 * another admin's answers 409), with a live preview of the checklist people see under a password field.
 */
export function PasswordPolicyView() {
    const queryClient = useQueryClient();
    const { query, save, reset } = useAdminSetting<PasswordPolicy>(SETTING_KEY);
    useMasterData();
    const [draft, setDraft] = useState<Draft | null>(null);
    const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
    const [conflict, setConflict] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);
    const [sample, setSample] = useState('');
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });

    // Take the server copy on first load and after every save / reset ("adjust state while rendering").
    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<PasswordPolicy> | undefined>(undefined);
    if (query.data && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft(draftFrom(query.data.value));
        setFieldErrors({});
        setConflict(false);
    }

    const saved = query.data ? draftFrom(query.data.value) : null;
    const dirty = Boolean(draft && saved && !sameDraft(draft, saved));
    const pending = save.isPending || reset.isPending;
    useLeaveGuard(dirty, LEAVE_MESSAGE);

    // Admin search links to a section (#password-policy-lockout): the sections exist only once the policy has loaded,
    // after the browser's own jump to the anchor, so scroll there then (and when the anchor changes on this page).
    const loaded = Boolean(draft);
    useEffect(() => {
        if (!loaded) return;
        const scrollToHash = () => {
            const id = decodeURIComponent(window.location.hash.slice(1));
            if (id) document.getElementById(id)?.closest('section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        };
        scrollToHash();
        window.addEventListener('hashchange', scrollToHash);
        return () => window.removeEventListener('hashchange', scrollToHash);
    }, [loaded]);

    if (query.isPending || (!draft && !query.isError)) return <LoadingState />;
    if (!draft || !query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()} disabled={query.isFetching}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load the password policy.')}
            </Alert>
        );
    }

    const setting = query.data;
    const localIssues = draftIssues(draft);
    const valid = Object.keys(localIssues).length === 0;
    const canSave = dirty && valid && !pending;
    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const changedAt = fmtInstant(setting.updatedAt);
    // The preview follows the draft; an out-of-range length previews as the nearest allowed one.
    const previewLength = Math.min(L.minLength.max, Math.max(L.minLength.min, Math.trunc(Number(draft.minLength)) || L.minLength.min));
    const previewPolicy = publicPasswordPolicy({
        ...policyFrom(draft),
        minLength: previewLength,
        historyCount: localIssues.historyCount ? 0 : Number(draft.historyCount),
    });

    const setNumber = (field: NumberField, value: string) => {
        setDraft((d) => (d ? { ...d, [field]: value } : d));
        setFieldErrors((e) => (e[field] ? { ...e, [field]: undefined } : e));
    };
    const setCheck = (key: CheckKey, value: boolean) => setDraft((d) => (d ? { ...d, [key]: value } : d));
    const errorOf = (field: NumberField) => fieldErrors[field] ?? (draft[field] !== saved?.[field] ? localIssues[field] : undefined);

    const afterWrite = (message: string) => {
        void queryClient.invalidateQueries({ queryKey: PASSWORD_POLICY_QUERY_KEY });
        setToast({ open: true, message, severity: 'success' });
    };

    const onSave = async () => {
        setFieldErrors({});
        try {
            await save.mutateAsync(policyFrom(draft));
            afterWrite('Password policy saved. It applies to the next password set and the next sign-in.');
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setFieldErrors(fieldErrorsOf(err));
            setToast({ open: true, message: errorMessage(err, 'Could not save the password policy.'), severity: 'error' });
        }
    };

    const onReset = async () => {
        try {
            await reset.mutateAsync();
            setConfirmReset(false);
            afterWrite('Back to the built-in password rules.');
        } catch (err) {
            setConfirmReset(false);
            if (isConflict(err)) setConflict(true);
            setToast({ open: true, message: errorMessage(err, 'Could not reset the password policy.'), severity: 'error' });
        }
    };

    const expiryDays = Number(draft.expiryDays);
    const historyCount = Number(draft.historyCount);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {/* Header */}
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                    }}
                >
                    <PasswordOutlinedIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Password &amp; Sign-in
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        What a new password must contain, how often it changes, and when wrong passwords lock an account.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, width: { xs: '100%', sm: 'auto' } }}>
                    <Button
                        variant="outlined"
                        sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}
                        disabled={!dirty || pending}
                        onClick={() => {
                            if (saved) setDraft(saved);
                            setFieldErrors({});
                        }}
                    >
                        Cancel
                    </Button>
                    <Button variant="contained" sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }} disabled={!canSave} onClick={onSave}>
                        {save.isPending ? 'Saving…' : 'Save changes'}
                    </Button>
                </Box>
            </Box>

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
                    Someone else changed the password policy while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}

            {query.isError && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Could not refresh the password policy. Showing the last loaded one.
                </Alert>
            )}

            {setting.isDefault ? (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Using the CRM&apos;s built-in rules. Change anything below and save to set your company&apos;s own.
                </Alert>
            ) : (
                <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    Last changed{changedBy ? ` by ${changedBy}` : ''}
                    {changedAt ? ` on ${changedAt}` : ''}.
                </Alert>
            )}

            <Box sx={{ display: 'grid', gap: 2, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 340px)' } }}>
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                    <Section id="password-policy-rules" title="New passwords" subtitle="Checked whenever someone sets or changes a password.">
                        <Box sx={{ maxWidth: { sm: 320 } }}>
                            <NumberInput field="minLength" draft={draft} error={errorOf('minLength')} hint="Shortest password allowed" disabled={pending} onChange={setNumber} />
                        </Box>
                        <Box>
                            <Typography sx={{ fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-slate-700)', mb: 0.5 }}>A password must have</Typography>
                            <Box sx={{ display: 'grid', columnGap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))' } }}>
                                {CHECKS.map((c) => (
                                    <FormControlLabel
                                        key={c.key}
                                        sx={checkLabelSx}
                                        disabled={pending}
                                        control={<Checkbox checked={draft[c.key]} onChange={(e) => setCheck(c.key, e.target.checked)} size="small" />}
                                        label={c.label}
                                    />
                                ))}
                            </Box>
                            <Typography sx={{ ...hintSx, mt: 0.5 }}>
                                Letters, capitals and symbols in any language count (É is a capital, ₹ is a symbol). Passwords already set keep working; the
                                rules apply to the next one.
                            </Typography>
                        </Box>
                    </Section>

                    <Section id="password-policy-history" title="Old passwords and expiry" subtitle="Stops people going back to an old password, and asks for a new one now and then.">
                        <Box sx={fieldGridSx}>
                            <NumberInput
                                field="historyCount"
                                draft={draft}
                                error={errorOf('historyCount')}
                                hint="A new password can't be any of this many old ones; 0 checks only the current one"
                                disabled={pending}
                                onChange={setNumber}
                            />
                            <NumberInput field="expiryDays" draft={draft} error={errorOf('expiryDays')} hint="0 means passwords never expire" disabled={pending} onChange={setNumber} />
                        </Box>
                        <Typography sx={hintSx}>
                            {Number.isFinite(expiryDays) && expiryDays > 0
                                ? `After ${expiryDays} day${expiryDays === 1 ? '' : 's'}, the next sign-in with the right password asks for a new one before opening the CRM. Days count from the last change (or from when the account was created).`
                                : 'Passwords never expire.'}{' '}
                            {Number.isFinite(historyCount) && historyCount > 0
                                ? 'Only passwords changed from now on are remembered (as secure hashes, never as text).'
                                : ''}
                        </Typography>
                    </Section>

                    <Section id="password-policy-lockout" title="Locking after wrong passwords" subtitle="Stops someone from guessing a password.">
                        <Box sx={fieldGridSx}>
                            <NumberInput field="lockout.maxAttempts" draft={draft} error={errorOf('lockout.maxAttempts')} hint="Wrong passwords in a row" disabled={pending} onChange={setNumber} />
                            <NumberInput
                                field="lockout.windowMinutes"
                                draft={draft}
                                error={errorOf('lockout.windowMinutes')}
                                hint="A run older than this starts again"
                                disabled={pending}
                                onChange={setNumber}
                            />
                            <NumberInput field="lockout.lockMinutes" draft={draft} error={errorOf('lockout.lockMinutes')} hint="How long the lock lasts" disabled={pending} onChange={setNumber} />
                        </Box>
                        <Typography sx={hintSx}>
                            A locked account can&apos;t sign in, even with the right password, until the lock ends or an admin unlocks it in Admin › Users.
                            Setting a new password from an emailed link also ends it.
                        </Typography>
                    </Section>

                    {!setting.isDefault && (
                        <Box sx={{ ...surfaceSx, px: 2, py: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                            <Typography sx={{ flex: 1, minWidth: 200, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                                Go back to the rules the CRM had before a policy was saved.
                            </Typography>
                            <Button variant="outlined" sx={resetButtonSx} disabled={pending} onClick={() => setConfirmReset(true)}>
                                Reset to built-in rules
                            </Button>
                        </Box>
                    )}
                </Box>

                {/* Preview */}
                <Box component="aside" aria-labelledby="password-policy-preview" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0, position: { md: 'sticky' }, top: { md: 16 } }}>
                    <Box sx={panelHeaderSx}>
                        <Typography id="password-policy-preview" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                            What people see
                        </Typography>
                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>The checklist under a new password, with your changes.</Typography>
                    </Box>
                    <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        <PasswordInput label="Try a password" value={sample} onChange={setSample} autoComplete="off" describedBy="password-policy-preview-list" />
                        <PasswordRulesChecklist id="password-policy-preview-list" password={sample} context={{ username: 'asha.k' }} policy={previewPolicy} audience="link" showStrength />
                        <Typography sx={hintSx}>The preview uses the username asha.k. Nothing typed here is saved or sent.</Typography>
                    </Box>
                </Box>
            </Box>

            <ResetDialog open={confirmReset} pending={reset.isPending} onClose={() => setConfirmReset(false)} onConfirm={onReset} />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
