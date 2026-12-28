'use client';

import React, { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useDebouncedValue } from '@/hooks/useDebouncedValue';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Chip,
    CircularProgress,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    IconButton,
    MenuItem,
    Radio,
    RadioGroup,
    Tab,
    Tabs,
    TextField,
    Tooltip,
    Typography,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import HistoryIcon from '@mui/icons-material/History';
import TuneIcon from '@mui/icons-material/Tune';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined';
import AddIcon from '@mui/icons-material/Add';
import BookmarkBorderIcon from '@mui/icons-material/BookmarkBorder';
import CheckBoxOutlineBlankIcon from '@mui/icons-material/CheckBoxOutlineBlank';
import CheckBoxIcon from '@mui/icons-material/CheckBox';
import { activeConditionCount, describeCriteria } from './applyFilter';
import { optionLabel, rememberOptionLabels, useResolveOptionLabels, type OptionLabelField } from './asyncOptions';
import { DATE_OPERATORS, DAYS_OPERATORS, type FilterCondition, type FilterCriteria, type FilterFieldDef, type FilterOption, type SavedTableFilter } from './types';
import type { TableFilterController } from './useTableFilter';
import { useNow } from '@/hooks/useNow';
import { fmtCount, fmtInstantDay, useDisplayFormats } from '@/utils/formats';
import { tableFilterCountKey } from '@/hooks/queries/queryKeys';

export interface FilterSortOption {
    field: string;
    label: string;
}

interface TableFilterModalProps {
    controller: TableFilterController;
    /** Sortable columns, for "Order by". */
    sortOptions: FilterSortOption[];
}

type TabId = 'recent' | 'advanced';

const EMPTY: FilterCriteria = { conditions: {} };

const primaryBtnSx = {
    background: 'linear-gradient(135deg, var(--crm-fill-blue-700) 0%, var(--crm-fill-blue-600) 100%)',
    color: '#fff',
    textTransform: 'none',
    fontWeight: 700,
    borderRadius: '8px',
    px: 2.5,
    boxShadow: 'none',
    '&:hover': { background: 'linear-gradient(135deg, var(--crm-fill-blue-800) 0%, var(--crm-fill-blue-700) 100%)', boxShadow: 'none' },
} as const;
const textBtnSx = { textTransform: 'none', fontWeight: 600, color: 'var(--crm-slate-600)' } as const;
const inputSx = {
    '& .MuiOutlinedInput-root': { fontSize: '0.8rem', borderRadius: '6px', backgroundColor: 'var(--mui-palette-background-paper)', minHeight: 36 },
    '& .MuiInputBase-input': { py: '7px' },
} as const;
const labelSx = { fontSize: '0.74rem', fontWeight: 700, color: 'var(--crm-slate-600)', mb: 0.5 } as const;

/** When a recent filter was last used; it keeps counting while the dialog is open. */
function UsedAgo({ iso }: { iso: string }) {
    return <>{agoText(iso, useNow().getTime())}</>;
}

function agoText(iso: string, now: number): string {
    const min = Math.round((now - new Date(iso).getTime()) / 60_000);
    if (min < 1) return 'just now';
    if (min < 60) return `${min} min ago`;
    const hours = Math.round(min / 60);
    if (hours < 24) return `${hours} hour${hours === 1 ? '' : 's'} ago`;
    const days = Math.round(hours / 24);
    if (days < 30) return `${days} day${days === 1 ? '' : 's'} ago`;
    return fmtInstantDay(iso, { legacy: 'DD MMM YYYY' });
}

/** Mounts fresh each time it opens, starting from the applied filter. */
export function TableFilterModal(props: TableFilterModalProps) {
    return props.controller.isOpen ? <FilterDialog {...props} /> : null;
}

