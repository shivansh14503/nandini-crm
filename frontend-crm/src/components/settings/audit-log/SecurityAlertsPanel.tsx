'use client';

import React, { useState } from 'react';
import { Alert, Box, Button, ButtonBase, Tooltip, Typography } from '@mui/material';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import ChevronLeftRoundedIcon from '@mui/icons-material/ChevronLeftRounded';
import GppGoodOutlinedIcon from '@mui/icons-material/GppGoodOutlined';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { TableSkeleton } from '@/components/common/skeletons';
import { EmptyState, errorMessage, PillTabs, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useSecurityAlerts } from '@/hooks/queries/useSecurityAlerts';
import {
    SECURITY_ALERT_STATUS_LABELS,
    securityAlertRuleLabel,
    type SecurityAlertListItem,
    type SecurityAlertSeverity,
    type SecurityAlertStatus,
    type SecurityAlertStatusFilter,
} from '@/types/securityAlert.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { TONES, relativeTime, type Tone } from './auditLogUi';
import { AlertRulesDialog } from './AlertRulesDialog';

const PAGE_SIZE = 25;

const STATUS_PILLS: { key: SecurityAlertStatusFilter; label: string }[] = [
    { key: 'open', label: 'Open' },
    { key: 'acknowledged', label: 'Acknowledged' },
    { key: 'resolved', label: 'Resolved' },
    { key: 'all', label: 'All' },
];

const SEVERITY_TONES: Record<SecurityAlertSeverity, Tone> = { CRITICAL: TONES.error, WARNING: TONES.warning };
const SEVERITY_LABELS: Record<SecurityAlertSeverity, string> = { CRITICAL: 'Critical', WARNING: 'Warning' };
const STATUS_TONES: Record<SecurityAlertStatus, Tone> = { open: TONES.warning, acknowledged: TONES.info, resolved: TONES.success };

function TonePill({ tone, children }: { tone: Tone; children: React.ReactNode }) {
    return (
        <Box
            component="span"
            sx={{
                display: 'inline-flex',
                alignItems: 'center',
                px: 1,
                py: 0.15,
                borderRadius: '9999px',
                fontSize: '0.7rem',
                fontWeight: 700,
                whiteSpace: 'nowrap',
                color: tone.color,
                backgroundColor: tone.bg,
                border: `1px solid ${tone.border}`,
            }}
        >
            {children}
        </Box>
    );
}

export function SeverityPill({ severity }: { severity: SecurityAlertSeverity | string }) {
    const key: SecurityAlertSeverity = severity === 'CRITICAL' ? 'CRITICAL' : 'WARNING';
    return <TonePill tone={SEVERITY_TONES[key]}>{SEVERITY_LABELS[key]}</TonePill>;
}

export function AlertStatusPill({ status }: { status: SecurityAlertStatus }) {
    return <TonePill tone={STATUS_TONES[status] ?? TONES.neutral}>{SECURITY_ALERT_STATUS_LABELS[status] ?? status}</TonePill>;
}

/** Desktop: one line per alert under a header row. Phones and tablets: a card, title on top and the facts below. */
const rowGridSx = {
    display: 'grid',
    alignItems: { xs: 'start', md: 'center' },
    columnGap: 2,
    rowGap: 0.75,
    gridTemplateColumns: {
        xs: 'minmax(0, 1fr) auto 20px',
        md: '96px minmax(0, 3fr) 80px minmax(0, 1.2fr) 120px 20px',
    },
    gridTemplateAreas: {
        xs: '"title title go" "severity status ." "events time ."',
        md: '"severity title events time status go"',
    },
} as const;

const headSx = {
    fontSize: '0.7rem',
    fontWeight: 700,
    color: 'var(--crm-slate-600)',
    textTransform: 'uppercase',
    letterSpacing: '0.03em',
    whiteSpace: 'nowrap',
} as const;

