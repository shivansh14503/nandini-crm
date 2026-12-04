'use client';

import React from 'react';
import { Alert, Box, Button, LinearProgress, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, Typography } from '@mui/material';
import ArticleOutlinedIcon from '@mui/icons-material/ArticleOutlined';
import HistoryEduOutlinedIcon from '@mui/icons-material/HistoryEduOutlined';
import TrendingUpRoundedIcon from '@mui/icons-material/TrendingUpRounded';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useHealthWarningsSetting, useStorageStatus } from '@/hooks/queries/useSystemHealth';
import { STORAGE_CRITICAL_PERCENT, STORAGE_WARNING_PERCENT, type StorageStatus } from '@/types/systemHealth.types';
import { fmtCount, fmtInstant, fmtNumber, fmtShortDay } from '@/utils/formats';
import {
    cellSx,
    formatBytes,
    headCellSx,
    hintSx,
    monoSx,
    monthLabel,
    PanelSkeleton,
    SectionCard,
    SectionUnavailable,
    ShareBar,
    storageLimitLabel,
    storageLimitPhrase,
    Tile,
    WarningsList,
} from './systemHealthUi';

const pct = (value: number) => `${fmtNumber(value, { minDecimals: 0, maxDecimals: value < 10 ? 1 : 0 })}%`;

/** The edition caps the database itself (Express): reaching it makes saves fail. A limit set by an admin is a budget. */
const isEditionCap = (s: StorageStatus) => s.limitSource === 'express' || s.limitSource === 'express_2025';

/** What the level means, on top of the tab. `warningsOn`: the hourly check raises storage warnings. */
function LevelBanner({ s, warningsOn }: { s: StorageStatus; warningsOn: boolean }) {
    const used = formatBytes(s.data.usedBytes);
    const limit = storageLimitPhrase(s);
    const capped = isEditionCap(s);
    switch (s.level) {
        case 'critical':
            return (
                <Alert severity="error" sx={{ borderRadius: '10px', fontSize: '0.82rem' }}>
                    <strong>The database is {pct(s.percentUsed ?? 0)} full</strong> ({used} of {limit}).{' '}
                    {capped
                        ? 'When it reaches the limit, saving anything in the CRM fails. Free space now: remove attachments and files that are no longer needed, plan an archive of old audit log entries, or move to a paid SQL Server edition.'
                        : 'Free space now: remove attachments and files that are no longer needed, plan an archive of old audit log entries, or add disk space and raise the limit in Warning settings.'}
                </Alert>
            );
        case 'warning':
            return (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.82rem' }}>
                    <strong>The database is {pct(s.percentUsed ?? 0)} full</strong> ({used} of {limit}). Plan for it: remove attachments that are no longer needed,
                    plan an archive of old audit log entries, or {capped ? 'budget for a paid SQL Server edition' : 'plan more disk space'} before it reaches{' '}
                    {STORAGE_CRITICAL_PERCENT}%.
                </Alert>
            );
        case 'no_limit':
            return (
                <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.82rem' }}>
                    {storageLimitLabel(null, 'none', s.database.edition)}. The database can grow as long as the disk has room. To be warned against a disk budget, set
                    a size limit in Warning settings.
                </Alert>
            );
        default:
            return (
                <Alert severity="success" sx={{ borderRadius: '10px', fontSize: '0.82rem' }}>
                    {pct(s.percentUsed ?? 0)} of {limit} is used.{' '}
                    {warningsOn
                        ? `Admins get a warning at ${STORAGE_WARNING_PERCENT}% and again at ${STORAGE_CRITICAL_PERCENT}%.`
                        : 'Storage warnings are turned off in Warning settings, so nobody is told as it fills up.'}
                </Alert>
            );
    }
}

/** A limit set by an admin above the Express cap: the cap still stops the database first. */
function AboveCapNote({ s }: { s: StorageStatus }) {
    const cap = s.automaticLimit.limitBytes;
    if (s.limitSource !== 'override' || s.limitBytes === null || cap === null || s.limitBytes <= cap) return null;
    return (
        <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
            The size limit set in Warning settings ({formatBytes(s.limitBytes)}) is above the {storageLimitLabel(cap, s.automaticLimit.source)}, which still applies:
            saving fails once the data reaches {formatBytes(cap)}.
        </Alert>
    );
}

