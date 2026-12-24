'use client';

import React, { useEffect, useMemo, useState } from 'react';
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
    InputAdornment,
    Radio,
    RadioGroup,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import DeleteSweepOutlinedIcon from '@mui/icons-material/DeleteSweepOutlined';
import RestoreFromTrashOutlinedIcon from '@mui/icons-material/RestoreFromTrashOutlined';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import SettingsOutlinedIcon from '@mui/icons-material/SettingsOutlined';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { EmptyState, PillTabs, errorMessage, inputSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { actionButtonSx, cellSx, headCellSx } from '@/components/settings/import-history/importHistoryUi';
import { useRecycleBin, useRecycleBinCounts, useRecycleBinRestore, useRecycleBinSetting } from '@/hooks/queries/useRecycleBin';
import { findCrmUser } from '@/services/masterData.store';
import { CRM_MODULE_KEYS, moduleNavLabel } from '@/types/formConfig.types';
import { PURGE_AFTER_DAYS, type RecycleBinItem, type RecycleBinModule, type RecycleBinRestoreOutcome } from '@/types/recycleBin.types';
import { fmtCount, fmtInstant, fmtInstantDay } from '@/utils/formats';

const PAGE_SIZE = 25;

const userName = (username: string | null) => (username ? findCrmUser(username)?.name || username : '—');

/** "Kept 30 days, then deleted for good" / "Kept until restored". */
const keepText = (days: number | null | undefined) =>
    days ? `Deleted records stay here for ${fmtCount(days)} days, then they are deleted for good.` : 'Deleted records stay here until someone restores them.';

/** The result of a restore, for the banner. */
function outcomeText(outcome: RecycleBinRestoreOutcome, names: Map<string, string>): { severity: 'success' | 'warning'; text: string } {
    const ok = outcome.restored.length;
    const parts = [ok ? `Restored ${fmtCount(ok)} ${ok === 1 ? 'record' : 'records'}.` : ''];
    for (const f of outcome.failed.slice(0, 5)) parts.push(`${names.get(f.id) ?? 'A record'}: ${f.message}`);
    if (outcome.failed.length > 5) parts.push(`${fmtCount(outcome.failed.length - 5)} more could not be restored.`);
    return { severity: outcome.failed.length ? 'warning' : 'success', text: parts.filter(Boolean).join(' ') };
}

/** The bin's tabs: every CRM module, with sub-opportunities after their opportunities. */
const BIN_MODULES: readonly RecycleBinModule[] = CRM_MODULE_KEYS.flatMap((key): RecycleBinModule[] => (key === 'opportunities' ? [key, 'sub-opportunities'] : [key]));
const binModuleLabel = (key: RecycleBinModule): string => (key === 'sub-opportunities' ? 'Sub-opportunities' : moduleNavLabel(key));

/**
 * Admin › Data › Recycle bin (DAT-06, Jira CRM-263): the deleted records of each CRM module (not those merged into
 * another record: the merge's own undo brings those back), who deleted them and when, Restore (one or the selected),
 * and how long the bin keeps them (the `data.recycleBin` setting: never, or N days then deleted for good).
 */
export function RecycleBinView() {
    const theme = useTheme();
    const wide = useMediaQuery(theme.breakpoints.up('md'));
    const [module, setModule] = useState<RecycleBinModule>(BIN_MODULES[0]);
    const [searchText, setSearchText] = useState('');
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const [selected, setSelected] = useState<string[]>([]);
    const [banner, setBanner] = useState<{ severity: 'success' | 'warning' | 'error'; text: string } | null>(null);
    const [settingsOpen, setSettingsOpen] = useState(false);

    // The search runs a moment after typing stops.
    useEffect(() => {
        const t = setTimeout(() => {
            setSearch(searchText.trim());
            setPage(1);
        }, 300);
        return () => clearTimeout(t);
    }, [searchText]);

    const counts = useRecycleBinCounts();
    const list = useRecycleBin({ module, search, page, limit: PAGE_SIZE });
    const restore = useRecycleBinRestore();
    const items = useMemo(() => list.data?.items ?? [], [list.data]);
    const names = useMemo(() => new Map(items.map((i) => [i.id, i.code ? `${i.code} ${i.name}` : i.name])), [items]);
    const total = list.data?.total ?? 0;
    const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));

    const tabs = BIN_MODULES.map((key) => ({ key, label: binModuleLabel(key), count: counts.data?.[key] }));

    const changeModule = (key: RecycleBinModule) => {
        setModule(key);
        setPage(1);
        setSelected([]);
        setBanner(null);
    };

    const runRestore = async (ids: string[]) => {
        setBanner(null);
        try {
            const outcome = await restore.mutateAsync({ module, ids });
            setSelected((prev) => prev.filter((id) => !outcome.restored.includes(id)));
            setBanner(outcomeText(outcome, names));
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err, "Couldn't restore the records. Try again.") });
        }
    };

    const allOnPage = items.length > 0 && items.every((i) => selected.includes(i.id));
    const toggleAll = () => setSelected(allOnPage ? selected.filter((id) => !items.some((i) => i.id === id)) : [...new Set([...selected, ...items.map((i) => i.id)])]);
    const toggle = (id: string) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                <Typography sx={{ fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)', flex: '1 1 320px', minWidth: 0 }}>
                    {keepText(list.data?.purgeAfterDays)} Records merged into another record are not here: undo the merge to bring them back.
                </Typography>
                <Button variant="outlined" size="small" startIcon={<SettingsOutlinedIcon fontSize="small" />} onClick={() => setSettingsOpen(true)} sx={secondaryButtonSx}>
                    How long to keep
                </Button>
            </Box>

            <PillTabs
                items={tabs}
                value={module}
                onChange={changeModule}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />

            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <TextField
                    size="small"
                    placeholder="Search name or number"
                    value={searchText}
                    onChange={(e) => setSearchText(e.target.value)}
                    sx={{ ...inputSx, flex: '1 1 260px', maxWidth: { sm: 360 } }}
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
                <Box sx={{ flex: '1 1 auto' }} />
                {selected.length > 0 && (
                    <Button
                        variant="contained"
                        size="small"
                        startIcon={restore.isPending ? <CircularProgress size={14} color="inherit" /> : <RestoreFromTrashOutlinedIcon fontSize="small" />}
                        disabled={restore.isPending}
                        onClick={() => void runRestore(selected)}
                        sx={primaryButtonSx}
                    >
                        {`Restore ${fmtCount(selected.length)} selected`}
                    </Button>
                )}
            </Box>

            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)} sx={{ overflowWrap: 'anywhere' }}>
                    {banner.text}
                </Alert>
            )}

            {list.isLoading ? (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {[0, 1, 2].map((i) => (
                        <Skeleton key={i} variant="rounded" height={52} />
                    ))}
                </Box>
            ) : list.isError ? (
                <Alert severity="error">{errorMessage(list.error, "Couldn't load the recycle bin.")}</Alert>
            ) : items.length === 0 ? (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<DeleteSweepOutlinedIcon />}
                        title={search ? 'No deleted records match' : `No deleted ${binModuleLabel(module).toLowerCase()}`}
                        description={search ? 'Try another name or number.' : 'Records deleted from this module show here until they are restored or deleted for good.'}
                    />
                </Box>
            ) : wide ? (
                <TableContainer sx={{ ...surfaceSx, overflowX: 'auto', minWidth: 0 }}>
                    <Table size="small" sx={{ minWidth: 860 }} aria-label="Deleted records">
                        <TableHead>
                            <TableRow>
                                <TableCell padding="checkbox" sx={headCellSx}>
                                    <Checkbox size="small" checked={allOnPage} indeterminate={!allOnPage && items.some((i) => selected.includes(i.id))} onChange={toggleAll} slotProps={{ input: { 'aria-label': 'Select all on this page' } }} />
                                </TableCell>
                                <TableCell sx={headCellSx}>Record</TableCell>
                                <TableCell sx={headCellSx}>Owner</TableCell>
                                <TableCell sx={headCellSx}>Deleted</TableCell>
                                <TableCell sx={headCellSx}>Deleted by</TableCell>
                                <TableCell sx={headCellSx}>Deleted for good</TableCell>
                                <TableCell sx={headCellSx} />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id} hover selected={selected.includes(item.id)}>
                                    <TableCell padding="checkbox" sx={cellSx}>
                                        <Checkbox size="small" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} slotProps={{ input: { 'aria-label': `Select ${item.name}` } }} />
                                    </TableCell>
                                    <TableCell sx={cellSx}>
                                        <RecordName item={item} />
                                    </TableCell>
                                    <TableCell sx={cellSx}>{userName(item.owner)}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{item.deletedAt ? fmtInstant(item.deletedAt) : '—'}</TableCell>
                                    <TableCell sx={cellSx}>{userName(item.deletedBy)}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{item.purgeAt ? fmtInstantDay(item.purgeAt) : 'Never'}</TableCell>
                                    <TableCell sx={{ ...cellSx, textAlign: 'right' }}>
                                        <Button size="small" variant="outlined" disabled={restore.isPending} onClick={() => void runRestore([item.id])} sx={actionButtonSx}>
                                            Restore
                                        </Button>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {items.map((item) => (
                        <Box key={item.id} sx={{ ...surfaceSx, p: 1.5, display: 'flex', gap: 1, alignItems: 'flex-start', minWidth: 0 }}>
                            <Checkbox size="small" checked={selected.includes(item.id)} onChange={() => toggle(item.id)} slotProps={{ input: { 'aria-label': `Select ${item.name}` } }} sx={{ mt: -0.5 }} />
                            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
                                <RecordName item={item} />
                                <Typography sx={{ mt: 0.5, fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                    {`Deleted ${item.deletedAt ? fmtInstant(item.deletedAt) : ''} by ${userName(item.deletedBy)} · Owner ${userName(item.owner)}`}
                                </Typography>
                                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    {item.purgeAt ? `Deleted for good on ${fmtInstantDay(item.purgeAt)}` : 'Kept until restored'}
                                </Typography>
                                <Button size="small" variant="outlined" disabled={restore.isPending} onClick={() => void runRestore([item.id])} sx={{ ...actionButtonSx, mt: 1 }}>
                                    Restore
                                </Button>
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}

            {total > PAGE_SIZE && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, justifyContent: 'flex-end', flexWrap: 'wrap' }}>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{`Page ${page} of ${pages} · ${fmtCount(total)} records`}</Typography>
                    <Button size="small" variant="outlined" disabled={page <= 1} onClick={() => setPage((p) => p - 1)} sx={secondaryButtonSx}>
                        Previous
                    </Button>
                    <Button size="small" variant="outlined" disabled={page >= pages} onClick={() => setPage((p) => p + 1)} sx={secondaryButtonSx}>
                        Next
                    </Button>
                </Box>
            )}

            {settingsOpen && <KeepSettingsDialog onClose={() => setSettingsOpen(false)} />}
        </Box>
    );
}