function FilterDialog({ controller, sortOptions }: TableFilterModalProps) {
    useDisplayFormats(); // dates and counts below follow an admin's format change
    const { fields, lists } = controller;
    // null until the user picks a tab: lands on Recent when there are recents and nothing is applied (also once
    // the recents finish loading on first open), else Advanced.
    const [chosenTab, setTab] = useState<TabId | null>(null);
    const recentCount = lists.recent.length;
    const tab: TabId = chosenTab ?? (controller.criteria || recentCount === 0 ? 'advanced' : 'recent');
    const [draft, setDraft] = useState<FilterCriteria>(() => controller.criteria ?? EMPTY);
    // Fields shown on the Advanced tab: the module's defaults plus any the draft uses or the user added.
    const [extraKeys, setExtraKeys] = useState<string[]>(() =>
        Object.keys(controller.criteria?.conditions ?? {}).filter((k) => !fields.defaultKeys.includes(k))
    );
    const [saveName, setSaveName] = useState('');
    const [savedId, setSavedId] = useState('');
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);

    // Names of server-searched option values (e.g. product ids) in the draft, the recent and the saved filters.
    useResolveOptionLabels(fields.byKey, [draft.conditions, ...lists.recent.map((r) => r.criteria.conditions), ...lists.saved.map((r) => r.criteria.conditions)]);

    const shownKeys = useMemo(() => [...fields.defaultKeys, ...extraKeys.filter((k) => fields.byKey.has(k))], [fields, extraKeys]);
    const addableFields = useMemo(() => fields.fields.filter((f) => !shownKeys.includes(f.key)), [fields, shownKeys]);
    const sortLabel = (field: string) => sortOptions.find((o) => o.field === field)?.label ?? field;

    const cleaned = useMemo(() => controller.clean(draft), [controller, draft]);
    const draftCount = activeConditionCount(cleaned);
    // In the browser: counted over the loaded rows. On a server-side list: asked of the server once the draft settles.
    const localCount = useMemo(() => controller.countMatches(cleaned), [controller, cleaned]);
    const debouncedDraft = useDebouncedValue(cleaned, 400);
    const serverCount = controller.serverCount;
    const draftCountQuery = useQuery({
        queryKey: tableFilterCountKey(controller.module, debouncedDraft.conditions),
        queryFn: ({ signal }) => serverCount!({ conditions: debouncedDraft.conditions }, signal),
        enabled: Boolean(serverCount) && controller.isOpen && activeConditionCount(debouncedDraft) > 0,
        staleTime: 30 * 1000,
        placeholderData: keepPreviousData,
    });
    const settling = Boolean(serverCount) && (debouncedDraft !== cleaned || draftCountQuery.isFetching);
    const matchCount = serverCount ? (settling ? undefined : (draftCountQuery.data ?? null)) : localCount;

    const setCondition = (key: string, condition: FilterCondition | null) =>
        setDraft((prev) => {
            const conditions = { ...prev.conditions };
            if (condition) conditions[key] = condition;
            else delete conditions[key];
            return { ...prev, conditions };
        });

    const loadIntoAdvanced = (criteria: FilterCriteria) => {
        setDraft(criteria);
        setExtraKeys(Object.keys(criteria.conditions).filter((k) => !fields.defaultKeys.includes(k)));
        setTab('advanced');
    };

    const applyAndClose = (criteria: FilterCriteria) => {
        controller.apply(criteria);
        controller.close();
    };

    const handleSave = async () => {
        const name = saveName.trim();
        if (!name) return;
        if (draftCount === 0) {
            setError('Set at least one filter before saving.');
            return;
        }
        setBusy(true);
        setError(null);
        try {
            await controller.save(name, cleaned);
            setNotice(`Saved as "${name}". Find it under My Filters.`);
            setSaveName('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not save the filter.');
        } finally {
            setBusy(false);
        }
    };

    const handleDeleteSaved = async (item: SavedTableFilter) => {
        if (!confirm(`Delete the saved filter "${item.name}"?`)) return;
        setBusy(true);
        setError(null);
        try {
            await controller.removeSaved(item.id);
            setSavedId('');
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Could not delete the filter.');
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog
            open
            onClose={controller.close}
            fullWidth
            maxWidth="md"
            // Fixed height: switching between Recent and Advanced never resizes the dialog; the content area scrolls.
            slotProps={{ paper: { sx: { borderRadius: '14px', boxShadow: '0 20px 50px rgba(15,23,42,0.18)', height: 'min(680px, 88vh)' } } }}
        >
            <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, pb: 0, pr: 1.5 }}>
                <Typography sx={{ fontSize: '1.05rem', fontWeight: 800, color: 'var(--crm-slate-900)', flex: 1 }}>Filter {controller.title}</Typography>
                <IconButton size="small" onClick={controller.close} aria-label="Close filter">
                    <CloseIcon fontSize="small" />
                </IconButton>
            </DialogTitle>

            <Tabs
                value={tab}
                onChange={(_, v: TabId) => setTab(v)}
                sx={{
                    px: 3,
                    minHeight: 40,
                    borderBottom: '1px solid var(--mui-palette-border-main)',
                    '& .MuiTab-root': { minHeight: 40, textTransform: 'none', fontWeight: 700, fontSize: '0.82rem' },
                }}
            >
                <Tab
                    value="recent"
                    icon={<HistoryIcon sx={{ fontSize: 17 }} />}
                    iconPosition="start"
                    label={`Recent${recentCount ? ` (${recentCount})` : ''}`}
                />
                <Tab value="advanced" icon={<TuneIcon sx={{ fontSize: 17 }} />} iconPosition="start" label="Advanced" />
            </Tabs>

            <DialogContent sx={{ flex: 1, overflowY: 'auto', pt: '16px !important', backgroundColor: tab === 'advanced' ? 'var(--mui-palette-background-subtle)' : 'var(--mui-palette-background-paper)' }}>
                {error && (
                    <Alert severity="error" onClose={() => setError(null)} sx={{ mb: 2, fontSize: '0.8rem' }}>
                        {error}
                    </Alert>
                )}
                {notice && (
                    <Alert severity="success" onClose={() => setNotice(null)} sx={{ mb: 2, fontSize: '0.8rem' }}>
                        {notice}
                    </Alert>
                )}

                {tab === 'recent' ? (
                    <RecentList
                        items={lists.recent}
                        loading={controller.listsLoading}
                        describe={(c) => describeCriteria(c, fields.byKey, sortLabel)}
                        onApply={applyAndClose}
                        onEdit={loadIntoAdvanced}
                        onGoAdvanced={() => setTab('advanced')}
                    />
                ) : (
                    <Box>
                        {/* My Filters */}
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 2, flexWrap: 'wrap' }}>
                            <BookmarkBorderIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-secondary)' }} />
                            <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>My Filters</Typography>
                            <TextField
                                select
                                size="small"
                                value={savedId}
                                onChange={(e) => {
                                    const id = e.target.value;
                                    setSavedId(id);
                                    const item = lists.saved.find((s) => s.id === id);
                                    if (item) loadIntoAdvanced(item.criteria);
                                }}
                                sx={{ ...inputSx, minWidth: 240 }}
                                slotProps={{ select: { displayEmpty: true } }}
                            >
                                <MenuItem value="" sx={{ fontSize: '0.8rem' }}>
                                    {lists.saved.length ? '-- None --' : 'No saved filters yet'}
                                </MenuItem>
                                {lists.saved.map((s) => (
                                    <MenuItem key={s.id} value={s.id} sx={{ fontSize: '0.8rem' }}>
                                        {s.name}
                                    </MenuItem>
                                ))}
                            </TextField>
                            {savedId && (
                                <Tooltip title="Delete this saved filter">
                                    <IconButton
                                        size="small"
                                        disabled={busy}
                                        onClick={() => {
                                            const item = lists.saved.find((s) => s.id === savedId);
                                            if (item) void handleDeleteSaved(item);
                                        }}
                                    >
                                        <DeleteOutlineIcon fontSize="small" sx={{ color: 'var(--crm-red-500)' }} />
                                    </IconButton>
                                </Tooltip>
                            )}
                        </Box>

                        {/* Field grid */}
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' }, gap: 2 }}>
                            {shownKeys.map((key) => {
                                const field = fields.byKey.get(key);
                                if (!field) return null;
                                const removable = !fields.defaultKeys.includes(key);
                                return (
                                    <Box key={key} sx={{ minWidth: 0 }}>
                                        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
                                            <Typography sx={labelSx}>{field.label}</Typography>
                                            {removable && (
                                                <Tooltip title="Remove field">
                                                    <IconButton
                                                        size="small"
                                                        sx={{ p: 0.2, mb: 0.5 }}
                                                        onClick={() => {
                                                            setExtraKeys((prev) => prev.filter((k) => k !== key));
                                                            setCondition(key, null);
                                                        }}
                                                    >
                                                        <CloseIcon sx={{ fontSize: 14, color: 'var(--mui-palette-text-muted)' }} />
                                                    </IconButton>
                                                </Tooltip>
                                            )}
                                        </Box>
                                        <FieldControl field={field} condition={draft.conditions[key]} onChange={(c) => setCondition(key, c)} />
                                    </Box>
                                );
                            })}
                        </Box>

                        {addableFields.length > 0 && (
                            <Autocomplete
                                options={addableFields}
                                getOptionLabel={(f) => f.label}
                                value={null}
                                blurOnSelect
                                clearOnBlur
                                onChange={(_, f) => f && setExtraKeys((prev) => [...prev, f.key])}
                                sx={{ mt: 2, maxWidth: 320 }}
                                renderInput={(params) => (
                                    <TextField
                                        {...params}
                                        size="small"
                                        placeholder="Add another field..."
                                        sx={inputSx}
                                        slotProps={{
                                            ...params.slotProps,
                                            input: {
                                                ...params.slotProps.input,
                                                startAdornment: <AddIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)', ml: 0.5 }} />,
                                            },
                                        }}
                                    />
                                )}
                            />
                        )}

                        {/* Order by */}
                        {controller.canSort && sortOptions.length > 0 && (
                            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 2, mt: 2.5, pt: 2, borderTop: '1px dashed var(--mui-palette-border-main)', flexWrap: 'wrap' }}>
                                <Box sx={{ minWidth: 240 }}>
                                    <Typography sx={labelSx}>Order by column</Typography>
                                    <TextField
                                        select
                                        size="small"
                                        fullWidth
                                        value={draft.sort?.field ?? ''}
                                        onChange={(e) =>
                                            setDraft((prev) => ({
                                                ...prev,
                                                sort: e.target.value ? { field: e.target.value, order: prev.sort?.order ?? 'desc' } : undefined,
                                            }))
                                        }
                                        sx={inputSx}
                                        slotProps={{ select: { displayEmpty: true } }}
                                    >
                                        <MenuItem value="" sx={{ fontSize: '0.8rem' }}>
                                            Keep current order
                                        </MenuItem>
                                        {sortOptions.map((o) => (
                                            <MenuItem key={o.field} value={o.field} sx={{ fontSize: '0.8rem' }}>
                                                {o.label}
                                            </MenuItem>
                                        ))}
                                    </TextField>
                                </Box>
                                <RadioGroup
                                    row
                                    value={draft.sort?.order ?? 'desc'}
                                    onChange={(e) =>
                                        setDraft((prev) => (prev.sort ? { ...prev, sort: { ...prev.sort, order: e.target.value as 'asc' | 'desc' } } : prev))
                                    }
                                >
                                    {(['desc', 'asc'] as const).map((o) => (
                                        <FormControlLabel
                                            key={o}
                                            value={o}
                                            disabled={!draft.sort}
                                            control={<Radio size="small" />}
                                            label={o === 'desc' ? 'Descending' : 'Ascending'}
                                            sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.8rem' } }}
                                        />
                                    ))}
                                </RadioGroup>
                            </Box>
                        )}

                        {/* Save filter as */}
                        <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1, mt: 2.5, pt: 2, borderTop: '1px dashed var(--mui-palette-border-main)' }}>
                            <Box sx={{ flex: 1, maxWidth: 360 }}>
                                <Typography sx={labelSx}>Save filter as</Typography>
                                <TextField
                                    size="small"
                                    fullWidth
                                    placeholder="e.g. My hot leads this week"
                                    value={saveName}
                                    onChange={(e) => setSaveName(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                            e.preventDefault();
                                            void handleSave();
                                        }
                                    }}
                                    slotProps={{ htmlInput: { maxLength: 120 } }}
                                    sx={inputSx}
                                />
                            </Box>
                            <Button
                                variant="outlined"
                                disabled={busy || !saveName.trim() || draftCount === 0}
                                onClick={() => void handleSave()}
                                startIcon={busy ? <CircularProgress size={14} /> : undefined}
                                sx={{ textTransform: 'none', fontWeight: 700, borderRadius: '6px', height: 36 }}
                            >
                                Save
                            </Button>
                        </Box>
                    </Box>
                )}
            </DialogContent>

            {tab === 'advanced' && (
                <DialogActions
                    sx={{ px: { xs: 2, sm: 3 }, py: 1.5, borderTop: '1px solid var(--mui-palette-border-main)', gap: 1, flexWrap: { xs: 'wrap', sm: 'nowrap' } }}
                >
                    <Button
                        onClick={() => {
                            setDraft(EMPTY);
                            setExtraKeys([]);
                            setSavedId('');
                            if (controller.criteria) controller.clear();
                        }}
                        sx={textBtnSx}
                    >
                        Clear
                    </Button>
                    {/* Phones: the match count takes its own row above the buttons. */}
                    <Typography
                        sx={{
                            flex: { xs: '1 1 100%', sm: 1 },
                            order: { xs: -1, sm: 0 },
                            ml: { xs: '0 !important', sm: 1 },
                            fontSize: '0.78rem',
                            color: 'var(--mui-palette-text-secondary)',
                            textAlign: { xs: 'left', sm: 'right' },
                            pr: 1,
                        }}
                    >
                        {draftCount === 0
                            ? 'No filters set'
                            : matchCount === undefined
                              ? 'Counting…'
                              : matchCount === null
                              ? `${draftCount} filter${draftCount === 1 ? '' : 's'} set`
                              : `${fmtCount(matchCount)} matching record${matchCount === 1 ? '' : 's'}`}
                    </Typography>
                    <Button onClick={controller.close} sx={textBtnSx}>
                        Cancel
                    </Button>
                    <Button variant="contained" onClick={() => applyAndClose(draft)} sx={primaryBtnSx}>
                        Search
                    </Button>
                </DialogActions>
            )}
        </Dialog>
    );
}

