'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Skeleton, Switch, Tooltip, Typography } from '@mui/material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import VideocamOutlinedIcon from '@mui/icons-material/VideocamOutlined';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import ChatOutlinedIcon from '@mui/icons-material/ChatOutlined';
import SmsOutlinedIcon from '@mui/icons-material/SmsOutlined';
import PhoneInTalkOutlinedIcon from '@mui/icons-material/PhoneInTalkOutlined';
import ArrowForwardRoundedIcon from '@mui/icons-material/ArrowForwardRounded';
import KeyOutlinedIcon from '@mui/icons-material/KeyOutlined';
import { AppToast } from '@/components/common/AppToast';
import { errorMessage, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useConnectors, useQevMutations } from '@/hooks/queries/useConnectors';
import { CONNECTOR_CATEGORIES, CONNECTOR_CATEGORY_LABELS, type Connector, type ConnectorHealth } from '@/types/connector.types';
import { fmtCount, fmtInstant } from '@/utils/formats';
import { QevKeyDialog } from './QevKeyDialog';

const ICONS: Record<string, React.ReactNode> = {
    google: <CalendarMonthOutlinedIcon />,
    microsoft: <CalendarMonthOutlinedIcon />,
    zoom: <VideocamOutlinedIcon />,
    quickemailverification: <MarkEmailReadOutlinedIcon />,
    indiamart: <StorefrontOutlinedIcon />,
    whatsapp: <ChatOutlinedIcon />,
    sms: <SmsOutlinedIcon />,
    telephony: <PhoneInTalkOutlinedIcon />,
};

