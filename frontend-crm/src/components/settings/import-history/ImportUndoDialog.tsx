'use client';

import React, { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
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
    LinearProgress,
    Skeleton,
    Table,
    TableBody,
    TableCell,
    TableContainer,
    TableHead,
    TableRow,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import UndoRoundedIcon from '@mui/icons-material/UndoRounded';
import ExpandMoreRoundedIcon from '@mui/icons-material/ExpandMoreRounded';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { IMPORT_HISTORY_KEY, importRunKey, useImportRun, useImportUndoPlan } from '@/hooks/queries/useImportHistory';
import { ApiClientError } from '@/services/apiClient';
import { importHistoryService } from '@/services/importHistory.service';
import {
    isImportUndoActive,
    isImportUndoSettled,
    type ImportRunDetailsDto,
    type ImportRunEntity,
    type ImportUndoPlan,
    type ImportUndoSample,
} from '@/types/importHistory.types';
import { fmtCount } from '@/utils/formats';
import {
    UNDO_OUTCOME_LABEL,
    actionButtonSx,
    cellSx,
    dangerButtonSx,
    entityLabel,
    entityNoun,
    formatWhen,
    headCellSx,
    hintSx,
    sectionTitleSx,
    undoCountsSummary,
} from './importHistoryUi';

/** What an undo never takes back, when the server sends no list (spec §5.5). */
const DEFAULT_NOT_UNDONE = [
    'Dropdown options a product import added (Manufacturer)',
    'Emails, automations and calendar invitations already sent',
    'Email verification already run on imported addresses',
];

type Tone = 'do' | 'keep' | 'info';

/** One line of the plan: a count, what happens, and the records it names (up to 20, visible records only). */
interface PlanLine {
    key: string;
    count: number;
    text: string;
    tone: Tone;
    /**
     * Sample categories this line shows: the API's `samples` keys (backend importUndo.plan.ts: the created record
     * categories other than `ready`, plus `conflicts` for updated records); the first one present wins.
     */
    sampleKeys: string[];
}

const plural = (entity: ImportRunEntity, n: number) => `${fmtCount(n)} ${entityNoun(entity, n)}`;

function createdLines(plan: ImportUndoPlan, entity: ImportRunEntity, deleteChanged: boolean): PlanLine[] {
    const c = plan.created;
    const n = (count: number) => plural(entity, count);
    return [
        { key: 'c-ready', count: c.ready, tone: 'do', text: `Delete ${n(c.ready)} the import added`, sampleKeys: [] },
        {
            key: 'c-changed',
            count: c.changedSince,
            tone: deleteChanged ? 'do' : 'keep',
            text: deleteChanged
                ? `Also delete ${n(c.changedSince)} changed by someone since the import`
                : `${n(c.changedSince)} ${c.changedSince === 1 ? 'was' : 'were'} changed since the import: kept`,
            sampleKeys: ['changedSince'],
        },
        {
            key: 'c-linked',
            count: c.linkedSince,
            tone: 'keep',
            text: `${n(c.linkedSince)} ${c.linkedSince === 1 ? 'has' : 'have'} records linked since: kept`,
            sampleKeys: ['linkedSince'],
        },
        { key: 'c-merged', count: c.merged, tone: 'keep', text: `${n(c.merged)} took part in a merge since: kept (undo the merge first)`, sampleKeys: ['merged'] },
        { key: 'c-converted', count: c.converted, tone: 'keep', text: `${n(c.converted)} converted to a contact and opportunity: kept`, sampleKeys: ['converted'] },
        { key: 'c-already', count: c.alreadyDeleted, tone: 'info', text: `${n(c.alreadyDeleted)} already deleted`, sampleKeys: ['alreadyDeleted'] },
        { key: 'c-noaccess', count: c.noAccess, tone: 'keep', text: `${n(c.noAccess)} you can’t delete: kept`, sampleKeys: ['noAccess'] },
    ];
}

function updatedLines(plan: ImportUndoPlan, entity: ImportRunEntity): PlanLine[] {
    const u = plan.updated;
    const n = (count: number) => plural(entity, count);
    return [
        { key: 'u-ready', count: u.ready, tone: 'do', text: `Put back the old values on ${n(u.ready)} the import updated`, sampleKeys: [] },
        {
            key: 'u-conflicts',
            count: u.conflicts,
            tone: 'keep',
            text: `${n(u.conflicts)} ${u.conflicts === 1 ? 'was' : 'were'} changed since: their newer values are kept`,
            sampleKeys: ['conflicts'],
        },
        { key: 'u-already', count: u.already, tone: 'info', text: `${n(u.already)} already hold their old values`, sampleKeys: [] },
        { key: 'u-noaccess', count: u.noAccess, tone: 'keep', text: `${n(u.noAccess)} you can’t edit: kept`, sampleKeys: [] },
    ];
}

function sideLines(plan: ImportUndoPlan): PlanLine[] {
    const s = plan.side;
    return [
        {
            key: 's-followups',
            count: s.followUpsCancelled,
            tone: 'do',
            text: `${fmtCount(s.followUpsCancelled)} follow-up ${s.followUpsCancelled === 1 ? 'activity is' : 'activities are'} cancelled with ${s.followUpsCancelled === 1 ? 'its record' : 'their records'}`,
            sampleKeys: [],
        },
        {
            key: 's-followups-kept',
            count: s.followUpsKept,
            tone: 'keep',
            text: `${fmtCount(s.followUpsKept)} follow-up ${s.followUpsKept === 1 ? 'activity stays' : 'activities stay'} with ${s.followUpsKept === 1 ? 'its kept record' : 'their kept records'}`,
            sampleKeys: [],
        },
        {
            key: 's-other',
            count: s.otherReverts,
            tone: 'do',
            text: `${fmtCount(s.otherReverts)} ${s.otherReverts === 1 ? 'change' : 'changes'} the import made to other records ${s.otherReverts === 1 ? 'is' : 'are'} put back (fields changed since are kept)`,
            sampleKeys: [],
        },
    ];
}

const TONE_COLOR: Record<Tone, string> = {
    do: 'var(--crm-slate-900)',
    keep: 'var(--crm-amber-700)',
    info: 'var(--mui-palette-text-secondary)',
};

const sampleText = (s: ImportUndoSample) => [s.code, s.name].filter(Boolean).join(' · ') || s.id;

/** One plan line, with a "Show records" toggle when the API named some. */
function PlanLineRow({ line, samples }: { line: PlanLine; samples: ImportUndoSample[] }) {
    const [open, setOpen] = useState(false);
    return (
        <Box component="li" sx={{ py: 0.75, borderBottom: '1px solid var(--mui-palette-border-light)', '&:last-child': { borderBottom: 0 } }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Typography sx={{ flex: '1 1 220px', minWidth: 0, fontSize: '0.84rem', fontWeight: line.tone === 'do' ? 600 : 500, color: TONE_COLOR[line.tone], overflowWrap: 'anywhere' }}>
                    {line.text}
                </Typography>
                {samples.length > 0 && (
                    <Button
                        size="small"
                        onClick={() => setOpen((v) => !v)}
                        aria-expanded={open}
                        endIcon={<ExpandMoreRoundedIcon sx={{ transform: open ? 'rotate(180deg)' : 'none', transition: 'transform 0.15s ease' }} />}
                        sx={{ ...actionButtonSx, minHeight: 32, border: 'none', backgroundColor: 'transparent', px: 1 }}
                    >
                        {open ? 'Hide records' : `Show ${samples.length < line.count ? `${fmtCount(samples.length)} of ` : ''}records`}
                    </Button>
                )}
            </Box>
            {open && (
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
                    {samples.map((s, i) => (
                        <Box component="li" key={`${s.id}-${i}`} sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', overflowWrap: 'anywhere' }}>
                            {sampleText(s)}
                            {s.reason && (
                                <Box component="span" sx={{ color: 'var(--mui-palette-text-secondary)' }}>
                                    {' '}
                                    · {s.reason}
                                </Box>
                            )}
                        </Box>
                    ))}
                </Box>
            )}
        </Box>
    );
}

function PlanSection({ title, lines, samples, used }: { title: string; lines: PlanLine[]; samples: ImportUndoPlan['samples']; used: Set<string> }) {
    const shown = lines.filter((l) => l.count > 0);
    if (shown.length === 0) return null;
    return (
        <Box component="section" aria-label={title} sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            <Typography component="h3" sx={sectionTitleSx}>
                {title}
            </Typography>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                {shown.map((line) => {
                    const key = line.sampleKeys.find((k) => samples[k]?.length);
                    if (key) used.add(key);
                    return <PlanLineRow key={line.key} line={line} samples={key ? samples[key] : []} />;
                })}
            </Box>
        </Box>
    );
}

/** The plan: what the undo deletes, puts back and keeps, the "also delete changed records" choice, and its limits. */
function PlanBody({
    plan,
    entity,
    deleteChanged,
    onDeleteChanged,
    disabled,
}: {
    plan: ImportUndoPlan;
    entity: ImportRunEntity;
    deleteChanged: boolean;
    onDeleteChanged: (value: boolean) => void;
    disabled: boolean;
}) {
    // Sample categories not tied to a line are still shown, at the end.
    const used = new Set<string>();
    const created = <PlanSection title="Records the import added" lines={createdLines(plan, entity, deleteChanged)} samples={plan.samples} used={used} />;
    const updated = <PlanSection title="Records the import updated" lines={updatedLines(plan, entity)} samples={plan.samples} used={used} />;
    const side = <PlanSection title="Also undone" lines={sideLines(plan)} samples={plan.samples} used={used} />;
    const notUndone = plan.notUndone.length ? plan.notUndone : DEFAULT_NOT_UNDONE;
    const changed = plan.created.changedSince;

    return (
        <>
            {created}
            {changed > 0 && (
                <FormControlLabel
                    sx={{ mx: 0, alignItems: 'flex-start', gap: 0.5, '& .MuiFormControlLabel-label': { pt: 0.9 } }}
                    control={<Checkbox size="small" checked={deleteChanged} disabled={disabled} onChange={(e) => onDeleteChanged(e.target.checked)} />}
                    label={
                        <Box>
                            <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>
                                Also delete {plural(entity, changed)} changed since the import
                            </Typography>
                            <Typography sx={hintSx}>
                                Their later changes are lost with them (a deleted record can be restored from the Audit Log). Records with other records linked since
                                are always kept.
                            </Typography>
                        </Box>
                    }
                />
            )}
            {updated}
            {side}
            <ExtraSamples samples={plan.samples} used={used} />
            <Box component="section" aria-label="Not undone" sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
                <Typography component="h3" sx={sectionTitleSx}>
                    What an undo doesn&apos;t take back
                </Typography>
                <Box component="ul" sx={{ m: 0, pl: 2.5, ...hintSx }}>
                    {notUndone.map((line) => (
                        <li key={line}>{line}</li>
                    ))}
                </Box>
            </Box>
            {plan.expiresAt && <Typography sx={hintSx}>This import can be undone until {formatWhen(plan.expiresAt)}.</Typography>}
        </>
    );
}

const humanise = (key: string) => key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());

function ExtraSamples({ samples, used }: { samples: ImportUndoPlan['samples']; used: Set<string> }) {
    const rest = Object.entries(samples).filter(([key, list]) => !used.has(key) && list.length > 0);
    if (rest.length === 0) return null;
    return (
        <Box component="section" aria-label="Other records" sx={{ display: 'flex', flexDirection: 'column', gap: 0.25 }}>
            <Typography component="h3" sx={sectionTitleSx}>
                Other records
            </Typography>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                {rest.map(([key, list]) => (
                    <PlanLineRow key={key} line={{ key, count: list.length, text: humanise(key), tone: 'info', sampleKeys: [key] }} samples={list} />
                ))}
            </Box>
        </Box>
    );
}

/** A running undo: progress, and what it has done so far. */
function UndoProgress({ run, own }: { run: ImportRunDetailsDto; own: boolean }) {
    const percent = run.undoTotal ? Math.min(100, Math.floor((run.undoProcessed / run.undoTotal) * 100)) : 0;
    return (
        <Box role="status" aria-live="polite" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            <LinearProgress
                variant={run.undoStatus === 'queued' || !run.undoTotal ? 'indeterminate' : 'determinate'}
                value={percent}
                aria-label={`Undo progress ${percent}%`}
                sx={{ height: 8, borderRadius: 4, backgroundColor: 'var(--mui-palette-primary-soft)', '& .MuiLinearProgress-bar': { borderRadius: 4 } }}
            />
            <Typography sx={hintSx}>
                {run.undoStatus === 'queued'
                    ? 'Waiting to start…'
                    : run.undoTotal
                    ? `${fmtCount(run.undoProcessed)} of ${fmtCount(run.undoTotal)} done`
                    : 'Undoing…'}
                {run.undoCounts ? ` · ${undoCountsSummary(run.undoCounts)}` : ''}
            </Typography>
            <Typography sx={hintSx}>
                It runs in the background: you can close this, and {own ? 'Your imports (in the import window)' : 'Import history'} shows when it is done.
            </Typography>
        </Box>
    );
}

/** A finished undo: the outcome, and what happened to each item (first 500). */
function UndoResult({ run }: { run: ImportRunDetailsDto }) {
    const severity = run.undoStatus === 'undone' ? 'success' : run.undoStatus === 'undo_failed' ? 'error' : 'warning';
    const headline =
        run.undoStatus === 'undone'
            ? 'Import undone.'
            : run.undoStatus === 'undo_failed'
            ? 'The undo stopped on an error. What was undone stays undone; you can retry the rest.'
            : 'Partly undone. Some records were kept (see why below); what was undone stays undone.';
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.25 }}>
            <Alert severity={severity} sx={{ fontSize: '0.8rem' }}>
                {headline}
                {run.undoCounts ? ` ${undoCountsSummary(run.undoCounts)}.` : ''}
            </Alert>
            {run.undoDetails.length > 0 && (
                <TableContainer sx={{ overflowX: 'auto', maxHeight: 320, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' }}>
                    <Table size="small" stickyHeader sx={{ minWidth: 480 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>Record</TableCell>
                                <TableCell sx={headCellSx}>Result</TableCell>
                                <TableCell sx={headCellSx}>Reason</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {run.undoDetails.map((d, i) => (
                                <TableRow key={`${d.item}-${i}`}>
                                    <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{d.label || d.item}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap', fontWeight: 700 }}>{UNDO_OUTCOME_LABEL[d.outcome] ?? d.outcome}</TableCell>
                                    <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{d.reason || '—'}</TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </Box>
    );
}

function ActionError({ error, fallback }: { error: unknown; fallback: string }) {
    const list = error instanceof ApiClientError ? (error.details?.errors ?? []) : [];
    return (
        <Alert severity={error instanceof ApiClientError && error.status === 409 ? 'warning' : 'error'} sx={{ fontSize: '0.8rem' }}>
            {errorMessage(error, fallback)}
            {list.length > 1 && (
                <Box component="ul" sx={{ m: 0, mt: 0.5, pl: 2.5 }}>
                    {list.map((e, i) => (
                        <li key={i}>{e.message}</li>
                    ))}
                </Box>
            )}
        </Alert>
    );
}

export interface ImportUndoDialogProps {
    importId: string;
    onClose: () => void;
    /**
     * The undo was accepted (202) and runs in the background. The caller then keeps an `ImportUndoWatcher` mounted
     * outside this dialog, which refreshes the module lists when it ends, also after this dialog closed.
     */
    onStarted?: () => void;
    /**
     * The importer undoing their own import (CRM-475: the import result, "Your imports", their Audit Log entry) through
     * /api/import/runs, without the Data admin area; else Admin › Data's route.
     */
    own?: boolean;
}

/**
 * "Undo this import" (DAT-04 PR D), from Admin › Data › Import history and the import's Audit Log entry. Shows the
 * server's plan in plain counts (records deleted, values put back, records kept and why, with the records named), the
 * "also delete records changed since" choice, and what an undo never takes back; then follows the background undo
 * (progress, Stop) and shows its result. Opened on a run whose undo is running, it shows the progress straight away.
 */
export function ImportUndoDialog({ importId, onClose, onStarted, own = false }: ImportUndoDialogProps) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const queryClient = useQueryClient();
    const run = useImportRun(importId, own);
    const [deleteChanged, setDeleteChanged] = useState(false);
    // When this dialog started (or saw) the undo: run data older than that may still show the previous undo status.
    const [startedAt, setStartedAt] = useState<number | null>(null);

    const data = run.data;
    const active = data ? isImportUndoActive(data) : false;
    // Opened on a running undo: its end shows the result, not a new plan.
    const [sawActive, setSawActive] = useState(false);
    if (active && !sawActive) setSawActive(true);
    const following = active || (startedAt !== null && (!data || run.dataUpdatedAt <= startedAt || !isImportUndoSettled(data.undoStatus)));
    const finished = !following && (startedAt !== null || sawActive) && Boolean(data && isImportUndoSettled(data.undoStatus));
    const plan = useImportUndoPlan(importId, Boolean(data) && !following && !finished, own);

    const refreshRun = () => {
        void queryClient.invalidateQueries({ queryKey: importRunKey(importId, own) });
        void queryClient.invalidateQueries({ queryKey: IMPORT_HISTORY_KEY });
    };

    const undo = useMutation({
        mutationFn: () => importHistoryService.undo(importId, { deleteChanged }, own),
        onSuccess: () => {
            setStartedAt(Date.now());
            refreshRun();
            onStarted?.();
        },
    });
    const cancel = useMutation({
        mutationFn: () => importHistoryService.cancelUndo(importId, own),
        onSuccess: () => refreshRun(),
    });

    const entity = data?.entity ?? 'leads';
    const p = plan.data;
    const toDo = p ? p.created.ready + (deleteChanged ? p.created.changedSince : 0) + p.updated.ready + p.side.otherReverts : 0;
    const canConfirm = Boolean(p?.canUndo) && toDo > 0 && !undo.isPending && !following && !finished;
    const resuming = data?.undoStatus === 'partly_undone' || data?.undoStatus === 'undo_failed';
    const confirmLabel = !p
        ? 'Undo import'
        : [
              p.created.ready + (deleteChanged ? p.created.changedSince : 0) > 0 ? `Delete ${fmtCount(p.created.ready + (deleteChanged ? p.created.changedSince : 0))}` : '',
              p.updated.ready > 0 ? `put back ${fmtCount(p.updated.ready)}` : '',
          ]
              .filter(Boolean)
              .join(' and ')
              .replace(/^./, (c) => c.toUpperCase()) || (resuming ? 'Undo the rest' : 'Undo import');

    const title = data ? `Undo ${entityLabel(data.entity)} import${data.fileName ? `: ${data.fileName}` : ''}` : 'Undo import';

    return (
        <Dialog
            open
            onClose={undo.isPending ? undefined : onClose}
            fullScreen={phone}
            maxWidth="sm"
            fullWidth
            aria-labelledby="import-undo-title"
            slotProps={{ paper: { sx: { borderRadius: phone ? 0 : '12px', backgroundColor: 'var(--mui-palette-background-paper)', backgroundImage: 'none' } } }}
        >
            <DialogTitle id="import-undo-title" sx={{ fontWeight: 700, fontSize: '1rem', color: 'var(--crm-slate-900)', pb: 0.5, overflowWrap: 'anywhere' }}>
                {title}
            </DialogTitle>
            <DialogContent dividers sx={{ display: 'flex', flexDirection: 'column', gap: 1.75, px: { xs: 2, sm: 3 }, borderColor: 'var(--mui-palette-border-main)' }}>
                {run.isPending ? (
                    <PlanSkeleton />
                ) : !data ? (
                    <ActionError error={run.error} fallback="Could not load this import." />
                ) : following ? (
                    <UndoProgress run={data} own={own} />
                ) : finished ? (
                    <UndoResult run={data} />
                ) : plan.isPending ? (
                    <PlanSkeleton />
                ) : plan.isError ? (
                    <ActionError error={plan.error} fallback="This import can’t be undone." />
                ) : p ? (
                    <>
                        <Typography sx={{ fontSize: '0.84rem', color: 'var(--crm-slate-900)', lineHeight: 1.6 }}>
                            {resuming
                                ? 'Part of this import was undone already. Undoing again finishes the rest; what was undone stays undone.'
                                : 'The records this import added are deleted (they go to the Recycle Bin and can be restored) and the values it changed are put back. Records someone worked on since are kept, and newer values are never overwritten.'}
                        </Typography>
                        {p.refusal && (
                            <Alert severity="warning" sx={{ fontSize: '0.8rem' }}>
                                {p.refusal.message || 'This import can’t be undone.'}
                            </Alert>
                        )}
                        <PlanBody plan={p} entity={entity} deleteChanged={deleteChanged} onDeleteChanged={setDeleteChanged} disabled={undo.isPending} />
                        {p.canUndo && toDo === 0 && (
                            <Alert severity="info" sx={{ fontSize: '0.8rem' }}>
                                Nothing would be undone now: every record is kept or already undone.
                            </Alert>
                        )}
                    </>
                ) : null}
                {undo.isError && <ActionError error={undo.error} fallback="Could not start the undo." />}
                {cancel.isError && <ActionError error={cancel.error} fallback="Could not stop the undo." />}
            </DialogContent>
            <DialogActions sx={{ px: { xs: 2, sm: 3 }, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                {following && (
                    <Button
                        variant="outlined"
                        sx={{
                            ...actionButtonSx,
                            minHeight: 40,
                            '&:hover': {
                                color: 'var(--mui-palette-error-main)',
                                backgroundColor: 'var(--mui-palette-error-soft)',
                                borderColor: 'var(--mui-palette-error-softBorder)',
                            },
                        }}
                        disabled={cancel.isPending || cancel.isSuccess}
                        startIcon={cancel.isPending ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : undefined}
                        onClick={() => cancel.mutate()}
                    >
                        {cancel.isSuccess ? 'Stopping…' : 'Stop undo'}
                    </Button>
                )}
                <Box sx={{ flex: 1 }} />
                <Button onClick={onClose} variant="outlined" sx={{ ...actionButtonSx, minHeight: 40 }} disabled={undo.isPending}>
                    {following || finished ? 'Close' : 'Cancel'}
                </Button>
                {!following && !finished && (
                    <Button
                        variant="contained"
                        sx={dangerButtonSx}
                        disabled={!canConfirm}
                        startIcon={undo.isPending ? <CircularProgress size={14} sx={{ color: 'inherit' }} /> : <UndoRoundedIcon />}
                        onClick={() => undo.mutate()}
                    >
                        {confirmLabel}
                    </Button>
                )}
            </DialogActions>
        </Dialog>
    );
}

function PlanSkeleton() {
    return (
        <Box aria-busy="true" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
            {[0, 1, 2, 3].map((i) => (
                <Skeleton key={i} height={32} />
            ))}
        </Box>
    );
}
