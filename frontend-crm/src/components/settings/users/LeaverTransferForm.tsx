'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Autocomplete, Box, Button, FormControlLabel, Radio, RadioGroup, Skeleton, TextField, Typography } from '@mui/material';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { UserAvatar } from '@/components/common/UserAvatar';
import { errorMessage, inputSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { useUserRecords } from '@/hooks/queries/useUserAdmin';
import { ApiClientError } from '@/services/apiClient';
import { isAssignableUser } from '@/services/masterData.store';
import { LEAVER_MODULES, type LeaverModule, type LeaverScope, type LeaverTransferBody, type UserRecordsModule } from '@/types/userAdmin.types';
import { fmtCount } from '@/utils/formats';

/**
 * Admin › Users (SEC-11a): who takes over a leaver's records. Shared by the Deactivate dialog and "Transfer records".
 * The parent owns the state through `useLeaverTransfer` and sends `body` itself; this form has no submit of its own.
 */

/** "Keep with <name>" in a module's owner picker: the module is left out of the transfer. */
const KEEP = '__keep__';

export interface LeaverDraft {
    scope: LeaverScope;
    /** The one new owner (username) for every module; null until picked. */
    owner: string | null;
    /** "Choose per module" is open: `owners` overrides the one owner per module. */
    perModule: boolean;
    /** Per module: a username, `KEEP`, or absent (= the one owner). */
    owners: Partial<Record<LeaverModule, string>>;
}

const EMPTY_DRAFT: LeaverDraft = { scope: 'open', owner: null, perModule: false, owners: {} };

/** What moves in the scope; a repeating activity series the leaver owns moves in either scope (its future events). */
const countFor = (m: UserRecordsModule, scope: LeaverScope) => (scope === 'open' ? m.open : m.all) + (m.series ?? 0);

/**
 * Field errors of a failed start on `owners.<module>` (path `['owners', 'leads']`; from the deactivate route the body's
 * own checks may answer `['transfer', 'owners', 'leads']`), by module.
 */
export function leaverOwnerErrors(err: unknown): Partial<Record<LeaverModule, string>> {
    if (!(err instanceof ApiClientError)) return {};
    const out: Partial<Record<LeaverModule, string>> = {};
    for (const e of err.details?.errors ?? []) {
        const full = (e.path ?? []).flatMap((p) => String(p).split('.'));
        const path = full[0] === 'transfer' ? full.slice(1) : full;
        const key = path[1] as LeaverModule | undefined;
        if (path[0] === 'owners' && key && (LEAVER_MODULES as readonly string[]).includes(key) && !out[key]) out[key] = e.message;
    }
    return out;
}

/** The transfer state of one user: their records, the admin's choices, and the request body they make. */
export function useLeaverTransfer(userId: number | null, enabled = true) {
    const records = useUserRecords(userId, enabled);
    const [draft, setDraft] = useState<LeaverDraft>(EMPTY_DRAFT);
    const [ownerErrors, setOwnerErrors] = useState<Partial<Record<LeaverModule, string>>>({});

    /** Modules where they own anything (a repeating series counts), in the run's order. */
    const modules = useMemo(() => {
        const byKey = new Map((records.data?.modules ?? []).map((m) => [m.module, m]));
        return LEAVER_MODULES.map((key) => byKey.get(key)).filter((m): m is UserRecordsModule => Boolean(m && m.all + (m.series ?? 0) > 0));
    }, [records.data]);

    const ownerOf = (m: LeaverModule): string | null => {
        const own = draft.perModule ? draft.owners[m] : undefined;
        return own ?? draft.owner;
    };

    // Modules that would move: the admin may edit them and they hold records in the scope.
    const movable = modules.filter((m) => m.canTransfer && countFor(m, draft.scope) > 0);
    const owners: Partial<Record<LeaverModule, string>> = {};
    let missingOwner = false;
    for (const m of movable) {
        const owner = ownerOf(m.module);
        if (!owner) missingOwner = true;
        else if (owner !== KEEP) owners[m.module] = owner;
    }
    const moving = movable.filter((m) => owners[m.module]);
    const body: LeaverTransferBody | null = moving.length > 0 ? { scope: draft.scope, owners } : null;
    const valid = body !== null && !missingOwner;
    const movingCount = moving.reduce((sum, m) => sum + countFor(m, draft.scope), 0);
    const ownerNames = [...new Set(moving.map((m) => owners[m.module]!))];

    return {
        records,
        modules,
        draft,
        setDraft: (next: LeaverDraft) => {
            setDraft(next);
            setOwnerErrors({});
        },
        ownerErrors,
        setOwnerErrors,
        /** The request body, or null when nothing would move. */
        body,
        /** Every module that would move has an owner (or "Keep"), and at least one moves. */
        valid,
        /** They own records at all (any module, any scope). */
        hasRecords: modules.length > 0,
        movingCount,
        movingModules: moving.length,
        /** Modules that could move with this scope (the admin may edit them, and they hold records in it). */
        movableModules: movable.length,
        /** The admin may move at least one module that holds records (edit rights): "Move their records" starts on. */
        canMoveAny: modules.some((m) => m.canTransfer),
        /** Modules that could move with "All records" (so suggesting it helps). */
        movableInAll: modules.filter((m) => m.canTransfer && countFor(m, 'all') > 0).length,
        /** Usernames of the new owners. */
        ownerNames,
    };
}

export type LeaverTransferState = ReturnType<typeof useLeaverTransfer>;

interface OwnerOption {
    username: string;
    name: string;
    role?: string;
    photoUrl?: string | null;
}

const optionRowSx = { display: 'flex', alignItems: 'center', gap: 1, fontSize: '0.84rem', minHeight: 36, py: 0.5 } as const;
const hintSx = { fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;

/** Active users a record may be given to (the pickers' own list), without the leaver. */
export function useLeaverOwnerOptions(leaverUsername: string): OwnerOption[] {
    const { users } = useMasterData();
    return useMemo(
        () =>
            users
                .filter((u) => u.status === 'Active' && !u.isGroupUser && isAssignableUser(u) && u.username.toLowerCase() !== leaverUsername.toLowerCase())
                .map((u) => ({ username: u.username, name: u.name || u.username, role: u.role, photoUrl: u.photoUrl }))
                .sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' })),
        [users, leaverUsername],
    );
}

/** The display name of a new owner (username), from the user directory. */
export function useOwnerName(leaverUsername: string) {
    const options = useLeaverOwnerOptions(leaverUsername);
    return (username: string) => options.find((o) => o.username === username)?.name ?? username;
}

function OwnerPicker({
    options,
    value,
    onChange,
    label,
    placeholder,
    disabled,
    error,
    id,
}: {
    options: OwnerOption[];
    value: string | null;
    onChange: (username: string | null) => void;
    label: string;
    placeholder: string;
    disabled?: boolean;
    error?: string;
    id?: string;
}) {
    const selected = value ? (options.find((o) => o.username === value) ?? { username: value, name: value }) : null;
    return (
        <Autocomplete
            id={id}
            size="small"
            options={options}
            value={selected}
            onChange={(_, o) => onChange(o ? o.username : null)}
            getOptionLabel={(o) => o.name}
            isOptionEqualToValue={(a, b) => a.username === b.username}
            disabled={disabled}
            noOptionsText="No active person matches"
            renderOption={({ key, ...props }, o) => (
                <Box component="li" key={key} {...props} sx={optionRowSx}>
                    {o.username === KEEP ? (
                        <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-700)', fontStyle: 'italic' }}>{o.name}</Typography>
                    ) : (
                        <>
                            <UserAvatar name={o.name} photoUrl={o.photoUrl} size={24} />
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{o.name}</Typography>
                                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                    {o.username}
                                    {o.role ? ` · ${o.role}` : ''}
                                </Typography>
                            </Box>
                        </>
                    )}
                </Box>
            )}
            renderInput={(params) => <TextField {...params} label={label} placeholder={placeholder} error={Boolean(error)} helperText={error} />}
            sx={{ ...inputSx, width: '100%', minWidth: 0 }}
        />
    );
}

/** The form: scope, one new owner (or one per module), the modules with their counts, and what stays. */
export function LeaverTransferForm({
    state,
    leaverName,
    leaverUsername,
    disabled,
}: {
    state: LeaverTransferState;
    leaverName: string;
    leaverUsername: string;
    disabled?: boolean;
}) {
    const { records, modules, draft, setDraft, ownerErrors } = state;
    const options = useLeaverOwnerOptions(leaverUsername);
    const keepOption: OwnerOption = { username: KEEP, name: `Keep with ${leaverName}` };
    const moduleOptions = [keepOption, ...options];

    if (records.isLoading) {
        return (
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }} aria-busy="true">
                <Skeleton variant="rounded" height={36} />
                <Skeleton variant="rounded" height={40} />
                <Skeleton variant="rounded" height={120} />
            </Box>
        );
    }
    if (records.isError && !records.data) {
        return (
            <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                {errorMessage(records.error, 'Could not load their records.')}
            </Alert>
        );
    }
    if (modules.length === 0) {
        return <Typography sx={hintSx}>{leaverName} owns no records, so there is nothing to move.</Typography>;
    }

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
            <Box>
                <RadioGroup
                    row
                    value={draft.scope}
                    onChange={(e) => setDraft({ ...draft, scope: e.target.value as LeaverScope })}
                    aria-label="Which records to move"
                    sx={{ columnGap: 2 }}
                >
                    <FormControlLabel value="open" disabled={disabled} control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.85rem' }}>Open records</Typography>} sx={{ minHeight: 36 }} />
                    <FormControlLabel value="all" disabled={disabled} control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.85rem' }}>All records</Typography>} sx={{ minHeight: 36 }} />
                </RadioGroup>
                <Typography sx={hintSx}>Open = not closed, won, lost, expired, resolved or completed.</Typography>
            </Box>

            <OwnerPicker
                options={options}
                value={draft.owner}
                onChange={(owner) => setDraft({ ...draft, owner })}
                label="New owner"
                placeholder="Pick an active user"
                disabled={disabled}
            />

            <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflow: 'hidden', minWidth: 0 }}>
                {modules.map((m, i) => {
                    const count = countFor(m, draft.scope);
                    const own = draft.owners[m.module];
                    const error = ownerErrors[m.module];
                    return (
                        <Box
                            key={m.module}
                            sx={{
                                display: 'flex',
                                flexDirection: 'column',
                                gap: 0.75,
                                px: 1.5,
                                py: 1,
                                minWidth: 0,
                                borderTop: i === 0 ? 'none' : '1px solid var(--mui-palette-border-light)',
                                backgroundColor: 'var(--mui-palette-background-paper)',
                            }}
                        >
                            <Box sx={{ display: 'flex', alignItems: 'baseline', gap: 1, flexWrap: 'wrap', minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', flex: '1 1 140px', minWidth: 0 }}>{m.label}</Typography>
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', whiteSpace: 'nowrap' }}>
                                    {draft.scope === 'open' ? `${fmtCount(m.open)} open of ${fmtCount(m.all)}` : fmtCount(m.all)}
                                    {m.series ? ` · ${fmtCount(m.series)} recurring series` : ''}
                                </Typography>
                            </Box>
                            {!m.canTransfer ? (
                                <Typography sx={{ ...hintSx, color: 'var(--crm-amber-700)' }}>{m.reason ? `${m.reason.replace(/[.!?]\s*$/, '')}.` : 'You can’t move these.'} They stay with {leaverName}.</Typography>
                            ) : count === 0 ? (
                                <Typography sx={hintSx}>Nothing open to move.</Typography>
                            ) : draft.perModule ? (
                                <OwnerPicker
                                    options={moduleOptions}
                                    value={own ?? draft.owner}
                                    onChange={(owner) => setDraft({ ...draft, owners: { ...draft.owners, [m.module]: owner ?? undefined } })}
                                    label={`New owner of ${m.plural}`}
                                    placeholder="Pick an active user"
                                    disabled={disabled}
                                    error={error}
                                />
                            ) : error ? (
                                <Typography sx={{ ...hintSx, color: 'var(--mui-palette-error-main)' }}>{error}</Typography>
                            ) : null}
                        </Box>
                    );
                })}
            </Box>

            <Box>
                <Button
                    size="small"
                    variant="outlined"
                    disabled={disabled}
                    onClick={() => setDraft({ ...draft, perModule: !draft.perModule })}
                    aria-expanded={draft.perModule}
                    endIcon={<ExpandMoreRoundedIcon sx={{ transform: draft.perModule ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                >
                    {draft.perModule ? 'Same owner for every module' : 'Choose per module'}
                </Button>
            </Box>

            <Box sx={{ display: 'flex', gap: 0.75, alignItems: 'flex-start', color: 'var(--mui-palette-text-secondary)' }}>
                <InfoOutlinedIcon aria-hidden sx={{ fontSize: 16, mt: '2px', flexShrink: 0 }} />
                <Typography sx={{ ...hintSx, minWidth: 0 }}>
                    Open follow-ups move with their lead or opportunity. Meetings organised outside the CRM stay. Records the new owner already has are skipped.
                </Typography>
            </Box>
        </Box>
    );
}

/** "move 52 open records to Ravi Kumar" / "move 52 records to 3 people"; null when nothing would move. */
export function transferSummaryText(state: Pick<LeaverTransferState, 'body' | 'movingCount' | 'ownerNames'>, nameOf: (username: string) => string): string | null {
    if (!state.body) return null;
    const what = `${fmtCount(state.movingCount)} ${state.body.scope === 'open' ? 'open ' : ''}${state.movingCount === 1 ? 'record' : 'records'}`;
    const who = state.ownerNames.length === 1 ? nameOf(state.ownerNames[0]) : `${state.ownerNames.length} people`;
    return `move ${what} to ${who}`;
}