function UsageCard({ s }: { s: StorageStatus }) {
    const free = Math.max(0, s.data.allocatedBytes - s.data.usedBytes);
    const percent = s.percentUsed ?? 0;
    const color = s.level === 'critical' ? 'error' : s.level === 'warning' ? 'warning' : 'primary';
    return (
        <SectionCard title="Database size" subtitle={`${s.database.name} · ${s.database.edition} · version ${s.database.productVersion}`}>
            <Typography sx={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                {formatBytes(s.data.usedBytes)} used{s.limitBytes !== null ? ` of ${formatBytes(s.limitBytes)}` : ''}
                <Box component="span" sx={{ fontWeight: 500, color: 'var(--mui-palette-text-secondary)', fontSize: '0.82rem' }}>
                    , {formatBytes(free)} allocated but free
                </Box>
            </Typography>
            {s.limitBytes !== null && (
                <Box sx={{ mt: 1.25, position: 'relative' }}>
                    <LinearProgress
                        variant="determinate"
                        value={Math.max(0, Math.min(100, percent))}
                        color={color}
                        aria-label={`Database ${pct(percent)} full`}
                        sx={{ height: 12, borderRadius: '9999px', backgroundColor: 'var(--mui-palette-background-hover)', '& .MuiLinearProgress-bar': { borderRadius: '9999px' } }}
                    />
                    {/* Where the warnings start. */}
                    {[STORAGE_WARNING_PERCENT, STORAGE_CRITICAL_PERCENT].map((mark) => (
                        <Box
                            key={mark}
                            aria-hidden
                            sx={{ position: 'absolute', top: -2, bottom: -2, left: `${mark}%`, width: '2px', backgroundColor: 'var(--mui-palette-border-strong)' }}
                        />
                    ))}
                    <Box sx={{ display: 'flex', justifyContent: 'space-between', mt: 0.5, ...hintSx, fontSize: '0.7rem' }}>
                        <span>{pct(percent)} full</span>
                        <span>
                            Warnings at {STORAGE_WARNING_PERCENT}% and {STORAGE_CRITICAL_PERCENT}%
                        </span>
                    </Box>
                </Box>
            )}
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-700)', mt: 1.25 }}>
                <Box component="span" sx={{ fontWeight: 600 }}>
                    Size limit:
                </Box>{' '}
                {storageLimitLabel(s.limitBytes, s.limitSource, s.database.edition)}
            </Typography>
            <Typography sx={{ ...hintSx, mt: 0.75 }}>
                Only data files count towards the limit; the log file doesn&apos;t. &quot;Allocated but free&quot; is room the data files already hold on disk and
                fill before they grow.
            </Typography>
        </SectionCard>
    );
}

/** `About 14 months`, `About 40 days`. */
function untilFullLabel(days: number): string {
    if (days < 60) return `About ${fmtCount(Math.max(1, Math.round(days)))} days`;
    const months = Math.round(days / 30.4);
    if (months < 24) return `About ${fmtCount(months)} months`;
    return `About ${fmtNumber(days / 365, { minDecimals: 0, maxDecimals: 1 })} years`;
}

function ProjectionTile({ s }: { s: StorageStatus }) {
    const { bytesPerDay, daysUntilFull } = s.projection;
    let value: string;
    let hint: string;
    if (bytesPerDay === null) {
        value = 'Not enough history yet';
        hint = 'Needs at least a week of daily readings.';
    } else if (s.limitBytes === null) {
        value = bytesPerDay > 0 ? `${formatBytes(bytesPerDay)} a day` : 'Not growing';
        hint = 'At the last 30 days’ rate. No size limit to fill up.';
    } else if (daysUntilFull === null) {
        value = 'Not growing';
        hint = 'The data didn’t grow over the last 30 days.';
    } else {
        value = untilFullLabel(daysUntilFull);
        hint = `until full at the last 30 days’ rate (${formatBytes(bytesPerDay)} a day).`;
    }
    return <Tile label="Until full" value={value} hint={hint} icon={<TrendingUpRoundedIcon />} tone={daysUntilFull !== null && daysUntilFull < 180 ? 'warning' : undefined} />;
}

