'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    LinearProgress,
    MenuItem,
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
import FileUploadOutlinedIcon from '@mui/icons-material/FileUploadOutlined';
import HistoryRoundedIcon from '@mui/icons-material/HistoryRounded';
import ManageSearchRoundedIcon from '@mui/icons-material/ManageSearchRounded';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { EmptyState, PillTabs, errorMessage, inputSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useImportHistory } from '@/hooks/queries/useImportHistory';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { usePermissions } from '@/hooks/usePermissions';
import { isImportUndoActive, type ImportRunDetailsDto, type ImportRunDto, type ImportRunEntity, type ImportRunStatus } from '@/types/importHistory.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { ImportRunDetailsDialog } from './ImportRunDetailsDialog';
import { ImportStatusPill } from './ImportStatusPill';
import { ImportUndoDialog } from './ImportUndoDialog';
import { ImportUndoWatcher } from './ImportUndoWatcher';
import {
    IMPORT_HISTORY_MODULES,
    STATUS_OPTIONS,
    actionButtonSx,
    cellSx,
    countsSummary,
    entityLabel,
    formatWhen,
    headCellSx,
    hintSx,
    importUndoOffer,
    modeLabel,
    runByName,
    undoCountsSummary,
    type ImportUndoOffer,
} from './importHistoryUi';

type ModuleTab = 'all' | ImportRunEntity;

/** A user of the "Imported by" filter. */
interface UserOption {
    username: string;
    name: string;
}

const linkActionSx = { ...actionButtonSx, textDecoration: 'none' } as const;

/** The Audit Log filtered to everything one import wrote (its id is the entries' request id). */
const auditLogHref = (id: string) => `${ROUTES.AUDIT_LOG}?requestId=${encodeURIComponent(id)}`;

/**
 * Admin › Data › Import history (DAT-04 PR A, Jira CRM-261): every bulk import of the CRM modules (and, for admins who
 * also hold the Users area, the user imports of Admin › Users › Bulk add), newest first: when, who, which module and
 * file, what it did, its counts and status, with Details (options, column mapping, rows not imported) and a link to
 * the Audit Log entries it wrote, and "Undo this import" (PR D) within 30 days for admins with the module's Delete / Edit
 * rights. Undos run in the background: a progress card shows each one, and an `ImportUndoWatcher` per undo (held
 * here, above the dialogs) refreshes the module's lists when it ends.
 *
 * `?import=<id>` (the import results' "Open in Import history") opens that import's details.
 */