// ── Recent tab ───────────────────────────────────────────────────────────────

function RecentList({
    items,
    loading,
    describe,
    onApply,
    onEdit,
    onGoAdvanced,
}: {
    items: SavedTableFilter[];
    loading: boolean;
    describe: (c: FilterCriteria) => string[];
    onApply: (c: FilterCriteria) => void;
    onEdit: (c: FilterCriteria) => void;
    onGoAdvanced: () => void;
}) {
    if (loading) {
        return (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 6 }}>
                <CircularProgress size={24} />
            </Box>
        );
    }
    if (items.length === 0) {
        return (
            <Box sx={{ textAlign: 'center', py: 6, color: 'var(--mui-palette-text-secondary)' }}>
                <HistoryIcon sx={{ fontSize: 40, color: 'var(--crm-slate-300)' }} />
                <Typography sx={{ fontWeight: 700, color: 'var(--crm-slate-700)', mt: 1 }}>No recent filters yet</Typography>
                <Typography sx={{ fontSize: '0.8rem', mt: 0.5 }}>Your last 10 searches show up here, so you can run them again in one click.</Typography>
                <Button onClick={onGoAdvanced} sx={{ mt: 2, textTransform: 'none', fontWeight: 700 }} startIcon={<TuneIcon />}>
                    Build a filter
                </Button>
            </Box>
        );
    }
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
            {items.map((item) => {
                const parts = describe(item.criteria);
                return (
                    <Box
                        key={item.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => onApply(item.criteria)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                                e.preventDefault();
                                onApply(item.criteria);
                            }
                        }}
                        sx={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: 1.5,
                            p: 1.25,
                            pl: 1.5,
                            border: '1px solid var(--mui-palette-border-main)',
                            borderRadius: '8px',
                            cursor: 'pointer',
                            transition: 'all 0.15s',
                            '&:hover, &:focus-visible': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-background-subtle)', outline: 'none' },
                        }}
                    >
                        <HistoryIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)', flexShrink: 0 }} />
                        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', gap: 0.5 }}>
                            {parts.length ? (
                                parts.map((p) => (
                                    <Chip
                                        key={p}
                                        label={p}
                                        size="small"
                                        sx={{ height: 22, fontSize: '0.72rem', fontWeight: 600, backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-800)', maxWidth: '100%' }}
                                    />
                                ))
                            ) : (
                                <Typography sx={{ fontSize: '0.78rem', color: 'var(--mui-palette-text-muted)' }}>Uses fields that no longer exist</Typography>
                            )}
                        </Box>
                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)', whiteSpace: 'nowrap' }}><UsedAgo iso={item.lastUsedAt} /></Typography>
                        <Tooltip title="Edit in Advanced">
                            <IconButton
                                size="small"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    onEdit(item.criteria);
                                }}
                            >
                                <EditOutlinedIcon sx={{ fontSize: 16 }} />
                            </IconButton>
                        </Tooltip>
                    </Box>
                );
            })}
        </Box>
    );
}

