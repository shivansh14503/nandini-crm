'use client';

import React, { useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Box, Typography } from '@mui/material';
import DevicesOutlinedIcon from '@mui/icons-material/DevicesOutlined';
import { AppToast } from '@/components/common/AppToast';
import { PillTabs, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { SessionRulesEditor } from './SessionRulesEditor';
import { WhoIsSignedIn } from './WhoIsSignedIn';

type Tab = 'signed-in' | 'rules';

/**
 * Admin › Sessions (admin plan SEC-02): "Who's signed in" (everyone's sessions, with Sign out) and "Session rules"
 * (sessions at once, idle timeout, longest session; for everyone and per role). `?tab=rules` opens the rules.
 */
export function SessionsAdminView() {
    const router = useRouter();
    const params = useSearchParams();
    const tab: Tab = params.get('tab') === 'rules' ? 'rules' : 'signed-in';
    const [rulesDirty, setRulesDirty] = useState(false);
    const [toast, setToast] = useState<{ open: boolean; message: string; severity: 'success' | 'error' }>({ open: false, message: '', severity: 'success' });
    const notify = useCallback((message: string, severity: 'success' | 'error' = 'success') => setToast({ open: true, message, severity }), []);

    const setTab = (next: Tab) => {
        if (next === tab) return;
        if (rulesDirty && tab === 'rules' && !window.confirm('You have unsaved session rule changes. Leave them?')) return;
        router.replace(next === 'rules' ? `${ROUTES.ADMIN_SESSIONS}?tab=rules` : ROUTES.ADMIN_SESSIONS, { scroll: false });
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 2 }}>
                <Box
                    sx={{
                        width: 40,
                        height: 40,
                        borderRadius: '10px',
                        backgroundColor: 'var(--mui-palette-primary-soft)',
                        border: '1px solid var(--mui-palette-primary-softBorder)',
                        color: 'var(--crm-text-blue-600)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        flexShrink: 0,
                    }}
                >
                    <DevicesOutlinedIcon />
                </Box>
                <Box sx={{ flex: 1, minWidth: { xs: 0, sm: 220 }, flexBasis: { xs: 'calc(100% - 56px)', sm: 'auto' } }}>
                    <Typography component="h1" sx={{ fontWeight: 700, fontSize: '1.1rem', color: 'var(--crm-slate-900)' }}>
                        Sessions
                    </Typography>
                    <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', mt: 0.25 }}>
                        See who&apos;s signed in and where, sign people out, and set how many devices and how long a session may last.
                    </Typography>
                </Box>
            </Box>

            <PillTabs<Tab>
                items={[
                    { key: 'signed-in', label: 'Who’s signed in' },
                    { key: 'rules', label: 'Session rules', hasUnsaved: rulesDirty, unsavedTooltip: 'Unsaved changes' },
                ]}
                value={tab}
                onChange={setTab}
            />

            {tab === 'signed-in' ? <WhoIsSignedIn notify={notify} /> : <SessionRulesEditor notify={notify} onDirtyChange={setRulesDirty} />}

            <AppToast open={toast.open} message={toast.message} severity={toast.severity} onClose={() => setToast((t) => ({ ...t, open: false }))} />
        </Box>
    );
}
