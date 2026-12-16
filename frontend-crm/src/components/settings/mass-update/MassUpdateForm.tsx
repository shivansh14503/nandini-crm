'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    Radio,
    RadioGroup,
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import FilterListIcon from '@mui/icons-material/FilterList';
import PlayArrowRoundedIcon from '@mui/icons-material/PlayArrowRounded';
import { ActiveFilterChips, TableFilterModal, useTableFilter, type FilterCondition } from '@/components/common/TableFilter';
import { UserAvatar } from '@/components/common/UserAvatar';
import { errorMessage, inputSx, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { listEngineApi } from '@/hooks/queries/listEngine';
import { useMassFields, useMassPreview, useStartMassAction } from '@/hooks/queries/useMassActions';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import { isAssignableUser } from '@/services/masterData.store';
import type { CrmUser } from '@/types/user.types';
import type { MassActionDto, MassActionKind, MassActionModule, MassFieldDto, MassFieldValue, StartMassActionBody } from '@/types/massActions.types';
import { fmtCount } from '@/utils/formats';
import { countOf, dangerButtonSx, hintSx, moduleLabel, recordNoun, sectionTitleSx } from './massUpdateUi';
import { isMassValueReady, massValueForApi, MassValueInput, useMassValueText } from './MassValueInput';
import { useMassFilterColumns } from './useMassFilterColumns';
import { withoutKey } from '@/components/common/keyedOption';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const NO_CONDITIONS: Record<string, FilterCondition> = {};
const PREVIEW_DEBOUNCE_MS = 400;

const FIELD_TYPE_LABEL: Partial<Record<string, string>> = {
    select: 'Dropdown',
    multiselect: 'Multi-select',
    checkbox: 'Yes / No',
    date: 'Date',
    textarea: 'Long text',
    number: 'Number',
    amount: 'Amount',
    percentage: 'Percentage',
    email: 'Email',
    phone: 'Phone',
    pincode: 'PIN code',
    uppercase: 'Text (capitals)',
    text: 'Text',
};

function StepHeader({ step, title, hint }: { step: number; title: string; hint?: string }) {
    return (
        <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', gap: 1 }}>
            <Box
                sx={{
                    width: 22,
                    height: 22,
                    borderRadius: '50%',
                    flexShrink: 0,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '0.72rem',
                    fontWeight: 700,
                    color: '#ffffff',
                    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
                }}
            >
                {step}
            </Box>
            <Box sx={{ minWidth: 0 }}>
                <Typography sx={{ ...sectionTitleSx, ...sectionTitleCaseSx }}>{title}</Typography>
                {hint && <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>{hint}</Typography>}
            </Box>
        </Box>
    );
}

export interface MassUpdateFormProps {
    module: MassActionModule;
    /** A run still queued or running anywhere in the app: only one at a time, so Run is off until it ends. */
    blockingRun: MassActionDto | null;
    onStarted: (run: MassActionDto) => void;
}

/**
 * One module's mass change: records picked with the module's own Filter dialog (criteria only), the action, a preview
 * of what it hits and the confirmed run. Mounted per module (keyed), so switching modules starts afresh.
 */
export function MassUpdateForm({ module, blockingRun, onStarted }: MassUpdateFormProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));

    // ── Records ─────────────────────────────────────────────────────────────
    const columns = useMassFilterColumns(module);
    const filter = useTableFilter<unknown>({
        module,
        columns,
        // The dialog's live count (the module's POST /count, same view scope as the run's selection).
        serverCount: listEngineApi(module).count,
        // Starts empty and leaves the list page's applied filter alone.
        persist: false,
    });
    const conditions = filter.criteria?.conditions ?? NO_CONDITIONS;
    const conditionCount = Object.keys(conditions).length;
    const debouncedConditions = useDebouncedValue(conditions, PREVIEW_DEBOUNCE_MS);
    const previewCriteria = useMemo(() => ({ conditions: debouncedConditions }), [debouncedConditions]);
    const preview = useMassPreview(module, previewCriteria);
    const previewCurrent = Boolean(preview.data) && !preview.isPlaceholderData && !preview.isFetching && debouncedConditions === conditions;
    const total = preview.data?.total ?? 0;
    const max = preview.data?.max ?? 10_000;

    // ── Action ──────────────────────────────────────────────────────────────
    const fieldsQuery = useMassFields(module);
    const ownerLabel = fieldsQuery.data?.ownerLabel ?? null;
    const massFields = useMemo(() => fieldsQuery.data?.fields ?? [], [fieldsQuery.data]);
    const [action, setAction] = useState<MassActionKind | ''>('');
    const [assignTo, setAssignTo] = useState<CrmUser | null>(null);
    const [field, setField] = useState<MassFieldDto | null>(null);
    const [value, setValue] = useState<MassFieldValue | undefined>(undefined);
    const [clearValue, setClearValue] = useState(false);
    const valueText = useMassValueText(field);

    const { users } = useMasterData();
    const owners = useMemo(
        () => users.filter((u) => u.status === 'Active' && !u.isGroupUser && isAssignableUser(u)).sort((a, b) => (a.name || a.username).localeCompare(b.name || b.username)),
        [users]
    );

    // ── Run ─────────────────────────────────────────────────────────────────
    const start = useStartMassAction();
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [typedCount, setTypedCount] = useState('');
    // The count typed to confirm a delete ("1,280" reads as 1280); NaN until a number is typed.
    const typedNumber = typedCount.trim() === '' ? NaN : Number(typedCount.replace(/[,\s]/g, ''));

    const actionReady =
        action === 'transfer'
            ? Boolean(ownerLabel && assignTo)
            : action === 'update'
              ? Boolean(field) && (clearValue ? !field!.isRequired : isMassValueReady(field!, value))
              : action === 'delete'
                ? conditionCount > 0
                : false;
    const selectionReady = previewCurrent && total > 0 && total <= max;
    const canRun = actionReady && selectionReady && !blockingRun && !start.isPending;

    const blockedReason = blockingRun
        ? 'Another run is still going. Wait for it to finish (or cancel it) before starting a new one.'
        : !action
          ? 'Pick an action.'
          : action === 'delete' && conditionCount === 0
            ? 'Add at least one filter condition before deleting.'
            : !actionReady
              ? action === 'transfer'
                  ? 'Pick the new owner.'
                  : 'Pick the field and its new value.'
              : !previewCurrent
                ? 'Counting the matching records…'
                : total === 0
                  ? 'No records match the filter.'
                  : total > max
                    ? `A run can change at most ${fmtCount(max)} records: narrow the filter.`
                    : '';

    const sentence = (() => {
        const target = countOf(module, total);
        if (action === 'transfer') return `Change ${ownerLabel ?? 'Assigned To'} to ${assignTo?.name || assignTo?.username || '…'} on ${target}`;
        if (action === 'update' && field) return clearValue ? `Clear ${field.label} on ${target}` : `Set ${field.label} to ${value === undefined ? '…' : valueText(value)} on ${target}`;
        if (action === 'delete') return `Delete ${target}`;
        return '';
    })();

    const body = (): StartMassActionBody | null => {
        const criteria = { conditions };
        if (action === 'transfer' && assignTo) return { module, criteria, action, assignTo: assignTo.username };
        if (action === 'update' && field) return { module, criteria, action, fieldKey: field.key, value: clearValue ? null : massValueForApi(field, value as MassFieldValue) };
        if (action === 'delete') return { module, criteria, action, confirmCount: typedNumber };
        return null;
    };

    const openConfirm = () => {
        start.reset();
        setTypedCount('');
        setConfirmOpen(true);
    };
    const run = () => {
        const payload = body();
        if (!payload) return;
        start.mutate(payload, {
            onSuccess: (started) => {
                setConfirmOpen(false);
                onStarted(started);
            },
        });
    };
    const deleteConfirmed = action !== 'delete' || typedNumber === total;

    const pickAction = (next: MassActionKind) => {
        setAction(next);
        start.reset();
    };
    const pickField = (next: MassFieldDto | null) => {
        setField(next);
        setValue(undefined);
        setClearValue(false);
    };

    const noun = recordNoun(module, 2);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
                {/* 1. Records */}
                <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                    <StepHeader step={1} title="Pick the records" hint={`The same Filter as the ${moduleLabel(module)} list. Only records you can see are included.`} />
                    <Box sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Button variant="outlined" size="small" startIcon={<FilterListIcon />} sx={{ ...secondaryButtonSx, minHeight: 36 }} onClick={filter.open}>
                                {filter.activeCount ? `Filter (${filter.activeCount})` : 'Filter'}
                            </Button>
                            <Typography sx={{ ...hintSx, flex: '1 1 200px' }}>
                                {preview.isError ? (
                                    <Box component="span" sx={{ color: 'var(--mui-palette-error-main)' }}>
                                        {errorMessage(preview.error, 'Could not count the matching records.')}
                                    </Box>
                                ) : !preview.data ? (
                                    'Counting…'
                                ) : (
                                    <>
                                        <Box component="strong" sx={{ color: 'var(--crm-slate-900)' }}>
                                            {countOf(module, total)}
                                        </Box>{' '}
                                        match{total === 1 ? 'es' : ''}
                                        {conditionCount === 0 ? ` (no filter: every ${recordNoun(module, 1)} you can see)` : ''}
                                        {!previewCurrent && <CircularProgress size={12} sx={{ ml: 1, verticalAlign: 'middle' }} />}
                                    </>
                                )}
                            </Typography>
                        </Box>
                        {conditionCount > 0 && (
                            <Box sx={{ border: '1px solid var(--mui-palette-border-light)', borderRadius: '8px', overflow: 'hidden' }}>
                                <ActiveFilterChips controller={filter} />
                            </Box>
                        )}
                        {previewCurrent && total > max && (
                            <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                                {fmtCount(total)} records match. A run can change at most {fmtCount(max)}: narrow the filter.
                            </Alert>
                        )}
                        {preview.data && preview.data.sample.length > 0 && (
                            <Box sx={{ border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflow: 'hidden' }}>
                                <Typography sx={{ ...hintSx, px: 1.5, py: 0.75, fontWeight: 600, backgroundColor: 'var(--mui-palette-background-subtle)', borderBottom: '1px solid var(--mui-palette-border-light)' }}>
                                    {total > preview.data.sample.length ? `First ${preview.data.sample.length} of ${fmtCount(total)}` : `All ${fmtCount(total)}`}
                                </Typography>
                                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                                    {preview.data.sample.map((r) => (
                                        <Box
                                            component="li"
                                            key={r.id}
                                            sx={{
                                                display: 'flex',
                                                gap: 1,
                                                alignItems: 'baseline',
                                                flexWrap: 'wrap',
                                                px: 1.5,
                                                py: 0.75,
                                                '&:not(:last-of-type)': { borderBottom: '1px solid var(--mui-palette-border-light)' },
                                            }}
                                        >
                                            {r.code && <Typography sx={{ fontSize: '0.75rem', fontWeight: 700, color: 'var(--crm-text-blue-700)', whiteSpace: 'nowrap' }}>{r.code}</Typography>}
                                            <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', flex: '1 1 160px', minWidth: 0, overflowWrap: 'anywhere' }}>{r.label}</Typography>
                                            {/* The server sends owner null both for an unassigned record and for a module without an owner. */}
                                            {ownerLabel !== null && (
                                                <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', whiteSpace: 'nowrap' }}>{r.owner || 'Unassigned'}</Typography>
                                            )}
                                        </Box>
                                    ))}
                                </Box>
                            </Box>
                        )}
                    </Box>
                </Box>

                {/* 2. Action */}
                <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                    <StepHeader step={2} title="Pick what to do" hint="Each record is changed as if you edited it: your access, validation and the audit log apply." />
                    <Box sx={{ p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                        {fieldsQuery.isError && <Alert severity="error">{errorMessage(fieldsQuery.error, 'Could not load the fields.')}</Alert>}
                        <RadioGroup value={action} onChange={(e) => pickAction(e.target.value as MassActionKind)} aria-label="Action">
                            {(fieldsQuery.isLoading || ownerLabel) && (
                                <FormControlLabel
                                    value="transfer"
                                    control={<Radio size="small" />}
                                    disabled={fieldsQuery.isLoading}
                                    label={<Typography sx={{ fontSize: '0.85rem' }}>Change owner{ownerLabel ? ` (${ownerLabel})` : ''}</Typography>}
                                />
                            )}
                            <FormControlLabel
                                value="update"
                                control={<Radio size="small" />}
                                disabled={fieldsQuery.isLoading || massFields.length === 0}
                                label={<Typography sx={{ fontSize: '0.85rem' }}>Set a field{!fieldsQuery.isLoading && massFields.length === 0 ? ' (no field can be set on this module)' : ''}</Typography>}
                            />
                            <FormControlLabel value="delete" control={<Radio size="small" />} label={<Typography sx={{ fontSize: '0.85rem' }}>Delete</Typography>} />
                        </RadioGroup>

                        {action === 'transfer' && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                                <Autocomplete
                                    size="small"
                                    options={owners}
                                    value={assignTo}
                                    onChange={(_, u) => setAssignTo(u)}
                                    getOptionLabel={(u) => u.name || u.username}
                                    isOptionEqualToValue={(a, b) => a.username === b.username}
                                    renderOption={(props, u) => (
                                        <Box component="li" key={u.username} {...withoutKey(props)} sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                            <UserAvatar name={u.name || u.username} photoUrl={u.photoUrl} size={24} />
                                            <Box sx={{ minWidth: 0 }}>
                                                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)' }}>{u.name || u.username}</Typography>
                                                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>
                                                    {u.username} · {u.role}
                                                </Typography>
                                            </Box>
                                        </Box>
                                    )}
                                    renderInput={(params) => <TextField {...params} label={`New ${ownerLabel ?? 'owner'}`} placeholder="Pick an active user" />}
                                    sx={{ ...inputSx, width: '100%', maxWidth: 420 }}
                                />
                                <Typography sx={hintSx}>
                                    Records the person already owns are skipped.
                                    {module === 'activities' ? ' Follow-up activities and meetings organized outside the CRM keep their owner (their lead / opportunity carries them) and are skipped.' : ''}
                                    {module === 'leads' || module === 'opportunities' ? ' Open follow-up activities move with the record.' : ''}
                                </Typography>
                            </Box>
                        )}

                        {action === 'update' && (
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                                <Autocomplete
                                    size="small"
                                    options={massFields}
                                    value={field}
                                    onChange={(_, f) => pickField(f)}
                                    getOptionLabel={(f) => f.label}
                                    isOptionEqualToValue={(a, b) => a.key === b.key}
                                    renderOption={(props, f) => (
                                        <Box component="li" key={f.key} {...withoutKey(props)} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1 }}>
                                            <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)' }}>{f.label}</Typography>
                                            <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)', whiteSpace: 'nowrap' }}>
                                                {FIELD_TYPE_LABEL[f.fieldType] ?? f.fieldType}
                                                {f.isCustom ? ' · custom' : ''}
                                            </Typography>
                                        </Box>
                                    )}
                                    renderInput={(params) => <TextField {...params} label="Field" placeholder="Pick a field" />}
                                    sx={{ ...inputSx, width: '100%', maxWidth: 420 }}
                                />
                                {field && (
                                    <>
                                        {!clearValue && <MassValueInput key={field.key} module={module} field={field} value={value} onChange={setValue} />}
                                        {!field.isRequired && (
                                            <FormControlLabel
                                                control={<Checkbox size="small" checked={clearValue} onChange={(e) => setClearValue(e.target.checked)} />}
                                                label={<Typography sx={{ fontSize: '0.84rem' }}>Clear the value</Typography>}
                                            />
                                        )}
                                        <Typography sx={hintSx}>
                                            {field.isRequired ? `${field.label} is required, so it can't be cleared. ` : ''}Records that already hold this value are skipped.
                                        </Typography>
                                    </>
                                )}
                            </Box>
                        )}

                        {action === 'delete' && (
                            <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                                The matching {noun} are deleted the same way as from the list (they can be restored from the audit log).
                                {conditionCount === 0 ? ' Add at least one filter condition first: deleting needs a filter.' : ''}
                                {module === 'activities' ? ' Follow-up activities are skipped.' : ''}
                                {module === 'leads' || module === 'opportunities' ? ' Their open follow-ups are cancelled.' : ''}
                            </Alert>
                        )}
                    </Box>
                </Box>
            </Box>

            {/* 3. Run */}
            <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                <Typography sx={{ ...hintSx, flex: '1 1 260px', minWidth: 0 }}>
                    {canRun ? (
                        <Box component="span" sx={{ fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                            {sentence}.
                        </Box>
                    ) : (
                        blockedReason
                    )}{' '}
                    The run works in the background; you can leave the page.
                </Typography>
                <Button
                    variant="contained"
                    startIcon={<PlayArrowRoundedIcon />}
                    disabled={!canRun}
                    onClick={openConfirm}
                    sx={{ ...(action === 'delete' ? dangerButtonSx : primaryButtonSx), minHeight: 40, width: { xs: '100%', sm: 'auto' } }}
                >
                    {action === 'delete' ? 'Delete…' : 'Run…'}
                </Button>
            </Box>

            <TableFilterModal controller={filter} sortOptions={[]} />

            <Dialog
                open={confirmOpen}
                onClose={() => !start.isPending && setConfirmOpen(false)}
                fullWidth
                maxWidth="xs"
                fullScreen={phone}
                slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', m: phone ? 0 : 2 } } }}
            >
                <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)' }}>{action === 'delete' ? `Delete ${countOf(module, total)}?` : 'Start the run?'}</DialogTitle>
                <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Typography sx={{ fontSize: '0.88rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{sentence}.</Typography>
                    <Typography sx={hintSx}>
                        The records matching now are fixed when the run starts; each one is changed through the same checks as an edit by you, and every change is in
                        the audit log under this run.
                    </Typography>
                    {action === 'delete' && (
                        <TextField
                            size="small"
                            autoFocus
                            label={`Type ${total} to confirm`}
                            value={typedCount}
                            onChange={(e) => setTypedCount(e.target.value)}
                            slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Number of records to delete' } }}
                            sx={inputSx}
                        />
                    )}
                    {start.isError && <Alert severity="error">{errorMessage(start.error, 'Could not start the run.')}</Alert>}
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="outlined" sx={secondaryButtonSx} disabled={start.isPending} onClick={() => setConfirmOpen(false)}>
                        Cancel
                    </Button>
                    <Button
                        variant="contained"
                        disabled={start.isPending || !deleteConfirmed}
                        onClick={run}
                        startIcon={start.isPending ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : undefined}
                        sx={action === 'delete' ? dangerButtonSx : primaryButtonSx}
                    >
                        {action === 'delete' ? `Delete ${countOf(module, total)}` : 'Start run'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
