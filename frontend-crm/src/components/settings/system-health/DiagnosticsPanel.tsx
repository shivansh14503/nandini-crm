'use client';

import React, { useState } from 'react';
import NextLink from 'next/link';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, Link, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import CleaningServicesOutlinedIcon from '@mui/icons-material/CleaningServicesOutlined';
import DownloadRoundedIcon from '@mui/icons-material/DownloadRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import { TONES } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useClearCaches, useDiagnostics } from '@/hooks/queries/useSystemHealth';
import { systemHealthService } from '@/services/systemHealth.service';
import type { ReadinessStatus, ServiceStatus } from '@/types/systemHealth.types';
import { saveBlob } from '@/utils/csvExport';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { Ago, hintSx, monoSx, PanelSkeleton, SectionCard, TonePill } from './systemHealthUi';

const STATUS: Record<ServiceStatus | ReadinessStatus, { label: string; tone: (typeof TONES)[keyof typeof TONES]; icon: React.ReactNode }> = {
    ok: { label: 'OK', tone: TONES.success, icon: <CheckCircleRoundedIcon sx={{ fontSize: 18, color: TONES.success.color }} /> },
    warning: { label: 'Check', tone: TONES.warning, icon: <WarningAmberRoundedIcon sx={{ fontSize: 18, color: TONES.warning.color }} /> },
    error: { label: 'Down', tone: TONES.error, icon: <ErrorRoundedIcon sx={{ fontSize: 18, color: TONES.error.color }} /> },
    info: { label: 'Note', tone: TONES.info, icon: <InfoOutlinedIcon sx={{ fontSize: 18, color: TONES.info.color }} /> },
};

const rowSx = {
    display: 'flex',
    alignItems: 'flex-start',
    gap: 1.25,
    py: 1.1,
    borderTop: '1px solid var(--mui-palette-border-light)',
    '&:first-of-type': { borderTop: 'none', pt: 0 },
    minWidth: 0,
} as const;

const linkSx = { fontSize: '0.78rem', fontWeight: 600, color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } } as const;

/**
 * Admin › System Health › Diagnostics (admin plan SYS-03, CRM-337): each service's status, readiness checks with where
 * to fix them, versions and database migrations; Clear caches and the diagnostic bundle. Read on open and on the page's
 * Refresh (every check runs, the PDF one may start Chrome).
 */
