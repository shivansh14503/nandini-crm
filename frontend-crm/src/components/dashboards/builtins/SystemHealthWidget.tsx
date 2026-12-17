'use client';

import React from 'react';
import Link from 'next/link';
import { Alert, Box, Typography } from '@mui/material';
import CheckCircleRoundedIcon from '@mui/icons-material/CheckCircleRounded';
import ErrorRoundedIcon from '@mui/icons-material/ErrorRounded';
import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded';
import type { SvgIconComponent } from '@mui/icons-material';
import { hintSx } from '@/components/reports/reportUi';
import { relativeTime } from '@/components/settings/audit-log/auditLogUi';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useDiagnostics } from '@/hooks/queries/useSystemHealth';
import type { ServiceStatus } from '@/types/systemHealth.types';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import { oneLineSx, WidgetLoading, widgetMoreLinkSx, WidgetOpenLink } from '../WidgetCard';

/**
 * "System health" (CRM-598), for admins of the Monitoring area: the live checks of Admin › System Health › Diagnostics
 * (what the CRM runs on), the ones that need a look first. It reads the same checks as that page, less often than the
 * rest of the dashboard because every read runs them all.
 */

/** How often the widget runs the checks again while it is on screen. */
const HEALTH_REFRESH_MS = 5 * 60_000;

const STATUS: Record<ServiceStatus, { Icon: SvgIconComponent; color: string; rank: number }> = {
    error: { Icon: ErrorRoundedIcon, color: 'var(--mui-palette-error-main)', rank: 0 },
    warning: { Icon: WarningAmberRoundedIcon, color: 'var(--mui-palette-warning-main)', rank: 1 },
    ok: { Icon: CheckCircleRoundedIcon, color: 'var(--mui-palette-success-main)', rank: 2 },
};

export function SystemHealthBody() {
    useDisplayFormats();
    const query = useDiagnostics(true, HEALTH_REFRESH_MS);
    if (query.isLoading) return <WidgetLoading />;
    if (!query.data) return <Alert severity="error">{errorMessage(query.error, 'Could not run the checks.')}</Alert>;
    const { services, readiness, checkedAt } = query.data;
    const ordered = [...services].sort((a, b) => STATUS[a.status].rank - STATUS[b.status].rank);
    const down = services.filter((s) => s.status !== 'ok').length;
    const worst: ServiceStatus = ordered[0]?.status ?? 'ok';
    const settings = readiness.filter((r) => r.status === 'warning').length;
    const { Icon, color } = STATUS[worst];
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, flex: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.25, minWidth: 0 }}>
                <Icon aria-hidden sx={{ fontSize: 30, flexShrink: 0, color }} />
                <Box sx={{ minWidth: 0 }}>
                    <Typography sx={{ fontSize: '1rem', fontWeight: 800, lineHeight: 1.25, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                        {down === 0 ? 'Everything is working' : `${fmtCount(down)} of ${fmtCount(services.length)} ${down === 1 ? 'needs' : 'need'} a look`}
                    </Typography>
                    <Typography sx={{ ...hintSx, fontSize: '0.74rem' }}>Checked {relativeTime(checkedAt).toLowerCase()}</Typography>
                </Box>
            </Box>
            <Box component="ul" aria-label="Services" sx={{ m: 0, p: 0, listStyle: 'none', display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                {ordered.map((service) => {
                    const status = STATUS[service.status];
                    return (
                        <Box component="li" key={service.key} sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 0.6, minWidth: 0, borderTop: '1px solid var(--mui-palette-border-light)' }}>
                            <status.Icon aria-hidden sx={{ fontSize: 16, flexShrink: 0, color: status.color }} />
                            <Typography sx={{ flex: 1, minWidth: 0, fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', ...oneLineSx }}>{service.label}</Typography>
                            <Typography sx={{ ...hintSx, fontSize: '0.74rem', maxWidth: '50%', fontWeight: service.status === 'ok' ? 500 : 700, color: service.status === 'ok' ? hintSx.color : status.color, ...oneLineSx }}>
                                {service.summary}
                            </Typography>
                        </Box>
                    );
                })}
            </Box>
            {settings > 0 && (
                <Box component={Link} href={ROUTES.ADMIN_SYSTEM_HEALTH} sx={{ ...widgetMoreLinkSx, px: 0 }}>
                    {fmtCount(settings)} {settings === 1 ? 'setting needs' : 'settings need'} a look
                </Box>
            )}
        </Box>
    );
}

export function SystemHealthAction() {
    return <WidgetOpenLink href={ROUTES.ADMIN_SYSTEM_HEALTH} label="Open System Health" />;
}
