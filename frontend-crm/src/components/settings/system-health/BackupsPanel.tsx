'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import BackupOutlinedIcon from '@mui/icons-material/BackupOutlined';
import DifferenceOutlinedIcon from '@mui/icons-material/DifferenceOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import { ClampedText } from '@/components/common/ClampedText';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { TONES } from '@/components/settings/audit-log/auditLogUi';
import { useBackupStatus, useHealthWarningsSetting } from '@/hooks/queries/useSystemHealth';
import {
    BACKUP_TYPE_LABELS,
    DRILL_OVERDUE_DAYS,
    RESTORE_DRILL_RESULT_LABELS,
    RESTORE_DRILL_STEPS,
    type BackupDto,
    type BackupStatus,
    type RestoreDrillDto,
} from '@/types/systemHealth.types';
import { fmtDay, fmtInstant } from '@/utils/formats';
import { RestoreDrillDialog } from './RestoreDrillDialog';
import { useNow } from '@/hooks/useNow';
import { Ago, cellSx, formatBytes, headCellSx, hintSx, hoursLabel, minutesLabel, monoSx, PanelSkeleton, SectionCard, SectionUnavailable, Tile, tookLabel, TonePill, WarningsList } from './systemHealthUi';

type Notify = (message: string, severity?: 'success' | 'error') => void;

/** Whether the last full backup is too old, also once it became so on a page left open (as the API's `backupLevel`). */
function isStaleAt(b: BackupStatus, now: number): boolean {
    if (!b.available || b.level === 'unknown') return false;
    return b.level === 'stale' || (b.lastFull !== null && now - Date.parse(b.lastFull.finishedAt) > b.maxAgeHours * 3_600_000);
}

/** The headline: is the last full backup recent enough? `warningsOn`: the hourly check raises backup warnings. */
function StatusBanner({ b, stale, warningsOn }: { b: BackupStatus; stale: boolean; warningsOn: boolean }) {
    const now = useNow().getTime();
    if (!b.available || b.level === 'unknown') {
        return <SectionUnavailable what="the backup history (msdb)" reason={b.reason} hint={b.hint} />;
    }
    if (stale) {
        return (
            <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.82rem' }}>
                <strong>{b.lastFull ? `No full backup for ${hoursLabel((now - Date.parse(b.lastFull.finishedAt)) / 3_600_000)}` : 'No full backup on record'}</strong>. A full
                backup is expected at least every {b.maxAgeHours} hours. Check the backup job on the SQL Server (SQL Agent job, Windows Task Scheduler or the
                backup tool) and that its disk has room.
            </Alert>
        );
    }
    return (
        <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.82rem' }}>
            <strong>
                Last full backup <Ago iso={b.lastFull?.finishedAt} />
            </strong>.{' '}
            {warningsOn
                ? `Admins are warned when it is over ${b.maxAgeHours} hours old.`
                : 'Backup warnings are turned off in Warning settings, so nobody is told if backups stop.'}
        </Alert>
    );
}

function backupHint(backup: BackupDto): React.ReactNode {
    return (
        <>
            {fmtInstant(backup.finishedAt)}
            <br />
            {formatBytes(backup.compressedBytes ?? backup.sizeBytes)}
            {backup.compressedBytes !== null && backup.compressedBytes < backup.sizeBytes ? ` (${formatBytes(backup.sizeBytes)} before compression)` : ''}
        </>
    );
}

function BackupTile({ label, backup, icon, none, stale }: { label: string; backup: BackupDto | null; icon: React.ReactNode; none: string; stale?: boolean }) {
    return backup ? (
        <Tile label={label} value={<Ago iso={backup.finishedAt} />} hint={backupHint(backup)} icon={icon} tone={stale ? 'error' : backup.damaged ? 'warning' : undefined} />
    ) : (
        <Tile label={label} value="None" hint={none} icon={icon} tone={stale ? 'error' : 'neutral'} />
    );
}

