'use client';

import React, { useEffect, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    InputAdornment,
    MenuItem,
    Radio,
    RadioGroup,
    Skeleton,
    TextField,
    Typography,
} from '@mui/material';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useLeaveGuard } from '@/components/settings/useLeaveGuard';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useRoles } from '@/hooks/queries/useRoles';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { AT_LIMIT_ACTIONS, AT_LIMIT_LABELS, SESSION_RULE_LIMITS as L, type AtLimitAction, type SessionPolicy, type SessionRules } from '@/lib/auth-rules/sessionRules';
import { ApiClientError } from '@/services/apiClient';
import { findCrmUser } from '@/services/masterData.store';
import type { AdminSettingDto } from '@/types/adminSettings.types';
import { fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

type Notify = (message: string, severity?: 'success' | 'error') => void;

const SETTING_KEY = 'security.sessionPolicy';
const LEAVE_MESSAGE = 'You have unsaved session rule changes. Leave this page and lose them?';

const NUMBER_FIELDS = {
    maxSessions: { label: 'Sessions at once', unit: 'sessions', range: L.maxSessions, hint: '0 means no limit' },
    idleMinutes: { label: 'Idle timeout', unit: 'minutes', range: L.idleMinutes, hint: '0 means never' },
    longestSessionHours: { label: 'Longest session', unit: 'hours', range: L.longestSessionHours, hint: 'Sign in again after this, however active' },
} as const;
type NumberField = keyof typeof NUMBER_FIELDS;

/** One set of rules as typed (numbers as text so a field can be cleared while typing). */
type RulesDraft = Record<NumberField, string> & { atLimit: AtLimitAction };
/** `everyone`, and role id → that role's own rules (absent = follows everyone). */
interface Draft {
    everyone: RulesDraft;
    roles: Record<string, RulesDraft>;
}
/** Errors by `everyone.<field>` / `roles.<id>.<field>`. */
type Errors = Record<string, string>;

const rulesDraft = (r: SessionRules): RulesDraft => ({
    maxSessions: String(r.maxSessions),
    atLimit: r.atLimit,
    idleMinutes: String(r.idleMinutes),
    longestSessionHours: String(r.longestSessionHours),
});
const draftFrom = (p: SessionPolicy): Draft => ({
    everyone: rulesDraft(p.everyone),
    roles: Object.fromEntries(Object.entries(p.roles).map(([id, r]) => [id, rulesDraft(r)])),
});
const rulesFrom = (d: RulesDraft): SessionRules => ({
    maxSessions: Number(d.maxSessions),
    atLimit: d.atLimit,
    idleMinutes: Number(d.idleMinutes),
    longestSessionHours: Number(d.longestSessionHours),
});
const policyFrom = (d: Draft): SessionPolicy => ({
    everyone: rulesFrom(d.everyone),
    roles: Object.fromEntries(Object.entries(d.roles).map(([id, r]) => [id, rulesFrom(r)])),
});
const sameDraft = (a: Draft, b: Draft) => JSON.stringify(policyFromLoose(a)) === JSON.stringify(policyFromLoose(b));
/** For comparing drafts: keys sorted, numbers kept as typed. */
const policyFromLoose = (d: Draft) => ({ everyone: d.everyone, roles: Object.keys(d.roles).sort().map((k) => [k, d.roles[k]]) });

function numberIssue(field: NumberField, raw: string): string | null {
    const { label, range } = NUMBER_FIELDS[field];
    const n = Number(raw);
    if (raw.trim() === '' || !Number.isFinite(n)) return `${label} must be a number.`;
    if (!Number.isInteger(n)) return `${label} must be a whole number.`;
    if (n < range.min) return `${label} must be at least ${range.min}.`;
    if (n > range.max) return `${label} can be at most ${range.max}.`;
    return null;
}

function draftIssues(d: Draft): Errors {
    const out: Errors = {};
    const check = (prefix: string, r: RulesDraft) => {
        for (const f of Object.keys(NUMBER_FIELDS) as NumberField[]) {
            const issue = numberIssue(f, r[f]);
            if (issue) out[`${prefix}.${f}`] = issue;
        }
    };
    check('everyone', d.everyone);
    for (const [id, r] of Object.entries(d.roles)) check(`roles.${id}`, r);
    return out;
}

/** The API's per-field messages (paths `value.everyone.maxSessions`, `value.roles.3.idleMinutes`). */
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

/** The four inputs of one set of rules. */
function RulesFields({
    prefix,
    rules,
    errors,
    disabled,
    onChange,
}: {
    prefix: string;
    rules: RulesDraft;
    errors: Errors;
    disabled: boolean;
    onChange: (next: RulesDraft) => void;
}) {
    const idBase = `session-rules-${prefix.replace(/\./g, '-')}`;
    const limited = Number(rules.maxSessions) > 0;
    const number = (field: NumberField) => {
        const { label, unit, range, hint } = NUMBER_FIELDS[field];
        const error = errors[`${prefix}.${field}`];
        return (
            <Box sx={{ minWidth: 0 }}>
                <Typography component="label" htmlFor={`${idBase}-${field}`} sx={labelSx}>
                    {label}
                </Typography>
                <TextField
                    id={`${idBase}-${field}`}
                    type="number"
                    size="small"
                    fullWidth
                    value={rules[field]}
                    disabled={disabled}
                    onChange={(e) => onChange({ ...rules, [field]: e.target.value })}
                    error={Boolean(error)}
                    helperText={error ?? `${hint} (${range.min} to ${range.max})`}
                    sx={{ ...inputSx, '& .MuiFormHelperText-root': { mx: 0, ...(error ? {} : hintSx) } }}
                    slotProps={{ htmlInput: { min: range.min, max: range.max, step: 1, inputMode: 'numeric' }, input: { endAdornment: <InputAdornment position="end">{unit}</InputAdornment> } }}
                />
            </Box>
        );
    };
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } }}>
                {number('maxSessions')}
                {number('idleMinutes')}
                {number('longestSessionHours')}
            </Box>
            <Box>
                <Typography id={`${idBase}-atLimit`} sx={labelSx}>
                    When someone signs in at the limit
                </Typography>
                <RadioGroup row aria-labelledby={`${idBase}-atLimit`} value={rules.atLimit} onChange={(e) => onChange({ ...rules, atLimit: e.target.value as AtLimitAction })} sx={{ flexWrap: 'wrap' }}>
                    {AT_LIMIT_ACTIONS.map((a) => (
                        <FormControlLabel
                            key={a}
                            value={a}
                            disabled={disabled || !limited}
                            control={<Radio size="small" />}
                            label={AT_LIMIT_LABELS[a]}
                            sx={{ mr: 3, minHeight: 40, '& .MuiFormControlLabel-label': { fontSize: '0.85rem', color: 'var(--crm-slate-900)' } }}
                        />
                    ))}
                </RadioGroup>
                <Typography sx={hintSx}>
                    {!limited
                        ? 'No limit: people can be signed in on any number of devices.'
                        : rules.atLimit === 'signOutOldest'
                          ? 'The newest sign-in wins: the oldest session ends (it sees “Your session has ended”).'
                          : 'The new sign-in is refused with a message to sign out on another device first.'}
                </Typography>
            </Box>
        </Box>
    );
}