const HEALTH: Record<ConnectorHealth, { label: string; sx: object }> = {
    ok: { label: 'Working', sx: { backgroundColor: 'var(--mui-palette-success-soft)', color: 'var(--mui-palette-success-main)', borderColor: 'var(--mui-palette-success-softBorder)' } },
    warning: { label: 'Needs a look', sx: { backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', borderColor: 'var(--mui-palette-warning-softBorder)' } },
    error: { label: 'Failing', sx: { backgroundColor: 'var(--mui-palette-error-soft)', color: 'var(--mui-palette-error-main)', borderColor: 'var(--mui-palette-error-softBorder)' } },
    off: { label: 'Off', sx: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' } },
    not_configured: { label: 'Not set up', sx: { backgroundColor: 'var(--mui-palette-background-subtle)', color: 'var(--mui-palette-text-secondary)', borderColor: 'var(--mui-palette-border-main)' } },
    unavailable: { label: 'Coming soon', sx: { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)', borderColor: 'var(--mui-palette-primary-softBorder)' } },
};

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', overflowWrap: 'anywhere' } as const;

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <Box sx={{ minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.7rem', fontWeight: 700, letterSpacing: '0.02em', textTransform: 'uppercase', color: 'var(--mui-palette-text-muted)' }}>{label}</Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{children}</Typography>
        </Box>
    );
}

function ConnectorCard({ connector, onSetUp, onToggle, toggling }: { connector: Connector; onSetUp: () => void; onToggle: (on: boolean) => void; toggling: boolean }) {
    const health = connector.availability === 'live' ? HEALTH[connector.health] : { ...HEALTH.unavailable, label: connector.availability === 'planned' ? 'Planned' : 'Coming soon' };
    const live = connector.availability === 'live';
    const errorIsLatest = Boolean(connector.lastErrorAt && (!connector.lastOkAt || connector.lastErrorAt > connector.lastOkAt));
    return (
        <Box
            component="li"
            sx={{
                listStyle: 'none',
                p: 1.75,
                borderRadius: '12px',
                border: '1px solid var(--mui-palette-border-main)',
                backgroundColor: live ? 'var(--mui-palette-background-paper)' : 'var(--mui-palette-background-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 1.25,
                minWidth: 0,
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1.25 }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        flexShrink: 0,
                        borderRadius: '10px',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        color: 'var(--mui-palette-primary-main)',
                    }}
                >
                    {ICONS[connector.key] ?? <KeyOutlinedIcon />}
                </Box>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                        <Typography component="h3" sx={{ fontSize: '0.95rem', fontWeight: 700, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>
                            {connector.label}
                        </Typography>
                        <Box component="span" sx={{ px: 1, py: 0.25, borderRadius: '999px', border: '1px solid', fontSize: '0.7rem', fontWeight: 700, whiteSpace: 'nowrap', ...health.sx }}>
                            {health.label}
                        </Box>
                    </Box>
                    <Typography sx={{ ...smallText, mt: 0.25 }}>{connector.description}</Typography>
                </Box>
                {live && connector.managedOn === 'hub' && connector.enabled !== null && (
                    <Tooltip title={connector.enabled ? 'Switch off' : 'Switch on'}>
                        <Switch
                            checked={connector.enabled}
                            disabled={toggling || connector.setup?.serverEnabled === false}
                            onChange={(e) => onToggle(e.target.checked)}
                            slotProps={{ input: { 'aria-label': `${connector.label} on` } }}
                        />
                    </Tooltip>
                )}
            </Box>

            {live ? (
                <>
                    <Typography sx={{ ...smallText, color: connector.health === 'error' ? 'var(--mui-palette-error-main)' : connector.health === 'warning' ? 'var(--crm-amber-700)' : smallText.color }}>
                        {connector.healthText}
                    </Typography>
                    <Box sx={{ display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr) minmax(0, 1fr)', sm: 'repeat(3, minmax(0, 1fr))' } }}>
                        <Fact label="Last run">{connector.lastRunAt ? fmtInstant(connector.lastRunAt) : 'Never'}</Fact>
                        <Fact label="Usage">{connector.usage ? `${fmtCount(connector.usage.value)} ${connector.usage.label}` : '—'}</Fact>
                        <Fact label="Last error">{connector.lastErrorAt ? fmtInstant(connector.lastErrorAt) : 'None'}</Fact>
                    </Box>
                    {connector.lastError && errorIsLatest && (
                        <Box sx={{ p: 1, borderRadius: '8px', backgroundColor: 'var(--mui-palette-error-soft)', border: '1px solid var(--mui-palette-error-softBorder)' }}>
                            <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-error-main)', overflowWrap: 'anywhere' }}>{connector.lastError}</Typography>
                        </Box>
                    )}
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', mt: 'auto' }}>
                        {connector.managedOn === 'calendar' ? (
                            <Button component={Link} href={ROUTES.API_INTEGRATIONS} variant="outlined" endIcon={<ArrowForwardRoundedIcon />} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                                Manage
                            </Button>
                        ) : connector.managedOn === 'hub' ? (
                            <>
                                <Button variant="contained" startIcon={<KeyOutlinedIcon />} sx={{ ...primaryButtonSx, minHeight: 40 }} onClick={onSetUp}>
                                    {connector.setup?.savedKey ? 'Change key' : 'Set up key'}
                                </Button>
                                {connector.key === 'quickemailverification' && (
                                    <Button component={Link} href={ROUTES.EMAIL_VALIDATION} variant="outlined" endIcon={<ArrowForwardRoundedIcon />} sx={{ ...secondaryButtonSx, minHeight: 40 }}>
                                        Email Validation
                                    </Button>
                                )}
                            </>
                        ) : null}
                    </Box>
                </>
            ) : (
                <Typography sx={smallText}>{connector.availability === 'coming_soon' ? `Coming with ${connector.planItem}.` : `Planned (${connector.planItem}).`}</Typography>
            )}
        </Box>
    );
}

/**
 * Admin › Integrations (INT-07, Jira CRM-274): every outside service the CRM uses or will use, grouped by what it does,
 * each with on / off, health, last run, last error and usage. Google and Microsoft are managed on API Integrations;
 * QuickEmailVerification's key is set here (sealed on the server).
 */
export function ConnectorsHubView() {
    const connectors = useConnectors();
    const { save } = useQevMutations();
    const [setUp, setSetUp] = useState<Connector | null>(null);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = (message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity });

    const list = connectors.data ?? [];
    const live = list.filter((c) => c.availability === 'live');
    const failing = live.filter((c) => c.health === 'error').length;

    const toggle = (connector: Connector, on: boolean) =>
        save.mutate(
            { enabled: on },
            {
                onSuccess: () => notify(on ? `${connector.label} is on.` : `${connector.label} is off.`),
                onError: (err) => notify(errorMessage(err, 'Could not change it.'), 'error'),
            },
        );

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography component="h1" sx={{ fontSize: { xs: '1.15rem', md: '1.3rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Integrations
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.85rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820 }}>
                    The outside services the CRM connects to: whether each is on and working, when it last ran, its last error and how much it is used.
                </Typography>
            </Box>

            {connectors.isLoading ? (
                <Box sx={{ display: 'grid', gap: 1.5, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
                    {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} variant="rounded" height={180} />
                    ))}
                </Box>
            ) : connectors.isError ? (
                <Alert severity="error">{errorMessage(connectors.error, 'Could not load the integrations.')}</Alert>
            ) : (
                <>
                    {failing > 0 && (
                        <Alert severity="error">
                            {failing === 1 ? 'One integration is failing.' : `${failing} integrations are failing.`} Open it below to see the last error.
                        </Alert>
                    )}
                    {CONNECTOR_CATEGORIES.map((category) => {
                        const items = list.filter((c) => c.category === category);
                        if (!items.length) return null;
                        return (
                            <Box key={category} component="section" sx={{ ...surfaceSx, p: { xs: 1.5, md: 2 }, display: 'flex', flexDirection: 'column', gap: 1.25, minWidth: 0 }}>
                                <Typography component="h2" sx={{ fontSize: '0.92rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>
                                    {CONNECTOR_CATEGORY_LABELS[category]}
                                </Typography>
                                <Box component="ul" sx={{ m: 0, p: 0, display: 'grid', gap: 1.25, gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' } }}>
                                    {items.map((c) => (
                                        <ConnectorCard key={c.key} connector={c} onSetUp={() => setSetUp(c)} onToggle={(on) => toggle(c, on)} toggling={save.isPending} />
                                    ))}
                                </Box>
                            </Box>
                        );
                    })}
                </>
            )}

            {setUp && <QevKeyDialog connector={list.find((c) => c.key === setUp.key) ?? setUp} onClose={() => setSetUp(null)} onSaved={(m) => notify(m)} />}
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