// ── Field controls ───────────────────────────────────────────────────────────

const checkboxIcon = <CheckBoxOutlineBlankIcon fontSize="small" />;
const checkedIcon = <CheckBoxIcon fontSize="small" />;

function FieldControl({
    field,
    condition,
    onChange,
}: {
    field: FilterFieldDef;
    condition: FilterCondition | undefined;
    onChange: (c: FilterCondition | null) => void;
}) {
    switch (field.kind) {
        case 'options': {
            if (field.searchOptions) return <AsyncOptionsControl field={field} condition={condition} onChange={onChange} />;
            const options = field.options ?? [];
            const selected = condition?.values ?? [];
            // Values no longer offered (deleted options) stay visible so they can be removed.
            const all = [...options, ...selected.filter((v) => !options.some((o) => o.value === v)).map((v) => ({ value: v, label: optionLabel(field, v) }))];
            return (
                <Autocomplete
                    multiple
                    disableCloseOnSelect
                    size="small"
                    limitTags={2}
                    options={all}
                    value={all.filter((o) => selected.includes(o.value))}
                    isOptionEqualToValue={(a, b) => a.value === b.value}
                    getOptionLabel={(o) => o.label}
                    onChange={(_, v) => onChange(v.length ? { op: 'in', values: v.map((o) => o.value) } : null)}
                    renderOption={(props, option, { selected: isSel }) => {
                        const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
                        return (
                            <li key={key} {...rest} style={{ fontSize: '0.8rem', paddingTop: 2, paddingBottom: 2 }}>
                                <Checkbox icon={checkboxIcon} checkedIcon={checkedIcon} checked={isSel} size="small" sx={{ mr: 0.5, p: 0.5 }} />
                                {option.label}
                            </li>
                        );
                    }}
                    slotProps={{ chip: { size: 'small', sx: { height: 22, fontSize: '0.72rem' } } }}
                    renderInput={(params) => <TextField {...params} placeholder={selected.length ? '' : 'Any'} sx={inputSx} />}
                />
            );
        }
        case 'text':
            return (
                <TextField
                    size="small"
                    fullWidth
                    placeholder={field.placeholder ?? 'Contains...'}
                    value={condition?.value ?? ''}
                    onChange={(e) => onChange(e.target.value ? { op: 'contains', value: e.target.value } : null)}
                    sx={inputSx}
                />
            );
        case 'boolean':
            return (
                <TextField
                    select
                    size="small"
                    fullWidth
                    value={condition?.value ?? ''}
                    onChange={(e) => onChange(e.target.value ? { op: 'is', value: e.target.value } : null)}
                    sx={inputSx}
                    slotProps={{ select: { displayEmpty: true } }}
                >
                    <MenuItem value="" sx={{ fontSize: '0.8rem' }}>
                        Any
                    </MenuItem>
                    <MenuItem value="yes" sx={{ fontSize: '0.8rem' }}>
                        Yes
                    </MenuItem>
                    <MenuItem value="no" sx={{ fontSize: '0.8rem' }}>
                        No
                    </MenuItem>
                </TextField>
            );
        case 'days':
        case 'number': {
            const op = condition?.op ?? 'gte';
            const isDays = field.kind === 'days';
            return (
                <Box sx={{ display: 'flex', gap: 1 }}>
                    <TextField
                        select
                        size="small"
                        value={op}
                        onChange={(e) => onChange({ op: e.target.value as FilterCondition['op'], value: condition?.value })}
                        sx={{ ...inputSx, width: 130, flexShrink: 0 }}
                    >
                        {DAYS_OPERATORS.map((o) => (
                            <MenuItem key={o.op} value={o.op} sx={{ fontSize: '0.8rem' }}>
                                {o.label}
                            </MenuItem>
                        ))}
                    </TextField>
                    <TextField
                        size="small"
                        fullWidth
                        type="number"
                        placeholder={isDays ? 'Days' : 'Value'}
                        value={condition?.value ?? ''}
                        onChange={(e) => onChange(e.target.value === '' ? null : { op, value: e.target.value })}
                        slotProps={{ htmlInput: isDays ? { min: 0, max: 36500 } : { step: 'any' } }}
                        sx={inputSx}
                    />
                </Box>
            );
        }
        case 'date': {
            const op = condition?.op ?? 'equals';
            const meta = DATE_OPERATORS.find((o) => o.op === op) ?? DATE_OPERATORS[0];
            const set = (patch: Partial<FilterCondition>) => {
                const next = { op, value: condition?.value, value2: condition?.value2, ...patch };
                const inputs = DATE_OPERATORS.find((o) => o.op === next.op)?.inputs ?? 1;
                // A date operator with nothing picked is "not set".
                if (inputs > 0 && !next.value && !next.value2) return onChange(next.op === 'equals' ? null : { op: next.op });
                onChange(inputs === 0 ? { op: next.op } : inputs === 1 ? { op: next.op, value: next.value } : next);
            };
            return (
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <TextField
                        select
                        size="small"
                        value={op}
                        onChange={(e) => set({ op: e.target.value as FilterCondition['op'] })}
                        sx={{ ...inputSx, width: 140, flexShrink: 0 }}
                    >
                        {DATE_OPERATORS.map((o) => (
                            <MenuItem key={o.op} value={o.op} sx={{ fontSize: '0.8rem' }}>
                                {o.label}
                            </MenuItem>
                        ))}
                    </TextField>
                    {meta.inputs >= 1 && (
                        <TextField
                            size="small"
                            type="date"
                            value={condition?.value ?? ''}
                            onChange={(e) => set({ value: e.target.value || undefined })}
                            sx={{ ...inputSx, flex: 1, minWidth: 140 }}
                            slotProps={{ htmlInput: { 'aria-label': meta.inputs === 2 ? `${field.label} from` : field.label } }}
                        />
                    )}
                    {meta.inputs === 2 && (
                        <TextField
                            size="small"
                            type="date"
                            value={condition?.value2 ?? ''}
                            onChange={(e) => set({ value2: e.target.value || undefined })}
                            sx={{ ...inputSx, flex: 1, minWidth: 140 }}
                            slotProps={{ htmlInput: { 'aria-label': `${field.label} to` } }}
                        />
                    )}
                </Box>
            );
        }
    }
}

