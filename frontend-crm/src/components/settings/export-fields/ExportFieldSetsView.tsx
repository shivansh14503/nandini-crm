'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Box,
    Button,
    Checkbox,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    InputAdornment,
    Skeleton,
    Switch,
    TextField,
    Tooltip,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import ArrowDownwardRoundedIcon from '@mui/icons-material/ArrowDownwardRounded';
import ArrowUpwardRoundedIcon from '@mui/icons-material/ArrowUpwardRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import DeleteOutlineRoundedIcon from '@mui/icons-material/DeleteOutlineRounded';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import ViewColumnOutlinedIcon from '@mui/icons-material/ViewColumnOutlined';
import {
    Badge,
    ConfirmDeleteDialog,
    EmptyState,
    PillTabs,
    errorMessage,
    inputSx,
    panelHeaderSx,
    primaryButtonSx,
    secondaryButtonSx,
    surfaceSx,
} from '@/components/settings/form-customization/builderUi';
import { useExportColumns, useExportFieldSetMutations, useExportFieldSets } from '@/hooks/queries/useExportFieldSets';
import type { ExportColumnOption, ExportFieldSet } from '@/services/exportFieldSets.service';
import { CRM_MODULE_KEYS, moduleNavLabel, type CrmModuleKey } from '@/types/formConfig.types';

const MODULE_TABS = CRM_MODULE_KEYS.map((key) => ({ key, label: moduleNavLabel(key) }));

const iconBtnSx = {
    width: 34,
    height: 34,
    border: '1px solid var(--mui-palette-border-main)',
    borderRadius: '8px',
    color: 'var(--mui-palette-text-secondary)',
    backgroundColor: 'var(--mui-palette-background-paper)',
    transition: 'all 0.15s ease',
    '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
} as const;

const deleteBtnSx = {
    ...iconBtnSx,
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)', borderColor: 'var(--mui-palette-error-softBorder)' },
} as const;

/**
 * Admin › Data › Export fields (DAT-05 PR B, Jira CRM-262): per module, named sets of the Form Builder fields (plus
 * record number, created and modified) that the list's Export writes, in the order picked. One set may be the default
 * that Export preselects; without sets, exports hold every field on the form.
 */