export function ImportHistoryView() {
    useDisplayFormats();
    const theme = useTheme();
    const compact = useMediaQuery(theme.breakpoints.down('md'));
    const router = useRouter();
    const { user } = useAuth();
    const { users } = useMasterData();
    const canSeeUsers = hasAdminArea(user, 'users');
    const canOpenAuditLog = hasAdminArea(user, 'monitoring');

    const [moduleTab, setModuleTab] = useState<ModuleTab>('all');
    const [requestedBy, setRequestedBy] = useState<string | null>(null);
    const [status, setStatus] = useState<ImportRunStatus | ''>('');
    const [detailsId, setDetailsId] = useState<string | null>(null);
    const [undoId, setUndoId] = useState<string | null>(null);
    // Undos followed on this page (started here, or seen running in the list) until they end.
    const [watched, setWatched] = useState<string[]>([]);
    const [settledNotice, setSettledNotice] = useState<ImportRunDetailsDto | null>(null);
    const { can } = usePermissions();

    // `?import=<id>`: open that import's details once, then take the link off the address.
    const params = useSearchParams();
    const linkedImport = params.get('import');
    const [usedLink, setUsedLink] = useState<string | null>(null);
    if (linkedImport !== usedLink) {
        setUsedLink(linkedImport);
        if (linkedImport) setDetailsId(linkedImport);
    }
    useEffect(() => {
        if (linkedImport) router.replace(ROUTES.ADMIN_IMPORT_HISTORY, { scroll: false });
    }, [linkedImport, router]);

    const tabs = useMemo(
        () => [
            { key: 'all' as ModuleTab, label: 'All modules' },
            ...IMPORT_HISTORY_MODULES.map((m) => ({ key: m as ModuleTab, label: entityLabel(m) })),
            ...(canSeeUsers ? [{ key: 'users' as ModuleTab, label: 'Users' }] : []),
        ],
        [canSeeUsers]
    );

    const userOptions = useMemo<UserOption[]>(
        () => [...users].map((u) => ({ username: u.username, name: u.name || u.username })).sort((a, b) => a.name.localeCompare(b.name)),
        [users]
    );
    const userNames = useMemo(() => new Map(userOptions.map((u) => [u.username.toLowerCase(), u.name])), [userOptions]);
    const selectedUser = requestedBy ? (userOptions.find((u) => u.username === requestedBy) ?? { username: requestedBy, name: requestedBy }) : null;

    const query = useImportHistory({ entity: moduleTab === 'all' ? null : moduleTab, requestedBy, status: status || null });
    const items = useMemo(() => (query.data?.pages ?? []).flatMap((p) => p.items), [query.data]);
    const filtered = moduleTab !== 'all' || Boolean(requestedBy) || Boolean(status);
    const undoing = useMemo(() => items.filter(isImportUndoActive), [items]);

    // A running undo in the list is followed until it ends, even once a filter hides it.
    const runningKey = undoing.map((r) => r.id).join(',');
    const [seenRunning, setSeenRunning] = useState('');
    if (runningKey !== seenRunning) {
        setSeenRunning(runningKey);
        const add = undoing.map((r) => r.id).filter((id) => !watched.includes(id));
        if (add.length) setWatched([...watched, ...add]);
    }
    const watch = useCallback((id: string) => setWatched((prev) => (prev.includes(id) ? prev : [...prev, id])), []);
    const onUndoSettled = useCallback((run: ImportRunDetailsDto) => {
        setWatched((prev) => prev.filter((id) => id !== run.id));
        setSettledNotice(run);
    }, []);
    const offerFor = (run: ImportRunDto) => importUndoOffer(run, can);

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
                    <FileUploadOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Import History
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        Every bulk import from a spreadsheet: who imported which file into which module, what it added, skipped or failed, and why. Open
                        Details for the column mapping and the rows that were not imported, or the Audit Log for every change an import made. An import can be
                        undone for 30 days.
                    </Typography>
                </Box>
            </Box>

            <PillTabs
                items={tabs}
                value={moduleTab}
                onChange={setModuleTab}
                sx={{ p: 0.5, borderRadius: '10px', backgroundColor: 'var(--mui-palette-background-subtle)', border: '1px solid var(--mui-palette-border-main)' }}
            />

            <Box sx={{ display: 'flex', gap: 1.25, flexWrap: 'wrap', alignItems: 'center' }}>
                <Autocomplete
                    size="small"
                    options={userOptions}
                    value={selectedUser}
                    onChange={(_, option) => setRequestedBy(option?.username ?? null)}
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
                    renderInput={(p) => <TextField {...p} label="Imported by" placeholder="Anyone" />}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 260 }, minWidth: 0 }}
                />
                <TextField
                    select
                    size="small"
                    label="Status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as ImportRunStatus | '')}
                    sx={{ ...inputSx, width: { xs: '100%', sm: 200 } }}
                >
                    <MenuItem value="">Any status</MenuItem>
                    {STATUS_OPTIONS.map((o) => (
                        <MenuItem key={o.value} value={o.value}>
                            {o.label}
                        </MenuItem>
                    ))}
                </TextField>
                {filtered && (
                    <Button
                        variant="outlined"
                        sx={actionButtonSx}
                        onClick={() => {
                            setModuleTab('all');
                            setRequestedBy(null);
                            setStatus('');
                        }}
                    >
                        Clear filters
                    </Button>
                )}
            </Box>

            {settledNotice && (
                <Alert
                    severity={settledNotice.undoStatus === 'undone' ? 'success' : settledNotice.undoStatus === 'undo_failed' ? 'error' : 'warning'}
                    onClose={() => setSettledNotice(null)}
                    sx={{ borderRadius: '10px', fontSize: '0.8rem' }}
                    action={
                        <Button size="small" variant="outlined" sx={actionButtonSx} onClick={() => setDetailsId(settledNotice.id)}>
                            Details
                        </Button>
                    }
                >
                    {entityLabel(settledNotice.entity)} import
                    {settledNotice.undoStatus === 'undone' ? ' undone' : settledNotice.undoStatus === 'undo_failed' ? ': the undo failed' : ' partly undone'}
                    {settledNotice.undoCounts ? `: ${undoCountsSummary(settledNotice.undoCounts)}.` : '.'}
                </Alert>
            )}

            {undoing.map((run) => (
                <UndoProgressCard key={run.id} run={run} onOpen={() => setUndoId(run.id)} />
            ))}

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
                    {errorMessage(query.error, 'Could not load the import history.')}
                </Alert>
            ) : query.isPending ? (
                <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} variant="rounded" height={48} sx={{ borderRadius: '8px' }} />
                    ))}
                </Box>
            ) : items.length === 0 ? (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<HistoryRoundedIcon sx={{ fontSize: 40 }} />}
                        title={filtered ? 'No import matches these filters' : 'No imports yet'}
                        description={
                            filtered
                                ? 'Pick another module, user or status, or clear the filters.'
                                : 'Imports started from a module’s Import button appear here once they start, with their outcome.'
                        }
                    />
                </Box>
            ) : compact ? (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                    {items.map((run) => (
                        <RunCard
                            key={run.id}
                            run={run}
                            byName={runByName(run, userNames)}
                            canOpenAuditLog={canOpenAuditLog}
                            onDetails={() => setDetailsId(run.id)}
                            undoOffer={offerFor(run)}
                            onUndo={() => setUndoId(run.id)}
                        />
                    ))}
                </Box>
            ) : (
                <TableContainer sx={{ ...surfaceSx, overflowX: 'auto', minWidth: 0 }}>
                    <Table size="small" sx={{ minWidth: 980 }} aria-label="Imports">
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>When</TableCell>
                                <TableCell sx={headCellSx}>Who</TableCell>
                                <TableCell sx={headCellSx}>Module</TableCell>
                                <TableCell sx={headCellSx}>File</TableCell>
                                <TableCell sx={headCellSx}>Mode</TableCell>
                                <TableCell sx={{ ...headCellSx, textAlign: 'right' }}>Added / Updated / Skipped / Failed</TableCell>
                                <TableCell sx={headCellSx}>Status</TableCell>
                                <TableCell sx={headCellSx}>Actions</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {items.map((run) => (
                                <RunRow
                                    key={run.id}
                                    run={run}
                                    byName={runByName(run, userNames)}
                                    canOpenAuditLog={canOpenAuditLog}
                                    onDetails={() => setDetailsId(run.id)}
                                    undoOffer={offerFor(run)}
                                    onUndo={() => setUndoId(run.id)}
                                />
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}

            {query.isError && items.length > 0 && <Alert severity="warning">{errorMessage(query.error, 'Could not refresh the import history.')}</Alert>}

            {query.hasNextPage && (
                <Box sx={{ display: 'flex', justifyContent: 'center' }}>
                    <Button variant="outlined" onClick={() => void query.fetchNextPage()} disabled={query.isFetchingNextPage} sx={actionButtonSx}>
                        {query.isFetchingNextPage ? 'Loading…' : 'Load more'}
                    </Button>
                </Box>
            )}

            {detailsId && (
                <ImportRunDetailsDialog
                    id={detailsId}
                    onClose={() => setDetailsId(null)}
                    undoOffer={offerFor}
                    onUndo={(id) => {
                        setDetailsId(null);
                        setUndoId(id);
                    }}
                />
            )}
            {undoId && <ImportUndoDialog importId={undoId} onClose={() => setUndoId(null)} onStarted={() => watch(undoId)} />}
            {watched.map((id) => (
                <ImportUndoWatcher key={id} importId={id} onSettled={onUndoSettled} />
            ))}
        </Box>
    );
}

function ModeCell({ run }: { run: ImportRunDto }) {
    const mode = modeLabel(run);
    return (
        <>
            <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)' }}>{mode.title}</Typography>
            {mode.detail && <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>{mode.detail}</Typography>}
        </>
    );
}