const CHART_W = 600;
const CHART_H = 120;

/** Data used per day over the last 90 days, as a small area chart (inline SVG; it stretches with its card). */
function HistoryChart({ s }: { s: StorageStatus }) {
    const points = s.history;
    if (points.length < 2) {
        return <Typography sx={hintSx}>History builds up from today: one reading a day, kept for 400 days.</Typography>;
    }
    const top = Math.max(...points.map((p) => Math.max(p.dataUsedBytes, p.dataAllocatedBytes)), 1) * 1.1;
    // Placed by date, so days without a reading (server off) leave a straight stretch rather than squeezing the line.
    const dayMs = (day: string) => Date.parse(`${day}T00:00:00Z`);
    const start = dayMs(points[0].day);
    const span = Math.max(dayMs(points[points.length - 1].day) - start, 1);
    const x = (i: number) => ((dayMs(points[i].day) - start) / span) * CHART_W;
    const y = (bytes: number) => CHART_H - (bytes / top) * CHART_H;
    const usedLine = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.dataUsedBytes).toFixed(1)}`).join(' ');
    const allocatedLine = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.dataAllocatedBytes).toFixed(1)}`).join(' ');
    const area = `${usedLine} L${CHART_W},${CHART_H} L0,${CHART_H} Z`;
    const first = points[0];
    const last = points[points.length - 1];
    return (
        <Box sx={{ minWidth: 0 }}>
            <Box
                component="svg"
                viewBox={`0 0 ${CHART_W} ${CHART_H}`}
                preserveAspectRatio="none"
                role="img"
                aria-label={`Data used went from ${formatBytes(first.dataUsedBytes)} on ${fmtShortDay(first.day)} to ${formatBytes(last.dataUsedBytes)} on ${fmtShortDay(last.day)}.`}
                sx={{ display: 'block', width: '100%', height: 120, color: 'var(--crm-text-blue-600)', overflow: 'visible' }}
            >
                <line x1={0} x2={CHART_W} y1={CHART_H} y2={CHART_H} stroke="var(--mui-palette-border-main)" strokeWidth={1} vectorEffect="non-scaling-stroke" />
                <path d={area} fill="currentColor" fillOpacity={0.12} stroke="none" />
                <path d={allocatedLine} fill="none" stroke="var(--mui-palette-text-muted)" strokeWidth={1.25} strokeDasharray="4 4" vectorEffect="non-scaling-stroke" />
                <path d={usedLine} fill="none" stroke="currentColor" strokeWidth={2} strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
            </Box>
            <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1, mt: 0.5, ...hintSx, fontSize: '0.7rem' }}>
                <span>{fmtShortDay(first.day)}</span>
                <span>{fmtShortDay(last.day)}</span>
            </Box>
            <Box sx={{ display: 'flex', gap: 2, flexWrap: 'wrap', mt: 0.75, ...hintSx, fontSize: '0.72rem' }}>
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    <Box component="span" aria-hidden sx={{ width: 14, height: 3, borderRadius: 2, backgroundColor: 'var(--crm-text-blue-600)' }} />
                    Data used ({formatBytes(last.dataUsedBytes)})
                </Box>
                <Box component="span" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
                    <Box component="span" aria-hidden sx={{ width: 14, borderTop: '2px dashed var(--mui-palette-text-muted)' }} />
                    Data files on disk ({formatBytes(last.dataAllocatedBytes)})
                </Box>
            </Box>
        </Box>
    );
}

