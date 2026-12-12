'use client';

import React, { useState } from 'react';
import { Alert, Box, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import { errorMessage, inputSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { smallText } from '@/components/settings/workflows/workflowUi';
import { useSlaReport } from '@/hooks/queries/useSlaPolicies';
import { fmtCount } from '@/utils/formats';
import { SLA_REPORT_DAYS, type SlaReportDays, type SlaReportRow, type SlaTally } from '@/types/sla.types';

const PERIOD_LABELS: Record<SlaReportDays, string> = { 7: 'Last 7 days', 30: 'Last 30 days', 90: 'Last 90 days', 365: 'Last 12 months' };

const cellSx = { px: 1.25, py: 0.9, fontSize: '0.8rem', borderBottom: '1px solid var(--mui-palette-border-light)', whiteSpace: 'nowrap' } as const;
const headSx = { ...cellSx, fontSize: '0.7rem', fontWeight: 700, color: 'var(--mui-palette-text-secondary)', textTransform: 'uppercase', backgroundColor: 'var(--mui-palette-background-subtle)' } as const;

function Tally({ tally }: { tally: SlaTally }) {
    return (
        <>
            <Box component="td" sx={{ ...cellSx, color: 'var(--crm-green-800)' }}>
                {fmtCount(tally.met)}
            </Box>
            <Box component="td" sx={{ ...cellSx, color: tally.breached ? 'var(--mui-palette-error-main)' : undefined, fontWeight: tally.breached ? 700 : 400 }}>
                {fmtCount(tally.breached)}
            </Box>
            <Box component="td" sx={{ ...cellSx, color: 'var(--mui-palette-text-secondary)' }}>
                {fmtCount(tally.open)}
            </Box>
        </>
    );
}

function ReportTable({ title, rows, total }: { title: string; rows: SlaReportRow[]; total: SlaReportRow }) {
    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)', mb: 1 }}>{title}</Typography>
            <Box sx={{ overflowX: 'auto', border: '1px solid var(--mui-palette-border-main)', borderRadius: '8px' }}>
                <Box component="table" sx={{ width: '100%', borderCollapse: 'collapse', color: 'var(--crm-slate-900)' }}>
                    <thead>
                        <tr>
                            <Box component="th" rowSpan={2} sx={{ ...headSx, textAlign: 'left' }}>
                                {title === 'By policy' ? 'Policy' : 'Helpdesk team'}
                            </Box>
                            <Box component="th" rowSpan={2} sx={{ ...headSx, textAlign: 'left' }}>
                                Tickets
                            </Box>
                            <Box component="th" colSpan={3} sx={{ ...headSx, textAlign: 'left' }}>
                                First response
                            </Box>
                            <Box component="th" colSpan={3} sx={{ ...headSx, textAlign: 'left' }}>
                                Resolution
                            </Box>
                            <Box component="th" rowSpan={2} sx={{ ...headSx, textAlign: 'left' }}>
                                Met
                            </Box>
                        </tr>
                        <tr>
                            {['Met', 'Breached', 'Open', 'Met', 'Breached', 'Open'].map((h, i) => (
                                <Box component="th" key={i} sx={{ ...headSx, textAlign: 'left' }}>
                                    {h}
                                </Box>
                            ))}
                        </tr>
                    </thead>
                    <tbody>
                        {[...rows, total].map((row) => (
                            <Box component="tr" key={row.key} sx={row === total ? { '& td': { fontWeight: 700, backgroundColor: 'var(--mui-palette-background-subtle)' } } : undefined}>
                                <Box component="td" sx={{ ...cellSx, whiteSpace: 'normal', minWidth: 140, overflowWrap: 'anywhere' }}>
                                    {row === total ? 'Total' : row.label}
                                </Box>
                                <Box component="td" sx={cellSx}>
                                    {fmtCount(row.tickets)}
                                </Box>
                                <Tally tally={row.response} />
                                <Tally tally={row.resolve} />
                                <Box component="td" sx={cellSx}>
                                    {row.metPercent === null ? '-' : `${row.metPercent}%`}
                                </Box>
                            </Box>
                        ))}
                    </tbody>
                </Box>
            </Box>
        </Box>
    );
}

/**
 * The SLA report (AUT-04): tickets whose clock started in the period, each clock met, breached or still open, per
 * policy and per helpdesk team. "Met" is the share of decided clocks (both kinds) that were met.
 */
export function SlaReportPanel() {
    const [days, setDays] = useState<SlaReportDays>(30);
    const report = useSlaReport(days);
    const data = report.data;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'flex-end', gap: 1.5, flexWrap: 'wrap' }}>
                <Typography sx={{ ...smallText, flex: '1 1 280px' }}>
                    Tickets whose SLA clock started in the period. A clock is open while it still runs or is paused; Met is the share of finished clocks that met
                    their time.
                </Typography>
                <TextField select size="small" label="Period" value={days} onChange={(e) => setDays(Number(e.target.value) as SlaReportDays)} sx={{ ...inputSx, width: { xs: '100%', sm: 200 } }}>
                    {SLA_REPORT_DAYS.map((d) => (
                        <MenuItem key={d} value={d}>
                            {PERIOD_LABELS[d]}
                        </MenuItem>
                    ))}
                </TextField>
            </Box>
            {report.isLoading ? (
                <Skeleton variant="rounded" height={160} />
            ) : report.isError || !data ? (
                <Alert severity="error">{errorMessage(report.error, 'Could not load the SLA report.')}</Alert>
            ) : data.total.tickets === 0 ? (
                <Alert severity="info">No ticket had an SLA clock start in this period.</Alert>
            ) : (
                <>
                    <ReportTable title="By policy" rows={data.byPolicy} total={data.total} />
                    <ReportTable title="By helpdesk team" rows={data.byTeam} total={data.total} />
                </>
            )}
        </Box>
    );
}