function StatusCell({ run }: { run: ImportRunDto }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-start', gap: 0.5 }}>
            <ImportStatusPill status={run.status} />
            {run.undoStatus && <ImportStatusPill status={run.status} undoStatus={run.undoStatus} />}
            {(run.status === 'running' || run.status === 'queued') && run.total > 0 && (
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)', whiteSpace: 'nowrap' }}>
                    {fmtCount(run.processed)} of {fmtCount(run.total)} rows
                </Typography>
            )}
        </Box>
    );
}

interface RunProps {
    run: ImportRunDto;
    canOpenAuditLog: boolean;
    onDetails: () => void;
    undoOffer: ImportUndoOffer;
    onUndo: () => void;
}

function RunActions({ run, canOpenAuditLog, onDetails, undoOffer, onUndo }: RunProps) {
    return (
        <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
            <Button size="small" variant="outlined" sx={actionButtonSx} onClick={onDetails}>
                Details
            </Button>
            {undoOffer && (
                <Button size="small" variant="outlined" sx={actionButtonSx} startIcon={<UndoRoundedIcon />} onClick={onUndo}>
                    {undoOffer.label}
                </Button>
            )}
            {canOpenAuditLog && run.entity !== 'users' && (
                <Button size="small" variant="outlined" component={Link} href={auditLogHref(run.id)} startIcon={<ManageSearchRoundedIcon />} sx={linkActionSx}>
                    Audit log
                </Button>
            )}
        </Box>
    );
}