function TablesCard({ s }: { s: StorageStatus }) {
    const { tables } = s;
    return (
        <SectionCard title="Biggest tables" subtitle="The 15 tables taking the most space (data and indexes)." padded={!tables.available || tables.rows.length === 0}>
            {!tables.available ? (
                <SectionUnavailable what="table sizes" reason={tables.reason} hint={tables.hint} />
            ) : tables.rows.length === 0 ? (
                <Typography sx={hintSx}>No tables found.</Typography>
            ) : (
                <TableContainer sx={{ overflowX: 'auto' }}>
                    <Table size="small" sx={{ minWidth: 560 }}>
                        <TableHead>
                            <TableRow>
                                <TableCell sx={headCellSx}>Table</TableCell>
                                <TableCell sx={headCellSx} align="right">
                                    Rows
                                </TableCell>
                                <TableCell sx={headCellSx} align="right">
                                    Size
                                </TableCell>
                                <TableCell sx={{ ...headCellSx, width: '34%' }}>Share of data</TableCell>
                            </TableRow>
                        </TableHead>
                        <TableBody>
                            {tables.rows.map((t) => {
                                const share = s.data.usedBytes > 0 ? (t.reservedBytes / s.data.usedBytes) * 100 : 0;
                                return (
                                    <TableRow key={t.name}>
                                        <TableCell sx={{ ...cellSx, ...monoSx, color: 'var(--crm-slate-900)', wordBreak: 'break-all' }}>{t.name}</TableCell>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                            {fmtCount(t.rows)}
                                        </TableCell>
                                        <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                            {formatBytes(t.reservedBytes)}
                                        </TableCell>
                                        <TableCell sx={cellSx}>
                                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                                                <Box sx={{ flex: 1, minWidth: 60 }}>
                                                    <ShareBar percent={share} label={`${pct(share)} of the data`} />
                                                </Box>
                                                <Box component="span" sx={{ width: 44, textAlign: 'right', fontSize: '0.74rem', whiteSpace: 'nowrap' }}>
                                                    {pct(share)}
                                                </Box>
                                            </Box>
                                        </TableCell>
                                    </TableRow>
                                );
                            })}
                        </TableBody>
                    </Table>
                </TableContainer>
            )}
        </SectionCard>
    );
}

const FILE_TYPE_LABELS: Record<string, string> = { data: 'Data', log: 'Log', other: 'Other' };

function FilesCard({ s }: { s: StorageStatus }) {
    return (
        <SectionCard title="Database files" subtitle="Sizes on disk. Only data files count towards the size limit." padded={false}>
            <TableContainer sx={{ overflowX: 'auto' }}>
                <Table size="small" sx={{ minWidth: 760 }}>
                    <TableHead>
                        <TableRow>
                            <TableCell sx={headCellSx}>File</TableCell>
                            <TableCell sx={headCellSx}>Type</TableCell>
                            <TableCell sx={headCellSx} align="right">
                                Size
                            </TableCell>
                            <TableCell sx={headCellSx} align="right">
                                Used
                            </TableCell>
                            <TableCell sx={headCellSx} align="right">
                                Max size
                            </TableCell>
                            <TableCell sx={headCellSx}>Grows by</TableCell>
                            <TableCell sx={headCellSx}>Path</TableCell>
                        </TableRow>
                    </TableHead>
                    <TableBody>
                        {s.files.map((f) => (
                            <TableRow key={`${f.type}:${f.name}`}>
                                <TableCell sx={{ ...cellSx, color: 'var(--crm-slate-900)', fontWeight: 600, wordBreak: 'break-all' }}>{f.name}</TableCell>
                                <TableCell sx={cellSx}>{FILE_TYPE_LABELS[f.type] ?? f.type}</TableCell>
                                <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                    {formatBytes(f.allocatedBytes)}
                                </TableCell>
                                <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                    {formatBytes(f.usedBytes)}
                                </TableCell>
                                <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }} align="right">
                                    {f.maxSizeBytes === null ? 'Unlimited' : formatBytes(f.maxSizeBytes)}
                                </TableCell>
                                <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{f.growth}</TableCell>
                                <TableCell sx={{ ...cellSx, ...monoSx, minWidth: 220, wordBreak: 'break-all', color: 'var(--mui-palette-text-secondary)' }}>
                                    {f.physicalName}
                                </TableCell>
                            </TableRow>
                        ))}
                    </TableBody>
                </Table>
            </TableContainer>
        </SectionCard>
    );
}

