'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    IconButton,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import EditNoteRoundedIcon from '@mui/icons-material/EditNoteRounded';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import BackspaceOutlinedIcon from '@mui/icons-material/BackspaceOutlined';
import { SectionCard } from '@/components/forms/SectionCard';
import { UserAvatar } from '@/components/common/UserAvatar';
import { sortByUserTier, UserOptionContent, userTierGroup, withUserRoleTag } from '@/components/common/UserRoleTag';
import { withoutKey } from '@/components/common/keyedOption';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { countOf, hintSx } from '@/components/settings/mass-update/massUpdateUi';
import { isMassValueReady, massValueForApi, MassValueInput } from '@/components/settings/mass-update/MassValueInput';
import { useBulkFields, useStartBulkUpdate } from '@/hooks/queries/useMassActions';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { isAssignableUser } from '@/services/masterData.store';
import { ApiClientError } from '@/services/apiClient';
import { BULK_OWNER_FIELD_TYPE, type BulkFieldDto, type MassActionDto, type MassActionModule, type MassFieldDto, type MassFieldValue } from '@/types/massActions.types';
import type { CrmUser } from '@/types/user.types';
import { BulkUpdateProgress } from './BulkUpdateProgress';

/** Mount it with a new `key` each time it opens, so every opening starts blank. */
export interface BulkUpdateDialogProps {
    open: boolean;
    module: MassActionModule;
    /** The list's selected record ids. */
    ids: string[];
    onClose: () => void;
}

/** A field's new value in the dialog: `null` = clear it on every record. */
type Edit = { value: MassFieldValue | null };

/** A copy of `record` without `key`. */
function without<V>(record: Record<string, V>, key: string): Record<string, V> {
    const next = { ...record };
    delete next[key];
    return next;
}

/** Field keys the server refused, with its message (400 VALIDATION_ERROR on `values.<key>`). */
function serverFieldErrors(err: unknown): Record<string, string> {
    if (!(err instanceof ApiClientError)) return {};
    const out: Record<string, string> = {};
    for (const e of err.details?.errors ?? []) {
        const path = (e as { path?: (string | number)[] }).path;
        if (path?.[0] === 'values' && typeof path[1] === 'string') out[path[1]] = e.message;
    }
    return out;
}

/**
 * A list's Bulk action › Bulk update (CRM-467): the module's form fields (same labels and keys as the form, grouped by
 * its sections in form order) that a bulk update can set. Every field starts unchanged; the ones the user fills in (or
 * clears) are written to all the selected records in one save per record, through the record's own checks (role
 * access, Field Rules, validations, duplicate rules, approval locks). The run goes on in the background; the dialog
 * then shows its progress and each record that was skipped or refused, with why (and a duplicate's matched record).
 */