function RecentBackupsCard({ b }: { b: BackupStatus }) {
    return (
        <SectionCard title="Recent backups" subtitle="The last 30 backups of this database in SQL Server's backup history." padded={b.recent.length === 0}>
            {b.recent.length === 0 ? (
                <Typography sx={hintSx}>No backups on record.</Typography>
            ) : (
                <TableContainer sx={{ overflowX: 'auto' }}>
                    <Table size="small" sx={{ minWidth: 760 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>Type</TableCell>
                                <TableCell sx={headCellSx}>Finished</TableCell>
                                <TableCell sx={headCellSx}>Took</TableCell>
                                <TableCell sx={headCellSx} align="right">
                                    Size
                                </TableCell>
                                <TableCell sx={headCellSx}>Device</TableCell>
                                <TableCell sx={headCellSx} />
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {b.recent.map((r) => (
                                <TableRow key={`${r.type}:${r.finishedAt}:${r.device ?? ''}`}>
                                    <TableCell sx={{ ...cellSx, color: 'var(--crm-slate-900)', fontWeight: 600, whiteSpace: 'nowrap' }}>{BACKUP_TYPE_LABELS[r.type] ?? r.type}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>
                                        {fmtInstant(r.finishedAt)}
                                        <Box component="span" sx={{ display: 'block', ...hintSx, fontSize: '0.7rem' }}>
                                            <Ago iso={r.finishedAt} />
                                        </Box>
                                    </TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{tookLabel(r.startedAt, r.finishedAt)}</TableCell>
                                    <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                        {formatBytes(r.compressedBytes ?? r.sizeBytes)}
                                    </TableCell>
                                    <TableCell sx={{ ...cellSx, ...monoSx, minWidth: 200, wordBreak: 'break-all', color: 'var(--mui-palette-text-secondary)' }}>{r.device ?? '—'}</TableCell>
                                    <TableCell sx={cellSx}>
                                        <Box sx={{ display: 'flex', gap: 0.5, flexWrap: 'wrap' }}>
                                            {r.copyOnly && (
                                                <TonePill tone={TONES.info} title="Taken outside the regular backup chain (COPY_ONLY)">
                                                    Copy only
                                                </TonePill>
                                            )}
                                            {r.damaged && (
                                                <TonePill tone={TONES.error} title="SQL Server marked this backup as damaged">
                                                    Damaged
                                                </TonePill>
                                            )}
                                        </Box>
                                    </TableCell>
                                </TableRow>
                            ))}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </SectionCard>
    );
}

const STEP_COUNT = RESTORE_DRILL_STEPS.length;

function ResultPill({ result }: { result: RestoreDrillDto['result'] }) {
    return <TonePill tone={result === 'passed' ? TONES.success : TONES.error}>{RESTORE_DRILL_RESULT_LABELS[result] ?? result}</TonePill>;
}

function DrillsCard({ b, onLog }: { b: BackupStatus; onLog: () => void }) {
    const { last, recent, overdue } = b.drills;
    return (
        <SectionCard
            title="Restore drills"
            subtitle={`A backup is only as good as a restore from it. Try one on a test database at least every ${DRILL_OVERDUE_DAYS} days.`}
            action={
                <Button variant="contained" startIcon={<AddRoundedIcon />} onClick={onLog} sx={{ ...primaryButtonSx, minHeight: 40 }}>
                    Log a restore drill
                </Button>
            }
        >
            <Box sx={{ display: 'grid', gap: 2.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 1fr) minmax(0, 1fr)' } }}>
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)', mb: 0.75 }}>Checklist</Typography>
                    <Box component="ol" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                        {RESTORE_DRILL_STEPS.map((step, i) => (
                            <Box component="li" key={step.key} sx={{ display: 'flex', gap: 1, alignItems: 'flex-start', fontSize: '0.8rem', color: 'var(--crm-slate-700)', lineHeight: 1.5 }}>
                                <Box
                                    component="span"
                                    aria-hidden
                                    sx={{
                                        width: 22,
                                        height: 22,
                                        flexShrink: 0,
                                        borderRadius: '50%',
                                        display: 'inline-flex',
                                        alignItems: 'center',
                                        justifyContent: 'center',
                                        fontSize: '0.7rem',
                                        fontWeight: 700,
                                        color: 'var(--crm-text-blue-700)',
                                        backgroundColor: 'var(--mui-palette-primary-soft)',
                                        border: '1px solid var(--mui-palette-primary-softBorder)',
                                    }}
                                >
                                    {i + 1}
                                </Box>
                                <span>{step.label}</span>
                            </Box>
                        ))}
                    </Box>
                </Box>
                <Box sx={{ minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 0.75 }}>
                        <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Last drill</Typography>
                        {overdue && (
                            <TonePill tone={TONES.warning} title={`No restore drill in the last ${DRILL_OVERDUE_DAYS} days`}>
                                Overdue
                            </TonePill>
                        )}
                    </Box>
                    {last ? (
                        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5, fontSize: '0.8rem', color: 'var(--crm-slate-700)' }}>
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                <ResultPill result={last.result} />
                                <span>
                                    {fmtDay(last.performedOn)} by {last.recordedByName || last.recordedBy}
                                </span>
                            </Box>
                            <span>
                                {last.stepsDone.length} of {STEP_COUNT} steps done
                                {last.restoreMinutes !== null ? ` · restore took ${minutesLabel(last.restoreMinutes)}` : ''}
                            </span>
                            {last.backupFinishedAt && <span>Restored the backup of {fmtInstant(last.backupFinishedAt)}</span>}
                            {overdue && <Typography sx={{ ...hintSx, mt: 0.5 }}>The last drill is more than {DRILL_OVERDUE_DAYS} days old. Time for another one.</Typography>}
                        </Box>
                    ) : (
                        <Typography sx={hintSx}>No restore drill logged yet. Follow the checklist on a test database, then log it here.</Typography>
                    )}
                </Box>
            </Box>

            {recent.length > 0 && (
                <Box sx={{ mt: 2.5, mx: -2, mb: -2, borderTop: '1px solid var(--mui-palette-border-main)' }}>
                    <TableContainer sx={{ overflowX: 'auto' }}>
                        <Table size="small" sx={{ minWidth: 820 }}>
                            <TableHead>
                                <TableRow>
                                    <TableCell sx={headCellSx}>Date</TableCell>
                                    <TableCell sx={headCellSx}>Result</TableCell>
                                    <TableCell sx={headCellSx}>Backup</TableCell>
                                    <TableCell sx={headCellSx}>Took</TableCell>
                                    <TableCell sx={headCellSx}>Steps</TableCell>
                                    <TableCell sx={headCellSx}>By</TableCell>
                                    <TableCell sx={headCellSx}>Note</TableCell>
                                </TableRow>
                            </TableHead>
                            <TableBody>
                                {recent.map((d) => (
                                    <TableRow key={d.id}>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap', color: 'var(--crm-slate-900)', fontWeight: 600 }}>{fmtDay(d.performedOn)}</TableCell>
                                        <TableCell sx={cellSx}>
                                            <ResultPill result={d.result} />
                                        </TableCell>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{d.backupFinishedAt ? fmtInstant(d.backupFinishedAt) : '—'}</TableCell>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{minutesLabel(d.restoreMinutes)}</TableCell>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>
                                            {d.stepsDone.length}/{STEP_COUNT}
                                        </TableCell>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{d.recordedByName || d.recordedBy}</TableCell>
                                        <TableCell sx={{ ...cellSx, minWidth: 220, maxWidth: 360 }}>
                                            {d.note ? <ClampedText sx={{ fontSize: '0.8rem', overflowWrap: 'anywhere' }}>{d.note}</ClampedText> : '—'}
                                        </TableCell>
                                    </TableRow>
                                ))}
                            </TableBody>
                        </Table>
                    </TableContainer>
                </Box>
            )}
        </SectionCard>
    );
}

/** Admin › System Health › Backups (DAT-08): the last backups from SQL Server's history, and restore drills. */
export function BackupsPanel({ notify }: { notify: Notify }) {
    const query = useBackupStatus();
    // Still loading (undefined) counts as on, so the banner doesn't flicker.
    const backupWarningsOn = useHealthWarningsSetting().query.data?.value.backups.enabled !== false;
    const [drillOpen, setDrillOpen] = useState(false);
    const now = useNow().getTime();
    const b = query.data;

    if (!b) {
        if (query.isError) {
            return (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button size="small" variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 36 }} onClick={() => void query.refetch()}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(query.error, 'Could not read the backup status.')}
                </Alert>
            );
        }
        return <PanelSkeleton />;
    }

    const stale = isStaleAt(b, now);
    const fullBackups = b.recentFull;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <StatusBanner b={b} stale={stale} warningsOn={backupWarningsOn} />
            {query.isError && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    {errorMessage(query.error, 'Could not refresh.')} Showing the reading from {fmtInstant(b.checkedAt)}.
                </Alert>
            )}

            {b.available && (
                <>
                    <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } }}>
                        <BackupTile label="Last full backup" backup={b.lastFull} icon={<BackupOutlinedIcon />} none="No full backup on record." stale={stale} />
                        <BackupTile
                            label="Last differential backup"
                            backup={b.lastDifferential}
                            icon={<DifferenceOutlinedIcon />}
                            none="None on record. Optional: changes since the last full backup."
                        />
                        {b.logBackupsExpected ? (
                            <BackupTile
                                label="Last log backup"
                                backup={b.lastLog}
                                icon={<ReceiptLongOutlinedIcon />}
                                none={`None on record. In the ${b.recoveryModel ?? 'FULL'} recovery model the log keeps growing until it is backed up.`}
                            />
                        ) : (
                            <Tile
                                label="Last log backup"
                                value="Not needed"
                                hint={`Not needed in the ${b.recoveryModel || 'SIMPLE'} recovery model: a restore goes back to the last full (or differential) backup.`}
                                icon={<ReceiptLongOutlinedIcon />}
                                tone="neutral"
                            />
                        )}
                    </Box>
                    <RecentBackupsCard b={b} />
                </>
            )}

            <DrillsCard b={b} onLog={() => setDrillOpen(true)} />

            <SectionCard title="Recent backup warnings" subtitle="Sent to every Monitoring admin by bell (and email when turned on in Warning settings).">
                <WarningsList warnings={b.warnings} empty="No backup warnings so far." />
            </SectionCard>

            <Typography sx={{ ...hintSx, fontSize: '0.72rem' }}>
                Read from SQL Server at {fmtInstant(b.checkedAt)}. Recovery model: {b.recoveryModel || '—'}.
            </Typography>

            <RestoreDrillDialog open={drillOpen} onClose={() => setDrillOpen(false)} fullBackups={fullBackups} notify={notify} />
        </Box>
    );
}