const counts = (run: ImportRunDto) => `${fmtCount(run.created)} / ${fmtCount(run.updated)} / ${fmtCount(run.skipped)} / ${fmtCount(run.failed)}`;

function RunRow({ byName, ...props }: RunProps & { byName: string }) {
    const { run } = props;
    return (
        <TableRow hover sx={{ '&:hover': { backgroundColor: 'var(--mui-palette-background-hover)' }, '&:last-child td': { borderBottom: 0 } }}>
            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{formatWhen(run.createdAt)}</TableCell>
            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{byName}</TableCell>
            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{entityLabel(run.entity)}</TableCell>
            <TableCell sx={{ ...cellSx, maxWidth: 220, overflowWrap: 'anywhere' }}>{run.fileName || '—'}</TableCell>
            <TableCell sx={{ ...cellSx, minWidth: 150 }}>
                <ModeCell run={run} />
            </TableCell>
            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap', textAlign: 'right' }}>
                {counts(run)}
                <Typography component="span" sx={{ display: 'block', fontSize: '0.72rem', color: 'var(--mui-palette-text-muted)' }}>
                    of {fmtCount(run.total)} rows
                </Typography>
            </TableCell>
            <TableCell sx={cellSx}>
                <StatusCell run={run} />
            </TableCell>
            <TableCell sx={{ ...cellSx, py: 0.75 }}>
                <RunActions {...props} />
            </TableCell>
        </TableRow>
    );
}

/** One import as a card (below the md breakpoint, where the table's columns don't fit). */
function RunCard({ byName, ...props }: RunProps & { byName: string }) {
    const { run } = props;
    const mode = modeLabel(run);
    return (
        <Box sx={{ ...surfaceSx, p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, flexWrap: 'wrap' }}>
                <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {entityLabel(run.entity)}
                        {run.fileName ? ` · ${run.fileName}` : ''}
                    </Typography>
                    <Typography sx={hintSx}>
                        {formatWhen(run.createdAt)} · {byName}
                    </Typography>
                </Box>
                <StatusCell run={run} />
            </Box>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)' }}>
                {mode.title}
                {mode.detail ? ` · ${mode.detail}` : ''}
            </Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', fontWeight: 600 }}>
                {countsSummary(run)}
                <Box component="span" sx={{ fontWeight: 400, color: 'var(--mui-palette-text-secondary)' }}>
                    {' '}
                    of {fmtCount(run.total)} rows
                </Box>
            </Typography>
            <RunActions {...props} />
        </Box>
    );
}

/** A running "Undo this import": progress, and a way back into its dialog (Stop, result). */
function UndoProgressCard({ run, onOpen }: { run: ImportRunDto; onOpen: () => void }) {
    const percent = run.undoTotal ? Math.min(100, Math.floor((run.undoProcessed / run.undoTotal) * 100)) : 0;
    return (
        <Box role="status" aria-live="polite" sx={{ ...surfaceSx, p: 1.5, display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <UndoRoundedIcon sx={{ fontSize: 18, color: 'var(--crm-text-blue-600)' }} />
                <Typography sx={{ flex: '1 1 200px', minWidth: 0, fontSize: '0.84rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    Undoing the {entityLabel(run.entity)} import{run.fileName ? ` of ${run.fileName}` : ''}
                </Typography>
                <Button size="small" variant="outlined" sx={actionButtonSx} onClick={onOpen}>
                    Open
                </Button>
            </Box>
            <LinearProgress
                variant={run.undoStatus === 'queued' || !run.undoTotal ? 'indeterminate' : 'determinate'}
                value={percent}
                aria-label={`Undo progress ${percent}%`}
                sx={{ height: 6, borderRadius: 3, backgroundColor: 'var(--mui-palette-primary-soft)', '& .MuiLinearProgress-bar': { borderRadius: 3 } }}
            />
            <Typography sx={hintSx}>
                {run.undoStatus === 'queued' ? 'Waiting to start…' : run.undoTotal ? `${fmtCount(run.undoProcessed)} of ${fmtCount(run.undoTotal)} done` : 'Undoing…'}
            </Typography>
        </Box>
    );
}