function AlertRow({ alert, selected, onOpen }: { alert: SecurityAlertListItem; selected: boolean; onOpen: () => void }) {
    return (
        <ButtonBase
            onClick={onOpen}
            aria-label={`Open alert: ${alert.title}`}
            sx={{
                ...rowGridSx,
                width: '100%',
                textAlign: 'left',
                px: 2,
                py: 1.25,
                minHeight: 48,
                borderBottom: '1px solid var(--mui-palette-border-light)',
                backgroundColor: selected ? 'var(--mui-palette-primary-soft)' : 'transparent',
                transition: 'background-color 0.12s ease',
                '&:hover': { backgroundColor: selected ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-hover)' },
                '&.Mui-focusVisible': { outline: '2px solid rgb(var(--crm-accent-rgb) / 0.45)', outlineOffset: -2 },
            }}
        >
            <Box sx={{ gridArea: 'severity' }}>
                <SeverityPill severity={alert.severity} />
            </Box>
            <Box sx={{ gridArea: 'title', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{alert.title}</Typography>
                <Typography sx={{ fontSize: '0.72rem', color: 'var(--mui-palette-text-secondary)' }}>{securityAlertRuleLabel(alert.rule)}</Typography>
            </Box>
            <Box sx={{ gridArea: 'events', minWidth: 0 }}>
                <Typography sx={{ fontSize: '0.8rem', fontWeight: 700, color: 'var(--crm-slate-700)', whiteSpace: 'nowrap' }}>
                    {fmtCount(alert.eventCount)}
                    <Box component="span" sx={{ display: { xs: 'inline', md: 'none' }, fontWeight: 500, color: 'var(--mui-palette-text-secondary)' }}>
                        {alert.eventCount === 1 ? ' event' : ' events'}
                    </Box>
                </Typography>
            </Box>
            <Box sx={{ gridArea: 'time', minWidth: 0, justifySelf: { xs: 'end', md: 'start' } }}>
                <Tooltip title={fmtInstant(alert.createdAt)}>
                    <Typography component="span" sx={{ fontSize: '0.78rem', color: 'var(--crm-slate-700)', whiteSpace: 'nowrap' }}>
                        {relativeTime(alert.createdAt)}
                    </Typography>
                </Tooltip>
            </Box>
            <Box sx={{ gridArea: 'status', justifySelf: { xs: 'end', md: 'start' } }}>
                <AlertStatusPill status={alert.status} />
            </Box>
            <ChevronRightRoundedIcon sx={{ gridArea: 'go', fontSize: 20, color: 'var(--mui-palette-text-muted)', alignSelf: 'center' }} />
        </ButtonBase>
    );
}

/**
 * Alerts tab of the Audit Log (SEC-12): status pills, the alerts (newest first, 25 a page) and the Alert rules
 * button. Returns the toolbar and the body, laid out by the page like the Users tab.
 */
export function useSecurityAlertsPanel({
    enabled,
    selectedId,
    onOpen,
    notify,
}: {
    enabled: boolean;
    selectedId: number | null;
    onOpen: (id: number) => void;
    notify: (message: string, severity?: 'success' | 'error') => void;
}) {
    const [status, setStatus] = useState<SecurityAlertStatusFilter>('open');
    const [page, setPage] = useState(1);
    const [rulesOpen, setRulesOpen] = useState(false);
    const query = useSecurityAlerts(status, page, PAGE_SIZE, enabled);
    const data = query.data;
    const pages = data ? Math.max(1, Math.ceil(data.total / Math.max(1, data.pageSize))) : 1;
    // The last page emptied (alerts resolved by someone else): show the new last page.
    if (data && !query.isPlaceholderData && data.items.length === 0 && page > 1 && pages < page) setPage(pages);

    const toolbar = (
        <>
            <PillTabs<SecurityAlertStatusFilter>
                items={STATUS_PILLS}
                value={status}
                onChange={(next) => {
                    setStatus(next);
                    setPage(1);
                }}
                sx={{ flexWrap: 'wrap', rowGap: 0.75 }}
            />
            <Box sx={{ flex: 1 }} />
            <Button variant="outlined" size="small" startIcon={<TuneRoundedIcon />} sx={{ ...secondaryButtonSx, height: 36 }} onClick={() => setRulesOpen(true)}>
                Alert rules
            </Button>
        </>
    );

    const emptyText: Record<SecurityAlertStatusFilter, string> = {
        open: 'No open alerts. New ones show here, in the bell and (when turned on) by email to the Monitoring admins.',
        acknowledged: 'No acknowledged alerts.',
        resolved: 'No resolved alerts yet.',
        all: 'No alerts have been raised yet.',
    };

    const body = (
        <>
            {query.isLoading ? (
                <Box sx={{ p: 2 }}>
                    <TableSkeleton rows={6} columns={5} toolbar={false} />
                </Box>
            ) : query.isError && !data ? (
                <Alert severity="error" sx={{ m: 2 }}>
                    {errorMessage(query.error, 'Could not load the alerts.')}
                </Alert>
            ) : !data || data.items.length === 0 ? (
                <EmptyState icon={<GppGoodOutlinedIcon />} title="No alerts" description={emptyText[status]} />
            ) : (
                <Box sx={{ opacity: query.isPlaceholderData ? 0.6 : 1, transition: 'opacity 0.15s ease' }}>
                    <Box
                        sx={{
                            ...rowGridSx,
                            display: { xs: 'none', md: 'grid' },
                            px: 2,
                            py: 1.1,
                            backgroundColor: 'var(--mui-palette-background-subtle)',
                            borderBottom: '1px solid var(--mui-palette-border-main)',
                        }}
                    >
                        <Typography sx={{ ...headSx, gridArea: 'severity' }}>Severity</Typography>
                        <Typography sx={{ ...headSx, gridArea: 'title' }}>Alert</Typography>
                        <Typography sx={{ ...headSx, gridArea: 'events' }}>Events</Typography>
                        <Typography sx={{ ...headSx, gridArea: 'time' }}>Raised</Typography>
                        <Typography sx={{ ...headSx, gridArea: 'status' }}>Status</Typography>
                    </Box>
                    {data.items.map((alert) => (
                        <AlertRow key={alert.id} alert={alert} selected={alert.id === selectedId} onOpen={() => onOpen(alert.id)} />
                    ))}
                    <Box sx={{ px: 2, py: 1.25, display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography sx={{ flex: 1, minWidth: 160, fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)' }}>
                            {fmtCount(data.total)} alert{data.total === 1 ? '' : 's'}
                            {pages > 1 ? ` · page ${fmtCount(data.page)} of ${fmtCount(pages)}` : ''}
                        </Typography>
                        {pages > 1 && (
                            <Box sx={{ display: 'flex', gap: 1 }}>
                                <Button
                                    variant="outlined"
                                    size="small"
                                    startIcon={<ChevronLeftRoundedIcon />}
                                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                                    disabled={page <= 1 || query.isFetching}
                                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                                >
                                    Newer
                                </Button>
                                <Button
                                    variant="outlined"
                                    size="small"
                                    endIcon={<ChevronRightRoundedIcon />}
                                    sx={{ ...secondaryButtonSx, minHeight: 36 }}
                                    disabled={page >= pages || query.isFetching}
                                    onClick={() => setPage((p) => p + 1)}
                                >
                                    Older
                                </Button>
                            </Box>
                        )}
                    </Box>
                </Box>
            )}
            <AlertRulesDialog open={rulesOpen} onClose={() => setRulesOpen(false)} notify={notify} />
        </>
    );

    return { toolbar, body };
}