/**
 * An `options` field whose options the server finds as the user types (`searchOptions`), for values from a large
 * table: nothing is downloaded until the list opens, and each pause in typing asks for one page of matches. Also the
 * value picker of such a field in the condition builder (report condition groups).
 */
export function AsyncOptionsControl({
    field,
    condition,
    onChange,
    disabled,
}: {
    field: OptionLabelField & Pick<FilterFieldDef, 'searchOptions'>;
    condition: FilterCondition | undefined;
    onChange: (c: FilterCondition | null) => void;
    disabled?: boolean;
}) {
    const [open, setOpen] = useState(false);
    const [input, setInput] = useState('');
    const search = useDebouncedValue(input.trim(), 300);
    const searchOptions = field.searchOptions!;
    const query = useQuery({
        queryKey: ['table-filter-option-search', field.key, search] as const,
        queryFn: async ({ signal }) => {
            const found = await searchOptions(search, signal);
            rememberOptionLabels(field.key, found);
            return found;
        },
        enabled: open,
        staleTime: 60 * 1000,
        placeholderData: keepPreviousData,
    });
    const selected = condition?.values ?? [];
    const value: FilterOption[] = selected.map((v) => ({ value: v, label: optionLabel(field, v) }));
    const options = query.data ?? [];
    const loading = open && (query.isFetching || search !== input.trim());

    return (
        <Autocomplete
            multiple
            disableCloseOnSelect
            size="small"
            limitTags={2}
            open={open}
            disabled={disabled}
            onOpen={() => setOpen(true)}
            onClose={() => setOpen(false)}
            options={options}
            value={value}
            // The server matched them already.
            filterOptions={(x) => x}
            loading={loading}
            loadingText="Searching…"
            noOptionsText={search ? 'No matches' : 'Type to search'}
            inputValue={input}
            // Keep the typed text while ticking several matches.
            onInputChange={(_, text, reason) => {
                if (reason !== 'reset') setInput(text);
            }}
            isOptionEqualToValue={(a, b) => a.value === b.value}
            getOptionLabel={(o) => o.label}
            onChange={(_, v) => onChange(v.length ? { op: 'in', values: v.map((o) => o.value) } : null)}
            renderOption={(props, option, { selected: isSel }) => {
                const { key, ...rest } = props as React.HTMLAttributes<HTMLLIElement> & { key: string };
                return (
                    <li key={key} {...rest} style={{ fontSize: '0.8rem', paddingTop: 2, paddingBottom: 2 }}>
                        <Checkbox icon={checkboxIcon} checkedIcon={checkedIcon} checked={isSel} size="small" sx={{ mr: 0.5, p: 0.5 }} />
                        {option.label}
                    </li>
                );
            }}
            slotProps={{ chip: { size: 'small', sx: { height: 22, fontSize: '0.72rem' } } }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    placeholder={selected.length ? '' : 'Any (type to search)'}
                    sx={inputSx}
                    slotProps={{
                        ...params.slotProps,
                        input: {
                            ...params.slotProps?.input,
                            endAdornment: (
                                <>
                                    {loading ? <CircularProgress size={14} sx={{ color: 'var(--mui-palette-text-muted)' }} /> : null}
                                    {params.slotProps?.input?.endAdornment}
                                </>
                            ),
                        },
                    }}
                />
            )}
        />
    );
}