export function ExportFieldSetsView() {
    const [module, setModule] = useState<CrmModuleKey>(CRM_MODULE_KEYS[0]);
    const sets = useExportFieldSets(module);
    const columns = useExportColumns(module);
    const mutations = useExportFieldSetMutations(module);
    const [editing, setEditing] = useState<ExportFieldSet | 'new' | null>(null);
    const [deleting, setDeleting] = useState<ExportFieldSet | null>(null);
    const [deleteError, setDeleteError] = useState<string | null>(null);
    const labelOf = useMemo(() => new Map((columns.data ?? []).map((c) => [c.key, c.label])), [columns.data]);

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 760 }}>
                Choose which fields a list&apos;s Export writes to the CSV or Excel file, and in which order. People pick a set in the Export dialog; the default set is
                preselected. Without any set, an export holds every field on the module&apos;s form.
            </Typography>

            <PillTabs
                items={MODULE_TABS}
                value={module}
                onChange={setModule}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />

            <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                    <Typography sx={{ fontWeight: 700, fontSize: '0.88rem', color: 'var(--crm-slate-900)', flex: '1 1 auto' }}>{`${moduleNavLabel(module)} field sets`}</Typography>
                    <Button
                        variant="contained"
                        size="small"
                        startIcon={<AddRoundedIcon fontSize="small" />}
                        onClick={() => setEditing('new')}
                        disabled={!columns.data}
                        sx={primaryButtonSx}
                    >
                        New field set
                    </Button>
                </Box>
                {sets.isLoading ? (
                    <Box sx={{ p: 2, display: 'flex', flexDirection: 'column', gap: 1 }}>
                        {[0, 1].map((i) => (
                            <Skeleton key={i} variant="rounded" height={56} />
                        ))}
                    </Box>
                ) : sets.isError ? (
                    <Alert severity="error" sx={{ m: 2 }}>
                        {errorMessage(sets.error, "Couldn't load the field sets.")}
                    </Alert>
                ) : (sets.data ?? []).length === 0 ? (
                    <EmptyState
                        icon={<ViewColumnOutlinedIcon />}
                        title="No field sets yet"
                        description={`${moduleNavLabel(module)} exports hold every field on the form. Add a set to export only the fields people need, in your order.`}
                    />
                ) : (
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
                        {(sets.data ?? []).map((set) => (
                            <Box
                                component="li"
                                key={set.id}
                                sx={{ display: 'flex', alignItems: 'center', gap: 1.5, px: 2, py: 1.5, borderTop: '1px solid var(--mui-palette-border-light)', '&:first-of-type': { borderTop: 0 }, minWidth: 0 }}
                            >
                                <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                        <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{set.name}</Typography>
                                        {set.isDefault && <Badge tone="active">Default</Badge>}
                                    </Box>
                                    <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, overflowWrap: 'anywhere' }}>
                                        {`${set.fieldKeys.length} ${set.fieldKeys.length === 1 ? 'field' : 'fields'}: ${set.fieldKeys
                                            .slice(0, 6)
                                            .map((k) => labelOf.get(k) ?? 'Removed field')
                                            .join(', ')}${set.fieldKeys.length > 6 ? ', …' : ''}`}
                                    </Typography>
                                </Box>
                                <Tooltip title="Edit">
                                    <IconButton aria-label={`Edit ${set.name}`} onClick={() => setEditing(set)} sx={iconBtnSx} disabled={!columns.data}>
                                        <EditOutlinedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                                <Tooltip title="Delete">
                                    <IconButton
                                        aria-label={`Delete ${set.name}`}
                                        onClick={() => {
                                            setDeleteError(null);
                                            setDeleting(set);
                                        }}
                                        sx={deleteBtnSx}
                                    >
                                        <DeleteOutlineRoundedIcon fontSize="small" />
                                    </IconButton>
                                </Tooltip>
                            </Box>
                        ))}
                    </Box>
                )}
            </Box>

            {editing && columns.data && (
                <FieldSetEditor
                    key={editing === 'new' ? 'new' : editing.id}
                    moduleLabel={moduleNavLabel(module)}
                    set={editing === 'new' ? null : editing}
                    columns={columns.data}
                    busy={mutations.create.isPending || mutations.update.isPending}
                    onClose={() => setEditing(null)}
                    onSave={async (input) => {
                        if (editing === 'new') await mutations.create.mutateAsync(input);
                        else await mutations.update.mutateAsync({ id: editing.id, updatedAt: editing.updatedAt, ...input });
                        setEditing(null);
                    }}
                />
            )}

            <ConfirmDeleteDialog
                open={Boolean(deleting)}
                title="Delete field set?"
                confirmDisabled={mutations.remove.isPending}
                onClose={() => setDeleting(null)}
                onConfirm={async () => {
                    if (!deleting) return;
                    try {
                        await mutations.remove.mutateAsync(deleting.id);
                        setDeleting(null);
                    } catch (err) {
                        setDeleteError(errorMessage(err));
                    }
                }}
            >
                <Typography sx={{ fontSize: '0.84rem', overflowWrap: 'anywhere' }}>
                    {`"${deleting?.name ?? ''}" will no longer be offered when exporting. Files already exported are not affected.`}
                </Typography>
                {deleteError && <Alert severity="error">{deleteError}</Alert>}
            </ConfirmDeleteDialog>
        </Box>
    );
}

interface FieldSetEditorProps {
    moduleLabel: string;
    set: ExportFieldSet | null;
    columns: ExportColumnOption[];
    busy: boolean;
    onClose: () => void;
    onSave: (input: { name: string; fieldKeys: string[]; isDefault: boolean }) => Promise<void>;
}