export function DiagnosticsPanel({ notify }: { notify: (message: string, severity?: 'success' | 'error') => void }) {
    const query = useDiagnostics();
    const clear = useClearCaches();
    const [confirmClear, setConfirmClear] = useState(false);
    const [downloading, setDownloading] = useState(false);

    if (query.isLoading) return <PanelSkeleton />;
    if (query.isError || !query.data) return <Alert severity="error">{errorMessage(query.error, 'Could not run the diagnostics.')}</Alert>;
    const d = query.data;
    const problems = d.services.filter((s) => s.status !== 'ok').length + d.readiness.filter((r) => r.status === 'warning').length;

    const onClear = () =>
        clear.mutate(undefined, {
            onSuccess: ({ keys }) => {
                setConfirmClear(false);
                notify(keys === 0 ? 'Nothing was cached.' : `${fmtCount(keys)} cached ${keys === 1 ? 'entry' : 'entries'} cleared. They fill again as people use the CRM.`);
            },
            onError: (err) => notify(errorMessage(err, 'Could not clear the caches.'), 'error'),
        });
    const onDownload = async () => {
        setDownloading(true);
        try {
            const { blob, fileName } = await systemHealthService.diagnosticBundle();
            saveBlob(blob, fileName);
        } catch (err) {
            notify(errorMessage(err, 'Could not build the diagnostic bundle.'), 'error');
        } finally {
            setDownloading(false);
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Alert severity={problems === 0 ? 'success' : 'warning'}>
                {problems === 0 ? 'Everything the CRM runs on is working and set up.' : `${problems} ${problems === 1 ? 'thing needs' : 'things need'} a look below.`} Checked{' '}
                {fmtInstant(d.checkedAt)}.
            </Alert>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
                <SectionCard
                    title="Services"
                    subtitle={
                        <>
                            What the CRM runs on, checked <Ago iso={d.checkedAt} />.
                        </>
                    }
                >
                    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                        {d.services.map((s) => (
                            <Box component="li" key={s.key} sx={rowSx}>
                                <Box sx={{ pt: 0.15, flexShrink: 0 }}>{STATUS[s.status].icon}</Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                                        <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{s.label}</Typography>
                                        <TonePill tone={STATUS[s.status].tone}>{s.summary}</TonePill>
                                    </Box>
                                    {s.detail && <Typography sx={{ ...hintSx, mt: 0.25, overflowWrap: 'anywhere' }}>{s.detail}</Typography>}
                                </Box>
                                {s.ms !== null && <Typography sx={{ ...hintSx, flexShrink: 0, fontVariantNumeric: 'tabular-nums' }}>{fmtCount(s.ms)} ms</Typography>}
                            </Box>
                        ))}
                    </Box>
                </SectionCard>

                <SectionCard title="Readiness" subtitle="The settings a live CRM needs, and where each one is fixed.">
                    <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none' }}>
                        {d.readiness.map((r) => (
                            <Box component="li" key={r.key} sx={rowSx}>
                                <Box sx={{ pt: 0.15, flexShrink: 0 }}>{STATUS[r.status].icon}</Box>
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{r.label}</Typography>
                                    <Typography sx={{ ...hintSx, mt: 0.25, overflowWrap: 'anywhere' }}>{r.message}</Typography>
                                </Box>
                                {r.href && r.status !== 'ok' && (
                                    <Link component={NextLink} href={r.href} underline="hover" sx={{ ...linkSx, flexShrink: 0, pt: 0.15 }}>
                                        Open
                                    </Link>
                                )}
                            </Box>
                        ))}
                    </Box>
                </SectionCard>
            </Box>

            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1fr) minmax(0, 1fr)' }, gap: 2, alignItems: 'start' }}>
                <SectionCard title="Versions">
                    <Box component="dl" sx={{ m: 0, display: 'grid', gridTemplateColumns: 'minmax(0, max-content) minmax(0, 1fr)', columnGap: 2, rowGap: 0.75 }}>
                        {d.versions.map((v) => (
                            <React.Fragment key={v.label}>
                                <Typography component="dt" sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>
                                    {v.label}
                                </Typography>
                                <Typography component="dd" sx={{ m: 0, fontSize: '0.8rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                                    {v.value}
                                </Typography>
                            </React.Fragment>
                        ))}
                    </Box>
                </SectionCard>

                <SectionCard title="Database migrations" subtitle="Changes to the database's tables that come with each version.">
                    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                        <Typography sx={{ fontSize: '0.82rem', color: 'var(--crm-slate-900)' }}>
                            <strong>{fmtCount(d.migrations.applied)}</strong> applied
                            {d.migrations.latest ? `, the latest on ${fmtInstant(d.migrations.latest.appliedAt)}` : ''}.
                        </Typography>
                        {d.migrations.latest && <Typography sx={{ ...monoSx, color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' }}>{d.migrations.latest.name}</Typography>}
                        {d.migrations.pending.length > 0 && (
                            <Alert severity="warning">
                                Not applied yet: {d.migrations.pending.join(', ')}. Run <Box component="code" sx={monoSx}>npx prisma migrate deploy</Box> on the server.
                            </Alert>
                        )}
                        {d.migrations.failed.length > 0 && <Alert severity="error">Started but not finished: {d.migrations.failed.join(', ')}. Look at these before the next deploy.</Alert>}
                        {!d.migrations.folderRead && <Typography sx={hintSx}>The server could not read its migrations folder, so versions not yet applied are not listed.</Typography>}
                    </Box>
                </SectionCard>
            </Box>

            <SectionCard title="Maintenance">
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                        <Box sx={{ flex: '1 1 320px', minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Clear caches</Typography>
                            <Typography sx={hintSx}>
                                Drops the saved copies of dropdowns, form layouts, search results, dashboards and settings, so the next read comes from the database. Use it
                                when a change made outside the CRM doesn&apos;t show. Nothing is lost; pages are a little slower for a minute.
                            </Typography>
                        </Box>
                        <Button variant="outlined" startIcon={<CleaningServicesOutlinedIcon />} onClick={() => setConfirmClear(true)} sx={{ ...secondaryButtonSx, minHeight: 40, width: { xs: '100%', sm: 'auto' } }}>
                            Clear caches
                        </Button>
                    </Box>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap', pt: 1.5, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                        <Box sx={{ flex: '1 1 320px', minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>Diagnostic bundle</Typography>
                            <Typography sx={hintSx}>
                                A file with everything on this page, the job queues and workers, and the server settings, for whoever supports the CRM. Passwords, keys
                                and secrets only show as set or not set.
                            </Typography>
                        </Box>
                        <Button
                            variant="outlined"
                            startIcon={<DownloadRoundedIcon />}
                            onClick={() => void onDownload()}
                            disabled={downloading}
                            sx={{ ...secondaryButtonSx, minHeight: 40, width: { xs: '100%', sm: 'auto' } }}
                        >
                            {downloading ? 'Building…' : 'Download'}
                        </Button>
                    </Box>
                </Box>
            </SectionCard>

            <Dialog open={confirmClear} onClose={() => !clear.isPending && setConfirmClear(false)} fullWidth maxWidth="xs">
                <DialogTitle sx={{ fontWeight: 700, fontSize: '1rem' }}>Clear caches?</DialogTitle>
                <DialogContent>
                    <Typography sx={{ fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)' }}>
                        Every saved copy is dropped for everyone. No data changes. Pages load a little slower until the caches fill again.
                    </Typography>
                </DialogContent>
                <DialogActions sx={{ px: 3, pb: 2, gap: 1, flexWrap: 'wrap' }}>
                    <Button variant="outlined" onClick={() => setConfirmClear(false)} disabled={clear.isPending} sx={secondaryButtonSx}>
                        Cancel
                    </Button>
                    <Button variant="contained" onClick={onClear} disabled={clear.isPending} sx={primaryButtonSx}>
                        {clear.isPending ? 'Clearing…' : 'Clear caches'}
                    </Button>
                </DialogActions>
            </Dialog>
        </Box>
    );
}