function ResetDialog({ open, pending, onClose, onConfirm }: { open: boolean; pending: boolean; onClose: () => void; onConfirm: () => void }) {
    return (
        <Dialog open={open} onClose={pending ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="session-rules-reset-title" slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle id="session-rules-reset-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>
                Go back to the built-in session rules?
            </DialogTitle>
            <DialogContent>
                <Typography sx={{ fontSize: '0.85rem', color: 'var(--crm-slate-700)', lineHeight: 1.55 }}>
                    No limit on sessions, no idle timeout, and sessions last as long as the server&apos;s default. Every role follows them.
                </Typography>
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={pending} sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}>
                    Cancel
                </Button>
                <Button
                    variant="contained"
                    onClick={onConfirm}
                    disabled={pending}
                    sx={{ ...primaryButtonSx, ...buttonSize, color: '#ffffff', background: 'var(--crm-fill-red-700)', '&:hover': { background: 'var(--crm-fill-red-800)', boxShadow: 'none' }, flex: { xs: 1, sm: 'none' } }}
                >
                    {pending ? 'Resetting…' : 'Reset'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}

/**
 * Admin › Sessions › Session rules (SEC-02): how many sessions at once, what happens at the limit, idle timeout and
 * longest session, for everyone and per role. One company setting (versioned: a save after another admin's answers
 * 409). Rules apply from each person's next sign-in.
 */
export function SessionRulesEditor({ notify, onDirtyChange }: { notify: Notify; onDirtyChange?: (dirty: boolean) => void }) {
    const { query, save, reset } = useAdminSetting<SessionPolicy>(SETTING_KEY);
    const roles = useRoles();
    useMasterData();
    const [draft, setDraft] = useState<Draft | null>(null);
    const [serverErrors, setServerErrors] = useState<Errors>({});
    const [conflict, setConflict] = useState(false);
    const [confirmReset, setConfirmReset] = useState(false);

    const [syncedFrom, setSyncedFrom] = useState<AdminSettingDto<SessionPolicy> | undefined>(undefined);
    if (query.data && query.data !== syncedFrom) {
        setSyncedFrom(query.data);
        setDraft(draftFrom(query.data.value));
        setServerErrors({});
        setConflict(false);
    }

    const saved = query.data ? draftFrom(query.data.value) : null;
    const dirty = Boolean(draft && saved && !sameDraft(draft, saved));
    const pending = save.isPending || reset.isPending;
    useLeaveGuard(dirty, LEAVE_MESSAGE);
    useEffect(() => onDirtyChange?.(dirty), [dirty, onDirtyChange]);
    // Leaving the tab throws the draft away: the tab's unsaved mark goes with it.
    useEffect(() => () => onDirtyChange?.(false), [onDirtyChange]);

    if (query.isPending || roles.isPending || (!draft && !query.isError)) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy="true">
                <Skeleton variant="rounded" height={220} sx={{ borderRadius: '12px' }} />
                <Skeleton variant="rounded" height={300} sx={{ borderRadius: '12px' }} />
            </Box>
        );
    }
    if (!draft || !query.data) {
        return (
            <Alert
                severity="error"
                sx={{ borderRadius: '10px', alignItems: 'center' }}
                action={
                    <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void query.refetch()}>
                        Try again
                    </Button>
                }
            >
                {errorMessage(query.error, 'Could not load the session rules.')}
            </Alert>
        );
    }

    const setting = query.data;
    const local = draftIssues(draft);
    const errors: Errors = { ...Object.fromEntries(Object.entries(local).filter(([k]) => dirty || serverErrors[k])), ...serverErrors };
    // Without the role list the role rows can't be shown or checked, so nothing is saved until it loads (a failed
    // refresh keeps the list it had).
    const rolesLoaded = roles.data !== undefined;
    const canSave = dirty && rolesLoaded && Object.keys(local).length === 0 && !pending;
    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const changedAt = fmtInstant(setting.updatedAt);
    const roleList = [...(roles.data ?? [])].sort((a, b) => Number(b.isSystem) - Number(a.isSystem) || a.name.localeCompare(b.name));
    const knownIds = new Set(roleList.map((r) => String(r.id)));
    // Only a loaded role list can tell a deleted role: a failed load must not drop every role's rules.
    const orphanIds = rolesLoaded ? Object.keys(draft.roles).filter((id) => !knownIds.has(id)) : [];

    const edit = (next: Draft) => {
        setDraft(next);
        setServerErrors({});
    };
    const setEveryone = (r: RulesDraft) => edit({ ...draft, everyone: r });
    const setRole = (id: string, r: RulesDraft | null) => {
        const nextRoles = { ...draft.roles };
        if (r) nextRoles[id] = r;
        else delete nextRoles[id];
        edit({ ...draft, roles: nextRoles });
    };

    const onSave = async () => {
        try {
            // Rules for roles that no longer exist are dropped on save.
            const policy = policyFrom(draft);
            for (const id of orphanIds) delete policy.roles[id];
            await save.mutateAsync(policy);
            notify('Session rules saved. They apply from each person’s next sign-in.');
        } catch (err) {
            if (isConflict(err)) setConflict(true);
            setServerErrors(errorsOf(err));
            notify(errorMessage(err, 'Could not save the session rules.'), 'error');
        }
    };
    const onReset = async () => {
        try {
            await reset.mutateAsync();
            setConfirmReset(false);
            notify('Back to the built-in session rules.');
        } catch (err) {
            setConfirmReset(false);
            if (isConflict(err)) setConflict(true);
            notify(errorMessage(err, 'Could not reset the session rules.'), 'error');
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                <Typography sx={{ flex: 1, minWidth: 220, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                    {setting.isDefault
                        ? 'Using the built-in rules: no limit, no idle timeout.'
                        : `Last changed${changedBy ? ` by ${changedBy}` : ''}${changedAt ? ` on ${changedAt}` : ''}.`}{' '}
                    New rules apply from each person&apos;s next sign-in; sessions already open keep theirs.
                </Typography>
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, width: { xs: '100%', sm: 'auto' } }}>
                    <Button
                        variant="outlined"
                        sx={{ ...secondaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }}
                        disabled={!dirty || pending}
                        onClick={() => {
                            if (saved) setDraft(saved);
                            setServerErrors({});
                        }}
                    >
                        Cancel
                    </Button>
                    <Button variant="contained" sx={{ ...primaryButtonSx, ...buttonSize, flex: { xs: 1, sm: 'none' } }} disabled={!canSave} onClick={() => void onSave()}>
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
                    Someone else changed the session rules while you were editing. Reload to see their version (your changes here are dropped).
                </Alert>
            )}

            <Box component="section" aria-labelledby="session-rules-everyone" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography id="session-rules-everyone" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        Everyone
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>Every role that doesn&apos;t have its own rules below.</Typography>
                </Box>
                <Box sx={{ p: 2 }}>
                    <RulesFields prefix="everyone" rules={draft.everyone} errors={errors} disabled={pending} onChange={setEveryone} />
                </Box>
            </Box>

            <Box component="section" aria-labelledby="session-rules-roles" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography id="session-rules-roles" component="h2" sx={{ ...sectionTitleCaseSx, fontWeight: 700, fontSize: '0.85rem', color: 'var(--crm-slate-900)' }}>
                        By role
                    </Typography>
                    <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Give a role its own rules, for example one session at a time for field staff, or a short idle timeout for admins.
                    </Typography>
                </Box>
                {roles.isError && !rolesLoaded && (
                    <Alert
                        severity="warning"
                        sx={{ m: 2, borderRadius: '10px', fontSize: '0.8rem', alignItems: 'center' }}
                        action={
                            <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, ...buttonSize }} onClick={() => void roles.refetch()}>
                                Try again
                            </Button>
                        }
                    >
                        Could not load the roles, so the rules can&apos;t be saved yet. Your changes are kept.
                    </Alert>
                )}
                <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                    {roleList.map((role) => {
                        const id = String(role.id);
                        const own = draft.roles[id];
                        return (
                            <Box component="li" key={id} sx={{ px: 2, py: 1.5, '& + &': { borderTop: '1px solid var(--mui-palette-border-light)' } }}>
                                <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                                    <Box sx={{ flex: 1, minWidth: 160 }}>
                                        <Typography sx={{ fontWeight: 600, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{role.name}</Typography>
                                        <Typography sx={hintSx}>
                                            {role.userCount} active user{role.userCount === 1 ? '' : 's'}
                                        </Typography>
                                    </Box>
                                    <TextField
                                        select
                                        size="small"
                                        value={own ? 'own' : 'everyone'}
                                        disabled={pending}
                                        onChange={(e) => setRole(id, e.target.value === 'own' ? { ...draft.everyone } : null)}
                                        sx={{ ...inputSx, width: { xs: '100%', sm: 220 } }}
                                        slotProps={{ htmlInput: { 'aria-label': `Session rules for ${role.name}` } }}
                                    >
                                        <MenuItem value="everyone" sx={{ fontSize: '0.85rem', minHeight: 40 }}>
                                            Same as everyone
                                        </MenuItem>
                                        <MenuItem value="own" sx={{ fontSize: '0.85rem', minHeight: 40 }}>
                                            Its own rules
                                        </MenuItem>
                                    </TextField>
                                </Box>
                                {own && (
                                    <Box sx={{ mt: 1.5, p: 1.5, borderRadius: '10px', border: '1px solid var(--mui-palette-border-light)', backgroundColor: 'var(--mui-palette-background-subtle)' }}>
                                        <RulesFields prefix={`roles.${id}`} rules={own} errors={errors} disabled={pending} onChange={(r) => setRole(id, r)} />
                                    </Box>
                                )}
                            </Box>
                        );
                    })}
                </Box>
            </Box>

            {!setting.isDefault && (
                <Box sx={{ ...surfaceSx, px: 2, py: 1.5, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
                    <Typography sx={{ flex: 1, minWidth: 200, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Go back to the rules the CRM had before session rules were saved.
                    </Typography>
                    <Button
                        variant="outlined"
                        disabled={pending}
                        onClick={() => setConfirmReset(true)}
                        sx={{ ...secondaryButtonSx, ...buttonSize, '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' } }}
                    >
                        Reset to built-in rules
                    </Button>
                </Box>
            )}

            <ResetDialog open={confirmReset} pending={reset.isPending} onClose={() => setConfirmReset(false)} onConfirm={() => void onReset()} />
        </Box>
    );
}