/** Name, default, and the picked fields in order: tick fields on the left, order them on the right (buttons, no drag). */
function FieldSetEditor({ moduleLabel, set, columns, busy, onClose, onSave }: FieldSetEditorProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const [name, setName] = useState(set?.name ?? '');
    const [isDefault, setIsDefault] = useState(set?.isDefault ?? false);
    // Saved keys whose field left the form stay listed (marked) until removed.
    const [picked, setPicked] = useState<string[]>(set?.fieldKeys ?? []);
    const [search, setSearch] = useState('');
    const [error, setError] = useState<string | null>(null);
    const byKey = useMemo(() => new Map(columns.map((c) => [c.key, c])), [columns]);
    const pickedSet = new Set(picked);
    const query = search.trim().toLowerCase();
    const groups = useMemo(() => {
        const out: { group: string; items: ExportColumnOption[] }[] = [];
        for (const c of columns) {
            if (query && !c.label.toLowerCase().includes(query) && !c.group.toLowerCase().includes(query)) continue;
            const last = out[out.length - 1];
            if (last && last.group === c.group) last.items.push(c);
            else out.push({ group: c.group, items: [c] });
        }
        return out;
    }, [columns, query]);

    const toggle = (key: string) => setPicked((prev) => (prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]));
    const move = (index: number, by: number) =>
        setPicked((prev) => {
            const next = [...prev];
            const target = index + by;
            if (target < 0 || target >= next.length) return prev;
            [next[index], next[target]] = [next[target], next[index]];
            return next;
        });

    const trimmed = name.trim();
    const canSave = Boolean(trimmed) && picked.length > 0 && !busy;

    const save = async () => {
        if (!canSave) return;
        setError(null);
        try {
            await onSave({ name: trimmed, fieldKeys: picked, isDefault });
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    return (
        <Dialog
            open
            onClose={busy ? undefined : onClose}
            fullScreen={phone}
            maxWidth="md"
            fullWidth
            slotProps={{ paper: { sx: phone ? {} : { borderRadius: '14px', m: 2, width: 'calc(100% - 32px)' } } }}
        >
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)', display: 'flex', alignItems: 'center', gap: 1 }}>
                <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>{set ? `Edit ${moduleLabel} field set` : `New ${moduleLabel} field set`}</Box>
                <IconButton aria-label="Close" onClick={onClose} disabled={busy} sx={iconBtnSx}>
                    <CloseRoundedIcon fontSize="small" />
                </IconButton>
            </DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', alignItems: 'center', pt: 0.5 }}>
                    <TextField
                        size="small"
                        label="Name"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        slotProps={{ htmlInput: { maxLength: 120 } }}
                        placeholder="Sales follow-up"
                        sx={{ ...inputSx, flex: '1 1 260px', minWidth: 0 }}
                        autoFocus
                    />
                    <FormControlLabel
                        control={<Switch checked={isDefault} onChange={(e) => setIsDefault(e.target.checked)} />}
                        label="Default for Export"
                        sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.82rem', color: 'var(--crm-slate-700)' } }}
                    />
                </Box>

                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2, minWidth: 0 }}>
                    <Box sx={{ ...surfaceSx, display: 'flex', flexDirection: 'column', minWidth: 0, maxHeight: { xs: 320, md: 420 } }}>
                        <Box sx={{ ...panelHeaderSx, display: 'flex', flexDirection: 'column', gap: 1 }}>
                            <Typography sx={{ fontWeight: 700, fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>Fields on the form</Typography>
                            <TextField
                                size="small"
                                placeholder="Search fields"
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                sx={inputSx}
                                slotProps={{
                                    input: {
                                        startAdornment: (
                                            <InputAdornment position="start">
                                                <SearchRoundedIcon fontSize="small" />
                                            </InputAdornment>
                                        ),
                                    },
                                }}
                            />
                        </Box>
                        <Box sx={{ overflowY: 'auto', px: 1, py: 0.5 }}>
                            {groups.length === 0 && <Typography sx={{ p: 1.5, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>No field matches.</Typography>}
                            {groups.map((g) => (
                                <Box key={g.group} sx={{ mb: 0.5 }}>
                                    <Typography sx={{ px: 1, pt: 1, fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase' }}>{g.group}</Typography>
                                    {g.items.map((c) => (
                                        <FormControlLabel
                                            key={c.key}
                                            control={<Checkbox size="small" checked={pickedSet.has(c.key)} onChange={() => toggle(c.key)} />}
                                            label={c.label}
                                            sx={{ display: 'flex', mx: 0, minHeight: 36, '& .MuiFormControlLabel-label': { fontSize: '0.82rem', overflowWrap: 'anywhere' } }}
                                        />
                                    ))}
                                </Box>
                            ))}
                        </Box>
                        <Box sx={{ display: 'flex', gap: 1, p: 1, borderTop: '1px solid var(--mui-palette-border-light)', flexWrap: 'wrap' }}>
                            <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={() => setPicked((prev) => [...prev, ...columns.map((c) => c.key).filter((k) => !prev.includes(k))])}>
                                Select all
                            </Button>
                            <Button size="small" variant="outlined" sx={secondaryButtonSx} onClick={() => setPicked([])} disabled={picked.length === 0}>
                                Clear
                            </Button>
                        </Box>
                    </Box>

                    <Box sx={{ ...surfaceSx, display: 'flex', flexDirection: 'column', minWidth: 0, maxHeight: { xs: 320, md: 420 } }}>
                        <Box sx={panelHeaderSx}>
                            <Typography sx={{ fontWeight: 700, fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>{`Columns in the file (${picked.length})`}</Typography>
                        </Box>
                        <Box component="ol" sx={{ listStyle: 'none', m: 0, p: 0.5, overflowY: 'auto' }}>
                            {picked.length === 0 && (
                                <Typography component="li" sx={{ p: 1.5, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    Tick the fields to export. They are written in this order.
                                </Typography>
                            )}
                            {picked.map((key, i) => {
                                const column = byKey.get(key);
                                return (
                                    <Box component="li" key={key} sx={{ display: 'flex', alignItems: 'center', gap: 0.75, px: 1, py: 0.5, borderRadius: '8px', '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' } }}>
                                        <Typography sx={{ width: 22, flexShrink: 0, fontSize: '0.74rem', color: 'var(--mui-palette-text-muted)', textAlign: 'right' }}>{i + 1}</Typography>
                                        <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                                            <Typography sx={{ fontSize: '0.82rem', color: column ? 'var(--crm-slate-900)' : 'var(--mui-palette-text-muted)', overflowWrap: 'anywhere' }}>
                                                {column?.label ?? 'Removed field'}
                                            </Typography>
                                            {!column && <Typography sx={{ fontSize: '0.7rem', color: 'var(--mui-palette-text-muted)' }}>No longer on the form: skipped when exporting.</Typography>}
                                        </Box>
                                        <IconButton size="small" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)} sx={iconBtnSx}>
                                            <ArrowUpwardRoundedIcon sx={{ fontSize: 16 }} />
                                        </IconButton>
                                        <IconButton size="small" aria-label="Move down" disabled={i === picked.length - 1} onClick={() => move(i, 1)} sx={iconBtnSx}>
                                            <ArrowDownwardRoundedIcon sx={{ fontSize: 16 }} />
                                        </IconButton>
                                        <IconButton size="small" aria-label="Remove" onClick={() => toggle(key)} sx={deleteBtnSx}>
                                            <CloseRoundedIcon sx={{ fontSize: 16 }} />
                                        </IconButton>
                                    </Box>
                                );
                            })}
                        </Box>
                    </Box>
                </Box>

                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={busy} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={save} disabled={!canSave} startIcon={busy ? <CircularProgress size={14} color="inherit" /> : undefined} sx={primaryButtonSx}>
                    Save
                </Button>
            </DialogActions>
        </Dialog>
    );
}
