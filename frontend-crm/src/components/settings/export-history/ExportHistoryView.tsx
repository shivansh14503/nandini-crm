'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    FormControlLabel,
    Skeleton,
    Switch,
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
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import { EmptyState, PillTabs, errorMessage, inputSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { actionButtonSx, cellSx, formatWhen, headCellSx } from '@/components/settings/import-history/importHistoryUi';
import { useExportHistory } from '@/hooks/queries/useExportHistory';
import { useMasterData } from '@/hooks/queries/useMasterData';
import type { ExportHistoryItem } from '@/services/exportHistory.service';
import { CRM_MODULE_KEYS, moduleNavLabel } from '@/types/formConfig.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';

interface UserOption {
    username: string;
    name: string;
}

/** The lists that export (every CRM module, plus Documents), in navbar order. */
const MODULE_TABS: { key: string; label: string }[] = [
    { key: 'all', label: 'All modules' },
    ...CRM_MODULE_KEYS.map((key) => ({ key, label: moduleNavLabel(key) })),
    { key: 'documents', label: 'Documents' },
    { key: 'files', label: 'Files (ZIP)' },
];

const cutPillSx = (role: boolean) => ({
    display: 'inline-flex',
    alignItems: 'center',
    px: 1,
    py: 0.25,
    borderRadius: '12px',
    fontSize: '0.72rem',
    fontWeight: 700,
    whiteSpace: 'nowrap',
    backgroundColor: role ? 'var(--mui-palette-warning-soft)' : 'var(--mui-palette-background-subtle)',
    color: role ? 'var(--mui-palette-warning-main)' : 'var(--mui-palette-text-secondary)',
    border: `1px solid ${role ? 'var(--mui-palette-warning-softBorder)' : 'var(--mui-palette-border-main)'}`,
});

/** "500 of 1,200 rows" / "1,200 rows". */
const rowsText = (item: ExportHistoryItem) => {
    // A File Export (CRM-345) counts files, not rows.
    const [one, many] = item.format === 'zip' ? ['file', 'files'] : ['row', 'rows'];
    return item.truncated ? `${fmtCount(item.rows)} of ${fmtCount(item.total)} ${many}` : `${fmtCount(item.rows)} ${item.rows === 1 ? one : many}`;
};

/** What was exported and how: `Filtered list · Excel · Sales fields`. */
const selectionText = (item: ExportHistoryItem) =>
    [
        item.selection === 'ids' ? 'Selected records' : item.selection === 'view' ? 'Filtered list' : '',
        item.format === 'xlsx' ? 'Excel' : item.format === 'csv' ? 'CSV' : item.format === 'pdf' ? 'PDF' : item.format === 'zip' ? 'Password-protected ZIP' : '',
        item.fieldSet ?? '',
    ]
        .filter(Boolean)
        .join(' · ') || '—';

function CutPill({ item }: { item: ExportHistoryItem }) {
    if (!item.truncated) return null;
    return <Box component="span" sx={cutPillSx(item.limitedBy === 'role')}>{item.limitedBy === 'role' ? 'Role limit' : 'Cut short'}</Box>;
}

/**
 * Admin › Data › Export history (DAT-05 PR A, Jira CRM-262): every export from a list, newest first, read from the
 * Audit Log (EXPORT entries): when, who, which module, how many rows of how many matching, whether a selection or the
 * filtered list, and whether a role's export limit (Admin › Roles) or the system limit cut it short.
 */
export function ExportHistoryView() {
    useDisplayFormats();
    const theme = useTheme();
    const compact = useMediaQuery(theme.breakpoints.down('md'));
    const { users } = useMasterData();
    const [module, setModule] = useState('all');
    const [user, setUser] = useState<string | null>(null);
    const [from, setFrom] = useState('');
    const [to, setTo] = useState('');
    const [cutOnly, setCutOnly] = useState(false);

    const userOptions = useMemo<UserOption[]>(
        () => [...users].map((u) => ({ username: u.username, name: u.name || u.username })).sort((a, b) => a.name.localeCompare(b.name)),
        [users]
    );
    const names = useMemo(() => new Map(userOptions.map((u) => [u.username.toLowerCase(), u.name])), [userOptions]);
    const nameOf = (username: string) => names.get(username.toLowerCase()) ?? username;
    const selectedUser = user ? (userOptions.find((u) => u.username === user) ?? { username: user, name: user }) : null;
    const badRange = Boolean(from && to && from > to);

    const query = useExportHistory({ module: module === 'all' ? null : module, user, from: from || null, to: badRange ? null : to || null, truncated: cutOnly });
    const items = useMemo(() => (query.data?.pages ?? []).flatMap((p) => p.items), [query.data]);
    const filtered = module !== 'all' || Boolean(user) || Boolean(from) || Boolean(to) || cutOnly;

    const clear = () => {
        setModule('all');
        setUser(null);
        setFrom('');
        setTo('');
        setCutOnly(false);
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0, pb: 2 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start' }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <FileDownloadOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Export History
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        Every export from a list: who exported how many rows of which module, and when. Who may export is each role’s Export permission, and
                        how many rows one export may hold is its export limit, both in Admin › Roles.
                    </Typography>
                </Box>
            </Box>

            <PillTabs
                items={MODULE_TABS}
                value={module}
                onChange={setModule}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />

            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Autocomplete
                    size="small"
                    options={userOptions}
                    value={selectedUser}
                    onChange={(_, option) => setUser(option?.username ?? null)}
                    getOptionLabel={(o) => o.name}
                    isOptionEqualToValue={(a, b) => a.username === b.username}
                    noOptionsText="No user matches"
                    renderOption={({ key, ...props }, o) => (
                        <Box component="li" key={key} {...props}>
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{o.name}</Typography>
                                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{o.username}</Typography>
                            </Box>
                        </Box>
                    )}
                    renderInput={(p) => <TextField {...p} label="Exported by" placeholder="Anyone" />}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 240 }, minWidth: 0 }}
                />
                <TextField
                    type="date"
                    size="small"
                    label="From"
                    value={from}
                    onChange={(e) => setFrom(e.target.value)}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={{ ...inputSx, width: { xs: 'calc(50% - 5px)', sm: 170 } }}
                />
                <TextField
                    type="date"
                    size="small"
                    label="To"
                    value={to}
                    onChange={(e) => setTo(e.target.value)}
                    error={badRange}
                    slotProps={{ inputLabel: { shrink: true } }}
                    sx={{ ...inputSx, width: { xs: 'calc(50% - 5px)', sm: 170 } }}
                />
                <FormControlLabel
                    control={<Switch size="small" checked={cutOnly} onChange={(e) => setCutOnly(e.target.checked)} />}
                    label="Only exports cut short"
                    sx={{ ml: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--crm-slate-700)' } }}
                />
                {filtered && (
                    <Button variant="outlined" sx={actionButtonSx} onClick={clear}>
                        Clear filters
                    </Button>
                )}
            </Box>
            {badRange && <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)', mt: -1 }}>The end date is before the start date.</Typography>}

            {query.isError && items.length === 0 ? (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={actionButtonSx} onClick={() => void query.refetch()} disabled={query.isFetching}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(query.error, 'Could not load the export history.')}
                </Alert>
            ) : query.isPending ? (
                <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} variant="rounded" height={44} sx={{ borderRadius: '8px' }} />
                    ))}
                </Box>
            ) : items.length === 0 ? (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<HistoryRoundedIcon sx={{ fontSize: 40 }} />}
                        title={filtered ? 'No export matches these filters' : 'No exports yet'}
                        description={filtered ? 'Pick another module, user or dates, or clear the filters.' : 'Exports from a list’s Export button appear here.'}
                    />
                </Box>
            ) : compact ? (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {items.map((item) => (
                        <Box key={item.id} sx={{ ...surfaceSx, p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.5, minWidth: 0 }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                <Typography sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)' }}>{item.moduleLabel}</Typography>
                                <CutPill item={item} />
                            </Box>
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)' }}>{`${rowsText(item)} · ${selectionText(item)}`}</Typography>
                            <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                {`${nameOf(item.user)}${item.impersonatedBy ? ` (signed in as, by ${nameOf(item.impersonatedBy)})` : ''} · ${formatWhen(item.at)}`}
                            </Typography>
                        </Box>
                    ))}
                </Box>
            ) : (
                <TableContainer sx={{ ...surfaceSx, overflowX: 'auto', minWidth: 0 }}>
                    <Table size="small" sx={{ minWidth: 860 }} aria-label="Exports">
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>When</TableCell>
                                <TableCell sx={headCellSx}>Who</TableCell>
                                <TableCell sx={headCellSx}>Module</TableCell>
                                <TableCell sx={{ ...headCellSx, textAlign: 'right' }}>Rows</TableCell>
                                <TableCell sx={headCellSx}>What</TableCell>
                                <TableCell sx={headCellSx}>Limit</TableCell>
                                <TableCell sx={headCellSx}>IP address</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((item) => (
                                <TableRow key={item.id} hover>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{formatWhen(item.at)}</TableCell>
                                    <TableCell sx={cellSx}>
                                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{nameOf(item.user)}</Typography>
                                        <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>
                                            {[item.role, item.impersonatedBy ? `signed in as, by ${nameOf(item.impersonatedBy)}` : null].filter(Boolean).join(' · ')}
                                        </Typography>
                                    </TableCell>
                                    <TableCell sx={cellSx}>{item.moduleLabel}</TableCell>
                                    <TableCell sx={{ ...cellSx, textAlign: 'right', whiteSpace: 'nowrap' }}>{rowsText(item)}</TableCell>
                                    <TableCell sx={cellSx}>{selectionText(item)}</TableCell>
                                    <TableCell sx={cellSx}>{item.truncated ? <CutPill item={item} /> : '—'}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{item.ipAddress ?? '—'}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}

            {query.isError && items.length > 0 && <Alert severity="warning">{errorMessage(query.error, 'Could not refresh the export history.')}</Alert>}

            {query.hasNextPage && (
                <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                    <Button variant="outlined" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} sx={actionButtonSx}>
                        {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                </Box>
            )}
        </Box>
    );
}
