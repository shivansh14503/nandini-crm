'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, CircularProgress, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import LoginRoundedIcon from '@mui/icons-material/LoginRounded';
import { SectionCard } from '@/components/forms';
import { Badge, errorMessage, inputSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { AUDIT_LOG_KEY } from '@/components/settings/audit-log/auditLogUi';
import { ROUTES } from '@/config/constants';
import { auditAdminService } from '@/services/auditAdmin.service';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { useBusinessToday } from '@/utils/userAvailability';
import { addDays } from '@/utils/zonedTime';
import { ReportChart, type ChartPoint } from './ReportChart';
import { fieldLabelSx, hintSx } from './reportUi';

/**
 * The standard "Sign-ins by user" report (RPT-03): each user's sign-ins and failed sign-ins in a period, from the
 * sign-in history (Admin › Audit Log, GET /api/admin/audit/users). Monitoring admins only, as the audit log is.
 */

const PERIODS = [7, 30, 90] as const;

const headCellSx = {
    fontSize: '0.72rem',
    fontWeight: 700,
    color: 'var(--crm-slate-700)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    borderBottom: '1px solid var(--mui-palette-border-main)',
    whiteSpace: 'nowrap',
} as const;
const cellSx = { fontSize: '0.8rem', color: 'var(--crm-slate-900)', borderBottom: '1px solid var(--mui-palette-border-light)' } as const;
const numberSx = { ...cellSx, textAlign: 'right', fontVariantNumeric: 'tabular-nums' } as const;

export function SignInsReport() {
    useDisplayFormats();
    const today = useBusinessToday();
    const [days, setDays] = useState<(typeof PERIODS)[number]>(30);
    const range = useMemo(() => ({ from: addDays(today, -(days - 1)), to: today }), [today, days]);
    const query = useQuery({ queryKey: [...AUDIT_LOG_KEY, 'users', range], queryFn: () => auditAdminService.users(range) });

    // People who signed in (or tried to) in the period, most sign-ins first.
    const users = useMemo(
        () => (query.data?.users ?? []).filter((u) => u.signIns > 0 || u.failedSignIns > 0).sort((a, b) => b.signIns - a.signIns || b.failedSignIns - a.failedSignIns),
        [query.data]
    );
    const points: ChartPoint[] = users.map((u) => ({ key: u.username, label: u.name || u.username, value: u.signIns, display: fmtCount(u.signIns) }));
    const totals = users.reduce((t, u) => ({ ok: t.ok + u.signIns, failed: t.failed + u.failedSignIns }), { ok: 0, failed: 0 });

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 1.75, sm: 2 }, display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, gap: 1.5, alignItems: { sm: 'flex-end' } }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                            Sign-ins by user
                        </Typography>
                        <Badge tone="system">Standard report</Badge>
                    </Box>
                    <Typography sx={hintSx}>
                        Who signed in, how often, and failed attempts, from the sign-in history. Every entry is in the{' '}
                        <Link href={ROUTES.AUDIT_LOG} style={{ color: 'var(--crm-text-blue-700)' }}>
                            Audit Log
                        </Link>
                        .
                    </Typography>
                </Box>
                <Box sx={{ width: { xs: '100%', sm: 180 } }}>
                    <Typography sx={fieldLabelSx}>Period</Typography>
                    <TextField
                        select
                        fullWidth
                        size="small"
                        value={days}
                        onChange={(e) => setDays(Number(e.target.value) as (typeof PERIODS)[number])}
                        sx={inputSx}
                        slotProps={{ htmlInput: { 'aria-label': 'Period' } }}
                    >
                        {PERIODS.map((d) => (
                            <MenuItem key={d} value={d}>
                                Last {d} days
                            </MenuItem>
                        ))}
                    </TextField>
                </Box>
            </Box>

            <SectionCard
                label="Result"
                icon={<LoginRoundedIcon />}
                noGap
                action={query.isFetching ? <CircularProgress size={16} aria-label="Loading" /> : <Typography sx={hintSx}>{fmtCount(totals.ok)} sign-ins</Typography>}
            >
                {query.isError && <Alert severity="error">{errorMessage(query.error, 'Could not load the sign-ins. Try again.')}</Alert>}
                {query.isLoading && (
                    <Box sx={{ py: 4, display: 'flex', justifyContent: 'center' }}>
                        <CircularProgress size={24} />
                    </Box>
                )}
                {query.data && users.length === 0 && <Typography sx={{ ...hintSx, py: 3, textAlign: 'center' }}>Nobody signed in during this period.</Typography>}
                {users.length > 0 && (
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2.5, minWidth: 0 }}>
                        <Box component="figure" sx={{ m: 0, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                            <Typography component="figcaption" sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                Sign-ins by user
                            </Typography>
                            <ReportChart chart="bar" points={points} valueLabel="Sign-ins" byPeriod={false} additive formatValue={fmtCount} />
                        </Box>
                        <TableContainer sx={{ overflowX: 'auto', border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px' }}>
                            <Table size="small" aria-label="Sign-ins by user">
                                <TableHead>
                                    <TableRow>
                                        <TableCell sx={headCellSx}>User</TableCell>
                                        <TableCell sx={headCellSx}>Role</TableCell>
                                        <TableCell sx={{ ...headCellSx, textAlign: 'right' }}>Sign-ins</TableCell>
                                        <TableCell sx={{ ...headCellSx, textAlign: 'right' }}>Failed sign-ins</TableCell>
                                        <TableCell sx={headCellSx}>Last sign-in</TableCell>
                                    </TableRow>
                                </TableHead>
                                <TableBody>
                                    {users.map((u) => (
                                        <TableRow key={u.username} hover>
                                            <TableCell sx={{ ...cellSx, overflowWrap: 'anywhere' }}>{u.name || u.username}</TableCell>
                                            <TableCell sx={cellSx}>{u.role ?? '—'}</TableCell>
                                            <TableCell sx={numberSx}>{fmtCount(u.signIns)}</TableCell>
                                            <TableCell sx={{ ...numberSx, ...(u.failedSignIns ? { color: 'var(--mui-palette-error-main)', fontWeight: 700 } : {}) }}>{fmtCount(u.failedSignIns)}</TableCell>
                                            <TableCell sx={{ ...cellSx, whiteSpace: 'nowrap' }}>{u.lastLogin ?? '—'}</TableCell>
                                        </TableRow>
                                    ))}
                                    <TableRow sx={{ backgroundColor: 'var(--mui-palette-background-hover)' }}>
                                        <TableCell colSpan={2} sx={{ ...cellSx, fontWeight: 700, borderBottom: 0 }}>
                                            Total
                                        </TableCell>
                                        <TableCell sx={{ ...numberSx, fontWeight: 700, borderBottom: 0 }}>{fmtCount(totals.ok)}</TableCell>
                                        <TableCell sx={{ ...numberSx, fontWeight: 700, borderBottom: 0 }}>{fmtCount(totals.failed)}</TableCell>
                                        <TableCell sx={{ ...cellSx, borderBottom: 0 }} />
                                    </TableRow>
                                </TableBody>
                            </Table>
                        </TableContainer>
                    </Box>
                )}
            </SectionCard>
        </Box>
    );
}
