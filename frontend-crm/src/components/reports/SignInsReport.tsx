'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { Alert, Box, Button, CircularProgress, Menu, MenuItem, Table, TableBody, TableCell, TableContainer, TableHead, TableRow, TextField, Typography } from '@mui/material';
import LoginRoundedIcon from '@mui/icons-material/LoginRounded';
import FileDownloadOutlinedIcon from '@mui/icons-material/FileDownloadOutlined';
import { PageMotion } from '@/components/common/motion/PageMotion';
import { SectionCard } from '@/components/forms/SectionCard';
import { Badge, errorMessage, inputSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { AUDIT_LOG_KEY } from '@/components/settings/audit-log/auditLogUi';
import { ROUTES } from '@/config/constants';
import { auditAdminService } from '@/services/auditAdmin.service';
import { downloadCsv, saveBlob, type CsvColumn } from '@/utils/csvExport';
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

interface SignInRow {
    user: string;
    role: string;
    signIns: number;
    failedSignIns: number;
    lastLogin: string;
}

const EXPORT_COLUMNS: CsvColumn<SignInRow>[] = [
    { header: 'User', value: (r) => r.user },
    { header: 'Role', value: (r) => r.role },
    { header: 'Sign-ins', value: (r) => r.signIns },
    { header: 'Failed sign-ins', value: (r) => r.failedSignIns },
    { header: 'Last sign-in', value: (r) => r.lastLogin },
];

/**
 * Saves the shown rows and their Total row as CSV or Excel (CRM-441). Built in the browser: the rows come from the
 * audit log, not the report engine, and are a few hundred at most.
 */
async function exportSignIns(format: 'csv' | 'xlsx', rows: SignInRow[], days: number): Promise<void> {
    const fileName = `sign-ins-by-user-last-${days}-days`;
    if (format === 'csv') {
        downloadCsv(fileName, rows, EXPORT_COLUMNS);
        return;
    }
    // Loaded lazily so the spreadsheet library is only fetched when someone exports.
    const { default: ExcelJS } = await import('exceljs');
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Sign-ins by user');
    sheet.columns = EXPORT_COLUMNS.map((c) => ({ header: c.header, width: c.header === 'User' ? 32 : 18 }));
    rows.forEach((r) => sheet.addRow(EXPORT_COLUMNS.map((c) => c.value(r))));
    sheet.getRow(1).font = { bold: true };
    sheet.lastRow!.font = { bold: true };
    const buffer = await workbook.xlsx.writeBuffer();
    saveBlob(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), `${fileName}.xlsx`);
}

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
    const [exportAnchor, setExportAnchor] = useState<HTMLElement | null>(null);
    const [exportError, setExportError] = useState<string | null>(null);
    const exportAs = async (format: 'csv' | 'xlsx') => {
        setExportAnchor(null);
        setExportError(null);
        const rows: SignInRow[] = users.map((u) => ({ user: u.name || u.username, role: u.role ?? '', signIns: u.signIns, failedSignIns: u.failedSignIns, lastLogin: u.lastLogin ?? '' }));
        rows.push({ user: 'Total', role: '', signIns: totals.ok, failedSignIns: totals.failed, lastLogin: '' });
        try {
            await exportSignIns(format, rows, days);
        } catch (err) {
            setExportError(errorMessage(err, 'Could not export the sign-ins. Try again.'));
        }
    };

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
                <Button
                    variant="outlined"
                    startIcon={<FileDownloadOutlinedIcon />}
                    disabled={users.length === 0}
                    onClick={(e) => setExportAnchor(e.currentTarget)}
                    aria-haspopup="menu"
                    sx={{ ...secondaryButtonSx, minHeight: 40, alignSelf: { xs: 'flex-start', sm: 'flex-end' } }}
                >
                    Export
                </Button>
                <Menu anchorEl={exportAnchor} open={Boolean(exportAnchor)} onClose={() => setExportAnchor(null)}>
                    <MenuItem onClick={() => void exportAs('xlsx')}>Excel (.xlsx)</MenuItem>
                    <MenuItem onClick={() => void exportAs('csv')}>CSV (.csv)</MenuItem>
                </Menu>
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
                {exportError && (
                    <Alert severity="error" onClose={() => setExportError(null)}>
                        {exportError}
                    </Alert>
                )}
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
                            <PageMotion>
                                <ReportChart chart="bar" points={points} valueLabel="Sign-ins" formatValue={fmtCount} />
                            </PageMotion>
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