function AuditMonthsCard({ s }: { s: StorageStatus }) {
    const months = s.auditLog.monthly;
    const max = Math.max(1, ...months.map((m) => m.entries));
    return (
        <SectionCard title="Audit log by month" subtitle="Entries written each month (last 12 months). The audit log keeps every entry forever.">
            {months.length === 0 ? (
                <Typography sx={hintSx}>No audit log entries in the last 12 months.</Typography>
            ) : (
                <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, display: 'flex', flexDirection: 'column', gap: 0.75 }}>
                    {months.map((m) => (
                        <Box
                            component="li"
                            key={m.month}
                            sx={{ display: 'grid', gridTemplateColumns: '72px minmax(0, 1fr) auto', alignItems: 'center', gap: 1.25, fontSize: '0.78rem' }}
                        >
                            <Box component="span" sx={{ color: 'var(--crm-slate-700)', whiteSpace: 'nowrap' }}>
                                {monthLabel(m.month)}
                            </Box>
                            <ShareBar percent={(m.entries / max) * 100} label={`${fmtCount(m.entries)} entries`} />
                            <Box component="span" sx={{ color: 'var(--crm-slate-900)', fontWeight: 600, textAlign: 'right', whiteSpace: 'nowrap', minWidth: 56 }}>
                                {fmtCount(m.entries)}
                            </Box>
                        </Box>
                    ))}
                </Box>
            )}
        </SectionCard>
    );
}

/**
 * Admin › Storage & Backups › Storage (DAT-07): database size against the size limit in force (CRM-259: a limit set by
 * an admin, else the SQL Server Express cap of 10 GB, 50 GB from SQL Server 2025, else none).
 */
export function StoragePanel() {
    const query = useStorageStatus();
    // Still loading (undefined) counts as on, so the banner doesn't flicker.
    const storageWarningsOn = useHealthWarningsSetting().query.data?.value.storage.enabled !== false;
    const s = query.data;

    if (!s) {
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
                    {errorMessage(query.error, 'Could not read the database size.')}
                </Alert>
            );
        }
        return <PanelSkeleton />;
    }

    const audit = s.auditLog;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <LevelBanner s={s} warningsOn={storageWarningsOn} />
            <AboveCapNote s={s} />
            {query.isError && (
                <Alert severity="warning" sx={{ borderRadius: '10px', fontSize: '0.8rem' }}>
                    {errorMessage(query.error, 'Could not refresh.')} Showing the reading from {fmtInstant(s.checkedAt)}.
                </Alert>
            )}

            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 3fr) minmax(0, 2fr)' } }}>
                <UsageCard s={s} />
                <SectionCard title="Last 90 days" subtitle="Data used per day, from the hourly check.">
                    <HistoryChart s={s} />
                </SectionCard>
            </Box>

            <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' } }}>
                <Tile
                    label="Log file"
                    value={formatBytes(s.log.allocatedBytes)}
                    hint={`${formatBytes(s.log.usedBytes)} in use. Doesn’t count towards the limit.`}
                    icon={<ArticleOutlinedIcon />}
                />
                <Tile
                    label="Audit log"
                    value={audit.reservedBytes === null ? `${fmtCount(audit.rows)} entries` : formatBytes(audit.reservedBytes)}
                    hint={
                        <>
                            {audit.reservedBytes !== null && `${fmtCount(audit.rows)} entries. `}
                            {audit.bytesPerMonth !== null
                                ? `About ${formatBytes(audit.bytesPerMonth)} a month (${fmtCount(audit.last30DaysEntries)} entries in the last 30 days).`
                                : `${fmtCount(audit.last30DaysEntries)} entries in the last 30 days.`}
                        </>
                    }
                    icon={<HistoryEduOutlinedIcon />}
                />
                <ProjectionTile s={s} />
            </Box>

            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 3fr) minmax(0, 2fr)' }, alignItems: 'start' }}>
                <TablesCard s={s} />
                <AuditMonthsCard s={s} />
            </Box>

            <FilesCard s={s} />

            <SectionCard title="Recent storage warnings" subtitle="Sent to every Monitoring admin by bell (and email when turned on in Warning settings).">
                <WarningsList warnings={s.warnings} empty="No storage warnings so far." />
            </SectionCard>

            <Typography sx={{ ...hintSx, fontSize: '0.72rem' }}>Read from SQL Server at {fmtInstant(s.checkedAt)}.</Typography>
        </Box>
    );
}
