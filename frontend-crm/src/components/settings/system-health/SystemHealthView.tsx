'use client';

import React, { useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { Box, Button, Typography } from '@mui/material';
import StorageOutlinedIcon from '@mui/icons-material/StorageOutlined';
import BackupOutlinedIcon from '@mui/icons-material/BackupOutlined';
import RefreshRoundedIcon from '@mui/icons-material/RefreshRounded';
import TuneRoundedIcon from '@mui/icons-material/TuneRounded';
import { AppToast } from '@/components/common/AppToast';
import { PillTabs, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { systemHealthKeys } from '@/hooks/queries/useSystemHealth';
import type { SystemHealthTab } from '@/types/systemHealth.types';
import { useDisplayFormats } from '@/utils/formats';
import { BackupsPanel } from './BackupsPanel';
import { HealthWarningSettingsDialog } from './HealthWarningSettingsDialog';
import { StoragePanel } from './StoragePanel';

const TABS: { key: SystemHealthTab; label: string; icon: React.ReactNode }[] = [
    { key: 'storage', label: 'Storage', icon: <StorageOutlinedIcon sx={{ fontSize: 17 }} /> },
    { key: 'backups', label: 'Backups', icon: <BackupOutlinedIcon sx={{ fontSize: 17 }} /> },
];

const buttonSx = { ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } } as const;

/**
 * Admin › Storage & Backups (DAT-07 storage watch, DAT-08 backup status): how full the database is against its size
 * limit (the SQL Server Express cap, or one an admin set; CRM-259), and when the last backups ran, with a restore drill checklist. The tab follows `?tab=`
 * (`storage` | `backups`), so the bell's `system_health` notifications open the right one.
 */
export function SystemHealthView() {
    // Re-renders the counts and dates when the company formats change.
    useDisplayFormats();
    const router = useRouter();
    const params = useSearchParams();
    const queryClient = useQueryClient();
    const tab: SystemHealthTab = params.get('tab') === 'backups' ? 'backups' : 'storage';
    const [settingsOpen, setSettingsOpen] = useState(false);
    const [refreshing, setRefreshing] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = useCallback((message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity }), []);

    const changeTab = (next: SystemHealthTab) => {
        if (next !== tab) router.replace(`${ROUTES.ADMIN_SYSTEM_HEALTH}?tab=${next}`, { scroll: false });
    };
    const refresh = async () => {
        setRefreshing(true);
        try {
            await queryClient.refetchQueries({ queryKey: systemHealthKeys.all, type: 'active' });
        } finally {
            setRefreshing(false);
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 1.5, alignItems: 'flex-start', flexWrap: 'wrap' }}>
                <Box
                    aria-hidden
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        flexShrink: 0,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                    }}
                >
                    <StorageOutlinedIcon />
                </Box>
                <Box sx={{ minWidth: 0, flex: '1 1 320px' }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Storage &amp; Backups
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25, lineHeight: 1.55 }}>
                        How full the database is against its size limit (the SQL Server Express cap, or one you set), what takes the space, and when the last backups ran. Backups themselves
                        run on the SQL Server; this page reads their history and warns the Monitoring admins when something needs attention.
                    </Typography>
                </Box>
                <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', width: { xs: '100%', sm: 'auto' } }}>
                    <Button variant="outlined" startIcon={<RefreshRoundedIcon />} onClick={() => void refresh()} disabled={refreshing} sx={buttonSx}>
                        {refreshing ? 'Refreshing…' : 'Refresh'}
                    </Button>
                    <Button variant="outlined" startIcon={<TuneRoundedIcon />} onClick={() => setSettingsOpen(true)} sx={buttonSx}>
                        Warning settings
                    </Button>
                </Box>
            </Box>

            <PillTabs items={TABS} value={tab} onChange={changeTab} />

            <Box role="tabpanel" aria-label={tab === 'storage' ? 'Storage' : 'Backups'} sx={{ minWidth: 0 }}>
                {tab === 'storage' ? <StoragePanel /> : <BackupsPanel notify={notify} />}
            </Box>

            <HealthWarningSettingsDialog open={settingsOpen} onClose={() => setSettingsOpen(false)} notify={notify} />
            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
