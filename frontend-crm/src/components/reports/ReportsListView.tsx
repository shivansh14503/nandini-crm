'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Box, Button, CircularProgress, InputAdornment, TextField, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import SearchRoundedIcon from '@mui/icons-material/SearchRounded';
import AssessmentOutlinedIcon from '@mui/icons-material/AssessmentOutlined';
import TableChartOutlinedIcon from '@mui/icons-material/TableChartOutlined';
import LoginRoundedIcon from '@mui/icons-material/LoginRounded';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { Badge, EmptyState, errorMessage, inputSx, PillTabs, primaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useReports, useStandardReports } from '@/hooks/queries/useReports';
import { usePermissions } from '@/hooks/usePermissions';
import { getModuleColor } from '@/theme/moduleColors';
import { reportModuleColorKey, reportModuleLabel, reportPermissionModule, SIGN_INS_REPORT_ID, type ReportDto, type StandardReportDto } from '@/types/report.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { fmtInstantDay, useDisplayFormats } from '@/utils/formats';
import { useReportModules } from './ReportBuilder';
import { ReportExportMenu, type ReportExportMenuProps } from './ReportExportMenu';
import { hintSx } from './reportUi';
import { ScheduledReportsView } from './schedules/ScheduledReportsView';

/**
 * /reports (RPT-02): the user's own reports and those shared with their role, with search and a New report button;
 * `?tab=scheduled` shows the scheduled reports (RPT-04).
 */

type Scope = 'all' | 'mine' | 'shared';
type PageTab = 'reports' | 'scheduled';

/**
 * A card that opens a report, with its Export menu (CRM-441) in the top right corner. The menu sits beside the link,
 * not inside it, so using it doesn't open the report.
 */
function WithExport({ children, ...menu }: { children: React.ReactNode } & Pick<ReportExportMenuProps, 'module' | 'name' | 'definition'>) {
    const { can } = usePermissions();
    if (!can(reportPermissionModule(menu.module), 'export')) return <>{children}</>;
    return (
        // The card (a link) fills the grid cell and leaves room at the right of its title for the button.
        <Box sx={{ position: 'relative', display: 'flex', minWidth: 0, '& > a': { flex: 1, pr: { xs: 5, sm: 5.5 } } }}>
            {children}
            <Box sx={{ position: 'absolute', top: { xs: 8, sm: 10 }, right: { xs: 8, sm: 10 } }}>
                <ReportExportMenu variant="icon" {...menu} />
            </Box>
        </Box>
    );
}

function ReportCard({ report }: { report: ReportDto }) {
    const color = getModuleColor(reportModuleColorKey(report.module));
    const summary = report.definition?.kind === 'summary';
    return (
        <WithExport module={report.module} name={report.name} definition={report.definition}>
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
                            {reportModuleLabel(report.module)} · {summary ? 'Summary' : 'Table'} · updated {fmtInstantDay(report.updatedAt)}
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
        </WithExport>
    );
}

const cardLinkSx = {
    ...surfaceSx,
    p: { xs: 1.5, sm: 1.75 },
    display: 'flex',
    alignItems: 'flex-start',
    gap: 1.25,
    minWidth: 0,
    textDecoration: 'none',
    color: 'inherit',
    transition: 'border-color 0.15s ease, box-shadow 0.15s ease',
    '&:hover, &:focus-visible': { borderColor: 'var(--crm-blue-300)', boxShadow: '0 4px 14px rgb(var(--crm-accent-rgb) / 0.14)' },
} as const;

