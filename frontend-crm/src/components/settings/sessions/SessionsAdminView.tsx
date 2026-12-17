'use client';

import React, { useCallback, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Box } from '@mui/material';
import DevicesOutlinedIcon from '@mui/icons-material/DevicesOutlined';
import { AppToast } from '@/components/common/AppToast';
import { PillTabs } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { SessionRulesEditor } from './SessionRulesEditor';
import { WhoIsSignedIn } from './WhoIsSignedIn';
import { AdminPageHeader } from '@/components/settings/AdminPageHeader';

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
            <AdminPageHeader
                icon={<DevicesOutlinedIcon />}
                title="Sessions"
                description={
                    <>
                        See who&apos;s signed in and where, sign people out, and set how many devices and how long a session may last.
                    </>
                }
            />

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