function RecordName({ item }: { item: RecycleBinItem }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                {item.code && item.code !== item.name ? `${item.code} · ${item.name}` : item.name}
            </Typography>
            {item.secondary && <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{item.secondary}</Typography>}
        </Box>
    );
}

/** How long deleted records stay: Never, or N days then deleted for good. */
function KeepSettingsDialog({ onClose }: { onClose: () => void }) {
    const { query, save, refresh } = useRecycleBinSetting();
    const current = query.data?.value.purgeAfterDays ?? null;
    const [mode, setMode] = useState<'never' | 'days' | null>(null);
    const [days, setDays] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);
    const effectiveMode = mode ?? (current ? 'days' : 'never');
    const effectiveDays = days ?? (current ? String(current) : '90');
    const n = Number(effectiveDays);
    const daysIssue =
        effectiveMode === 'days' && (!/^\d+$/.test(effectiveDays.trim()) || n < PURGE_AFTER_DAYS.min || n > PURGE_AFTER_DAYS.max)
            ? `Enter a whole number of days from ${PURGE_AFTER_DAYS.min} to ${fmtCount(PURGE_AFTER_DAYS.max)}.`
            : null;

    const submit = async () => {
        if (daysIssue) return;
        setError(null);
        try {
            await save.mutateAsync({ purgeAfterDays: effectiveMode === 'days' ? n : null });
            await refresh();
            onClose();
        } catch (err) {
            setError(errorMessage(err));
        }
    };

    return (
        <Dialog open onClose={save.isPending ? undefined : onClose} maxWidth="xs" fullWidth slotProps={{ paper: { sx: phoneDialogPaperSx } }}>
            <DialogTitle sx={{ fontSize: '1rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>How long to keep deleted records</DialogTitle>
            <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                {query.isLoading ? (
                    <Skeleton variant="rounded" height={90} />
                ) : (
                    <RadioGroup value={effectiveMode} onChange={(e) => setMode(e.target.value as 'never' | 'days')}>
                        <FormControlLabel value="never" control={<Radio size="small" />} label="Keep them until someone restores them" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                        <FormControlLabel value="days" control={<Radio size="small" />} label="Delete them for good after" sx={{ '& .MuiFormControlLabel-label': { fontSize: '0.84rem' } }} />
                        <TextField
                            size="small"
                            value={effectiveDays}
                            onChange={(e) => setDays(e.target.value)}
                            disabled={effectiveMode !== 'days'}
                            error={Boolean(daysIssue)}
                            helperText={daysIssue ?? ' '}
                            slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Days' }, input: { endAdornment: <InputAdornment position="end">days</InputAdornment> } }}
                            sx={{ ...inputSx, ml: 4, maxWidth: 200 }}
                        />
                    </RadioGroup>
                )}
                {effectiveMode === 'days' && (
                    <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                        Records deleted longer ago than this are removed for good and can&apos;t be restored, also from the Audit Log. A record another record still points at
                        stays in the bin.
                    </Alert>
                )}
                {error && <Alert severity="error">{error}</Alert>}
            </DialogContent>
            <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                <Button variant="outlined" onClick={onClose} disabled={save.isPending} sx={secondaryButtonSx}>
                    Cancel
                </Button>
                <Button variant="contained" onClick={() => void submit()} disabled={save.isPending || query.isLoading || Boolean(daysIssue)} sx={primaryButtonSx}>
                    Save
                </Button>
            </DialogActions>
        </Dialog>
    );
}