export function BulkUpdateDialog({ open, module, ids, onClose }: BulkUpdateDialogProps) {
    const theme = useTheme();
    const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
    const fieldsQuery = useBulkFields(module, open);
    const start = useStartBulkUpdate();
    const [edits, setEdits] = useState<Record<string, Edit>>({});
    const [run, setRun] = useState<MassActionDto | null>(null);
    const [errors, setErrors] = useState<Record<string, string>>({});
    const [formError, setFormError] = useState<string | null>(null);

    const { users } = useMasterData();
    const owners = useMemo(
        // Grouped Admins, Managers, Team, each with its role tag (CRM-500).
        () => sortByUserTier(users.filter((u) => u.status === 'Active' && !u.isGroupUser && isAssignableUser(u)).sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username))),
        [users],
    );

    const fields = useMemo(() => (fieldsQuery.data?.fields ?? []).filter((f) => !f.hidden), [fieldsQuery.data]);
    const sections = useMemo(() => {
        const out: { key: string; label: string; fields: BulkFieldDto[] }[] = [];
        for (const f of fields) {
            const last = out.find((s) => s.key === f.sectionKey);
            if (last) last.fields.push(f);
            else out.push({ key: f.sectionKey, label: f.sectionLabel, fields: [f] });
        }
        return out;
    }, [fields]);

    const changed = fields.filter((f) => edits[f.key] && (edits[f.key].value === null || (f.fieldType === BULK_OWNER_FIELD_TYPE ? Boolean(edits[f.key].value) : isMassValueReady(f as MassFieldDto, edits[f.key].value as MassFieldValue))));
    const setEdit = (key: string, value: MassFieldValue | undefined) => {
        setErrors((prev) => without(prev, key));
        setEdits((prev) => (value === undefined ? without(prev, key) : { ...prev, [key]: { value } }));
    };
    const reset = (key: string) => setEdit(key, undefined);
    const clear = (key: string) => {
        setErrors((prev) => without(prev, key));
        setEdits((prev) => ({ ...prev, [key]: { value: null } }));
    };

    const submit = async () => {
        setFormError(null);
        const values: Record<string, MassFieldValue> = {};
        for (const f of changed) {
            const v = edits[f.key].value;
            values[f.key] = v === null || f.fieldType === BULK_OWNER_FIELD_TYPE ? v : massValueForApi(f as MassFieldDto, v);
        }
        try {
            setRun(await start.mutateAsync({ module, ids, values }));
        } catch (err) {
            const byField = serverFieldErrors(err);
            setErrors(byField);
            setFormError(Object.keys(byField).length ? 'Some fields need a look before the update can start.' : errorMessage(err));
        }
    };

    const records = countOf(module, ids.length);
    const disabledReason = fieldsQuery.data && !fieldsQuery.data.enabled ? 'An admin switched Bulk update off for this list.' : null;

    return (
        <Dialog
            open={open}
            onClose={start.isPending ? undefined : onClose}
            fullScreen={fullScreen}
            fullWidth
            maxWidth="md"
            aria-labelledby="bulk-update-title"
            slotProps={{ paper: { sx: { borderRadius: fullScreen ? 0 : '14px', m: { xs: 0, sm: 2 }, width: { sm: 'calc(100% - 32px)' } } } }}
        >
            <DialogTitle
                id="bulk-update-title"
                sx={{ display: 'flex', alignItems: 'center', gap: 1, pr: 1, fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-light)' }}
            >
                <EditNoteRoundedIcon sx={{ color: 'var(--crm-text-blue-600)' }} />
                <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                    Bulk update {records}
                </Box>
                <IconButton
                    aria-label="Close"
                    onClick={onClose}
                    disabled={start.isPending}
                    sx={{ color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}
                >
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>

            <DialogContent sx={{ p: { xs: 1.5, sm: 2.5 }, pt: { xs: 2, sm: 2.5 }, backgroundColor: 'var(--mui-palette-background-default)' }}>
                {run ? (
                    <BulkUpdateProgress key={run.id} initial={run} onRunChange={setRun} />
                ) : ids.length === 0 ? (
                    <Alert severity="info">Select the records to update first: tick them in the list, then pick Bulk update again.</Alert>
                ) : fieldsQuery.isLoading ? (
                    <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                        <CircularProgress size={28} />
                    </Box>
                ) : fieldsQuery.isError ? (
                    <Alert severity="error">{errorMessage(fieldsQuery.error)}</Alert>
                ) : disabledReason ? (
                    <Alert severity="info">{disabledReason}</Alert>
                ) : fields.length === 0 ? (
                    <Alert severity="info">No field of this form can be changed in bulk.</Alert>
                ) : (
                    <Box sx={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                        <Typography sx={{ ...hintSx, mb: 2 }}>
                            Fill in only the fields you want to change: they are set on all {records}, and every other field keeps its own value.
                            Each record is saved with its usual checks, so a record you can&apos;t edit, or that a rule refuses, is listed afterwards
                            with the reason. Fields that drive other things (like Status or a follow-up) are changed on the record itself.
                        </Typography>
                        {formError && (
                            <Alert severity="error" sx={{ mb: 2 }}>
                                {formError}
                            </Alert>
                        )}
                        {sections.map((section) => (
                            <SectionCard key={section.key} label={section.label}>
                                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, gap: 2 }}>
                                    {section.fields.map((f) => (
                                        <BulkFieldRow
                                            key={f.key}
                                            module={module}
                                            field={f}
                                            edit={edits[f.key]}
                                            owners={owners}
                                            error={errors[f.key]}
                                            onChange={(v) => setEdit(f.key, v)}
                                            onClear={() => clear(f.key)}
                                            onReset={() => reset(f.key)}
                                        />
                                    ))}
                                </Box>
                            </SectionCard>
                        ))}
                    </Box>
                )}
            </DialogContent>

            <DialogActions
                sx={{ px: { xs: 1.5, sm: 2.5 }, py: 1.5, gap: 1, flexWrap: 'wrap', borderTop: '1px solid var(--mui-palette-border-light)' }}
            >
                {run ? (
                    <Button variant="outlined" onClick={onClose} sx={secondaryButtonSx}>
                        Close
                    </Button>
                ) : (
                    <>
                        <Typography sx={{ ...hintSx, flex: '1 1 200px', minWidth: 0 }}>
                            {changed.length === 0 ? 'No field changed yet.' : `${changed.length} ${changed.length === 1 ? 'field' : 'fields'} will change on ${records}.`}
                        </Typography>
                        <Button variant="outlined" onClick={onClose} disabled={start.isPending} sx={secondaryButtonSx}>
                            Cancel
                        </Button>
                        <Button
                            variant="contained"
                            onClick={() => void submit()}
                            disabled={changed.length === 0 || ids.length === 0 || start.isPending || Boolean(disabledReason)}
                            sx={{ ...primaryButtonSx, color: '#ffffff' }}
                        >
                            {start.isPending ? 'Starting…' : `Update ${records}`}
                        </Button>
                    </>
                )}
            </DialogActions>
        </Dialog>
    );
}

