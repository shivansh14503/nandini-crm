'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, CircularProgress, InputAdornment, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { Badge, EmptyState, errorMessage, inputSx, PillTabs, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useReports } from '@/hooks/queries/useReports';
import { getModuleColor } from '@/theme/moduleColors';
import { moduleNavLabel } from '@/types/formConfig.types';
import type { ReportDto } from '@/types/report.types';
import { fmtInstantDay, useDisplayFormats } from '@/utils/formats';
import { useReportModules } from './ReportBuilder';
import { hintSx } from './reportUi';

/** /reports (RPT-02): the user's own reports and those shared with their role, with search and a New report button. */

type Scope = 'all' | 'mine' | 'shared';

function ReportCard({ report }: { report: ReportDto }) {
    const color = getModuleColor(report.module);
    const summary = report.definition?.kind === 'summary';
    return (
        <Box
            component={Link}
            href={ROUTES.REPORT_DETAIL(report.id)}
            sx={{
                ...surfaceSx,
                p: { xs: 1.75, sm: 2 },
                display: 'flex',
                flexDirection: 'column',
                gap: 1,
                minWidth: 0,
                textDecoration: 'none',
                color: 'inherit',
                transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
                '&:hover, &:focus-visible': { borderColor: 'var(--crm-blue-300)', boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.14)' },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25, minWidth: 0 }}>
                <Box
                    aria-hidden
                    sx={{
                        width: 34,
                        height: 34,
                        flexShrink: 0,
                        borderRadius: '9px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        color: color.text,
                        backgroundColor: color.soft,
                        border: `1px solid ${color.border}`,
                    }}
                >
                    {summary ? <InsightsOutlinedIcon sx={{ fontSize: 18 }} /> : <TableChartOutlinedIcon sx={{ fontSize: 18 }} />}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.92rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {report.name}
                    </Typography>
                    <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>
                        {moduleNavLabel(report.module)} · {summary ? 'Summary' : 'Table'} · updated {fmtInstantDay(report.updatedAt)}
                    </Typography>
                </Box>
            </Box>
            {report.description && (
                <Typography
                    sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden', overflowWrap: 'anywhere' }}
                >
                    {report.description}
                </Typography>
            )}
            <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap', mt: 'auto' }}>
                {report.isOwner ? (
                    report.sharedRoleIds.length > 0 && <Badge tone="shared">Shared with {report.sharedRoleIds.length === 1 ? '1 role' : `${report.sharedRoleIds.length} roles`}</Badge>
                ) : (
                    <Badge tone="neutral">By {report.ownerName}</Badge>
                )}
                {!report.definition && <Badge tone="locked">Needs rebuilding</Badge>}
            </Box>
        </Box>
    );
}

export function ReportsListView() {
    useDisplayFormats();
    const reports = useReports();
    const modules = useReportModules();
    const [search, setSearch] = useState('');
    const [scope, setScope] = useState<Scope>('all');
    const all = useMemo(() => reports.data ?? [], [reports.data]);
    const mine = all.filter((r) => r.isOwner).length;
    const visible = useMemo(() => {
        const q = search.trim().toLowerCase();
        return all.filter(
            (r) =>
                (scope === 'all' || (scope === 'mine') === r.isOwner) &&
                (!q || r.name.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q) || moduleNavLabel(r.module).toLowerCase().includes(q))
        );
    }, [all, scope, search]);

    const newButton = modules.length > 0 && (
        <Button component={Link} href={ROUTES.REPORT_NEW} variant="contained" startIcon={<AddRoundedIcon />} sx={{ ...primaryButtonSx, minHeight: 36 }}>
            New report
        </Button>
    );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: { xs: 'stretch', sm: 'center' }, gap: 1.5, flexDirection: { xs: 'column', sm: 'row' }, flexWrap: 'wrap' }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.15rem', color: 'var(--crm-slate-900)' }}>
                        Reports
                    </Typography>
                    <Typography sx={hintSx}>Tables and summaries of your CRM records. Each report shows only the records your role can view.</Typography>
                </Box>
                {newButton}
            </Box>

            {all.length > 0 && (
                <Box sx={{ display: 'flex', gap: 1.5, alignItems: { xs: 'stretch', sm: 'center' }, flexDirection: { xs: 'column', sm: 'row' } }}>
                    <PillTabs<Scope>
                        items={[
                            { key: 'all', label: 'All', count: all.length },
                            { key: 'mine', label: 'Mine', count: mine },
                            { key: 'shared', label: 'Shared with me', count: all.length - mine },
                        ]}
                        value={scope}
                        onChange={setScope}
                    />
                    <TextField
                        size="small"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search reports"
                        sx={{ ...inputSx, flex: { sm: '0 1 320px' }, ml: { sm: 'auto' } }}
                        slotProps={{
                            htmlInput: { 'aria-label': 'Search reports' },
                            input: {
                                startAdornment: (
                                    <InputAdornment position="start">
                                        <SearchRoundedIcon sx={{ fontSize: 18, color: 'var(--mui-palette-text-muted)' }} />
                                    </InputAdornment>
                                ),
                            },
                        }}
                    />
                </Box>
            )}

            {reports.isLoading && (
                <Box sx={{ py: 6, display: 'flex', justifyContent: 'center' }}>
                    <CircularProgress size={26} />
                </Box>
            )}
            {reports.isError && <Alert severity="error">{errorMessage(reports.error, 'Could not load the reports. Try again.')}</Alert>}
            {reports.data && all.length === 0 && (
                <Box sx={surfaceSx}>
                    <EmptyState
                        icon={<AssessmentOutlinedIcon sx={{ fontSize: 36 }} />}
                        title="No reports yet"
                        description="Build a table of records or a summary with totals and a chart, from any module you can view. Save it to come back to it, or share it with roles."
                        action={newButton || undefined}
                    />
                </Box>
            )}
            {all.length > 0 && visible.length === 0 && <Typography sx={{ ...hintSx, py: 3, textAlign: 'center' }}>No reports match.</Typography>}
            {visible.length > 0 && (
                <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.5 }}>
                    {visible.map((r) => (
                        <ReportCard key={r.id} report={r} />
                    ))}
                </Box>
            )}
        </Box>
    );
}