/** A ready-made report (RPT-03): opens read only in the builder. */
function StandardCard({ href, name, description, module, icon }: { href: string; name: string; description: string; module?: StandardReportDto['module']; icon: React.ReactNode }) {
    const color = module ? getModuleColor(reportModuleColorKey(module)) : null;
    return (
        <Box component={Link} href={href} sx={cardLinkSx}>
            <Box
                aria-hidden
                sx={{
                    width: 30,
                    height: 30,
                    flexShrink: 0,
                    borderRadius: '8px',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    color: color ? color.text : 'var(--crm-text-blue-600)',
                    backgroundColor: color ? color.soft : 'var(--mui-palette-primary-soft)',
                    border: `1px solid ${color ? color.border : 'var(--mui-palette-primary-softBorder)'}`,
                }}
            >
                {icon}
            </Box>
            <Box sx={{ flex: 1, minWidth: 0 }}>
                <Typography component="h3" sx={{ fontWeight: 700, fontSize: '0.86rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                    {name}
                </Typography>
                <Typography sx={{ ...hintSx, fontSize: '0.74rem', overflowWrap: 'anywhere' }}>
                    {module ? `${reportModuleLabel(module)} · ` : ''}
                    {description}
                </Typography>
            </Box>
        </Box>
    );
}

function StandardReports() {
    const { user } = useAuth();
    const standard = useStandardReports();
    const signIns = hasAdminArea(user, 'monitoring');
    const reports = standard.data ?? [];
    if (!signIns && reports.length === 0) return null;
    return (
        <Box component="section" aria-labelledby="standard-reports" sx={{ display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
            <Typography id="standard-reports" component="h2" sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)' }}>
                Standard reports
            </Typography>
            {standard.isError && <Alert severity="error">{errorMessage(standard.error, 'Could not load the standard reports.')}</Alert>}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: 'repeat(2, minmax(0, 1fr))', lg: 'repeat(3, minmax(0, 1fr))' }, gap: 1.25 }}>
                {reports.map((r) => (
                    <WithExport key={r.id} module={r.module} name={r.name} definition={r.definition}>
                        <StandardCard
                            href={ROUTES.REPORT_STANDARD(r.id)}
                            name={r.name}
                            description={r.description}
                            module={r.module}
                            icon={r.definition.kind === 'summary' ? <InsightsOutlinedIcon sx={{ fontSize: 17 }} /> : <TableChartOutlinedIcon sx={{ fontSize: 17 }} />}
                        />
                    </WithExport>
                ))}
                {signIns && (
                    <StandardCard
                        href={ROUTES.REPORT_STANDARD(SIGN_INS_REPORT_ID)}
                        name="Sign-ins by user"
                        description="Sign-ins and failed sign-ins per user, from the sign-in history."
                        icon={<LoginRoundedIcon sx={{ fontSize: 17 }} />}
                    />
                )}
            </Box>
        </Box>
    );
}

export function ReportsListView() {
    useDisplayFormats();
    const router = useRouter();
    const params = useSearchParams();
    const tab: PageTab = params.get('tab') === 'scheduled' ? 'scheduled' : 'reports';
    const changeTab = (next: PageTab) => {
        if (next !== tab) router.replace(next === 'scheduled' ? `${ROUTES.REPORTS}?tab=scheduled` : ROUTES.REPORTS, { scroll: false });
    };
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
                (!q || r.name.toLowerCase().includes(q) || (r.description ?? '').toLowerCase().includes(q) || reportModuleLabel(r.module).toLowerCase().includes(q))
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
                {tab === 'reports' && newButton}
            </Box>

            <PillTabs<PageTab>
                items={[
                    { key: 'reports', label: 'Reports' },
                    { key: 'scheduled', label: 'Scheduled' },
                ]}
                value={tab}
                onChange={changeTab}
            />

            {tab === 'scheduled' ? (
                <ScheduledReportsView />
            ) : (
                <>
                    <StandardReports />

                    <Typography component="h2" sx={{ fontWeight: 700, fontSize: '0.95rem', color: 'var(--crm-slate-900)', mt: 1 }}>
                        Saved reports
                    </Typography>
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
                                title="No saved reports yet"
                                description="Build a table of records or a summary with totals and a chart, from any module you can view, or save a copy of a standard report. Save it to come back to it, or share it with roles."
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
                </>
            )}
        </Box>
    );
}