interface BulkFieldRowProps {
    module: MassActionModule;
    field: BulkFieldDto;
    edit: Edit | undefined;
    owners: CrmUser[];
    error?: string;
    onChange: (value: MassFieldValue | undefined) => void;
    onClear: () => void;
    onReset: () => void;
}

/** One field: its input (empty = unchanged), Clear (optional fields) and Undo once changed. */
function BulkFieldRow({ module, field, edit, owners, error, onChange, onClear, onReset }: BulkFieldRowProps) {
    const clearing = edit?.value === null;
    const label = `${field.label}${field.isRequired ? ' *' : ''}`;
    const isOwner = field.fieldType === BULK_OWNER_FIELD_TYPE;
    const owner = isOwner && typeof edit?.value === 'string' ? (owners.find((u) => u.username === edit.value) ?? null) : null;
    const canClear = !field.isRequired && !isOwner && field.fieldType !== 'checkbox';

    return (
        <Box sx={{ minWidth: 0, display: 'flex', flexDirection: 'column', gap: 0.5 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 0.5, minWidth: 0 }}>
                <Box sx={{ flex: 1, minWidth: 0, '& .MuiAutocomplete-root, & .MuiTextField-root, & .MuiFormControl-root': { maxWidth: 'none !important' } }}>
                    {isOwner ? (
                        <Autocomplete
                            size="small"
                            options={owners}
                            value={owner}
                            onChange={(_, u) => onChange(u ? u.username : undefined)}
                            getOptionLabel={(u) => u.name || u.username}
                            groupBy={(u) => userTierGroup(u)}
                            isOptionEqualToValue={(a, b) => a.username === b.username}
                            renderOption={(props, u) => (
                                <Box component="li" key={u.username} {...withoutKey(props)} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                    <UserAvatar name={u.name || u.username} photoUrl={u.photoUrl} size={24} />
                                    <UserOptionContent
                                        name={<Typography component="span" sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)' }}>{u.name || u.username}</Typography>}
                                        user={u}
                                        detail={[u.username, u.role].filter(Boolean).join(' · ')}
                                    />
                                </Box>
                            )}
                            renderInput={(params) => <TextField {...withUserRoleTag(params, owner)} label={label} placeholder="Unchanged" error={Boolean(error)} />}
                            sx={{ ...inputSx, width: '100%' }}
                        />
                    ) : (
                        <MassValueInput
                            module={module}
                            field={field as MassFieldDto}
                            label={label}
                            placeholder={clearing ? 'Will be cleared' : 'Unchanged'}
                            value={clearing ? undefined : (edit?.value as MassFieldValue | undefined)}
                            onChange={onChange}
                            disabled={clearing}
                        />
                    )}
                </Box>
                {edit ? (
                    <Tooltip title={`Leave ${field.label} unchanged`}>
                        <IconButton
                            aria-label={`Leave ${field.label} unchanged`}
                            onClick={onReset}
                            sx={{ width: 36, height: 36, mt: 0.25, color: 'var(--mui-palette-text-secondary)', '&:hover': { color: 'var(--crm-text-blue-700)', backgroundColor: 'var(--mui-palette-primary-soft)' } }}
                        >
                            <UndoRoundedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                ) : canClear ? (
                    <Tooltip title={`Clear ${field.label} on every selected record`}>
                        <IconButton
                            aria-label={`Clear ${field.label} on every selected record`}
                            onClick={onClear}
                            sx={{ width: 36, height: 36, mt: 0.25, color: 'var(--mui-palette-text-muted)', '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' } }}
                        >
                            <BackspaceOutlinedIcon fontSize="small" />
                        </IconButton>
                    </Tooltip>
                ) : (
                    <Box sx={{ width: 36, flexShrink: 0 }} />
                )}
            </Box>
            {error ? (
                <Typography role="alert" sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-error-main)' }}>
                    {error}
                </Typography>
            ) : edit ? (
                <Typography sx={{ fontSize: '0.74rem', fontWeight: 600, color: clearing ? 'var(--mui-palette-error-main)' : 'var(--crm-text-blue-700)' }}>
                    {clearing ? 'Will be cleared on every selected record' : 'Will change on every selected record'}
                </Typography>
            ) : null}
        </Box>
    );
}
