'use client';

import { useCallback, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { Alert, Box, Button, Skeleton } from '@mui/material';
import PersonOutlineRoundedIcon from '@mui/icons-material/PersonOutlineRounded';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import NotificationsNoneRoundedIcon from '@mui/icons-material/NotificationsNoneRounded';
import LinkRoundedIcon from '@mui/icons-material/LinkRounded';
import ScheduleRoundedIcon from '@mui/icons-material/ScheduleRounded';
import { AppToast } from '@/components/common/AppToast';
import { CalendarConnectionsCard } from '@/components/integrations/CalendarConnectionsCard';
import { EmailLoggingStatusCard } from '@/components/integrations/EmailLoggingStatusCard';
import { PillTabs, errorMessage, secondaryButtonSx, surfaceSx, type PillTabItem } from '@/components/settings/form-customization/builderUi';
import { usePulseMe } from '@/hooks/queries/usePulse';
import { useMyProfile } from '@/hooks/queries/useProfile';
import { useAuth } from '@/context/AuthContext';
import type { ProfileDto } from '@/types/profile.types';
import { ChangePasswordCard } from './ChangePasswordCard';
import { MyDayPanel } from './MyDayPanel';
import { NotificationsPanel } from './NotificationsPanel';
import { PersonalDetailsCard } from './PersonalDetailsCard';
import { ProfileHeaderCard } from './ProfileHeaderCard';
import { SessionsCard } from './SessionsCard';
import { WorkDetailsCard } from './WorkDetailsCard';
import { AccessDetailsCard } from './AccessDetailsCard';
import { EmailSignatureCard } from './EmailSignatureCard';
import { GmailSendingCard } from './GmailSendingCard';
import { PdfSignatureCard } from './PdfSignatureCard';

export type ToastSeverity = 'success' | 'error' | 'info' | 'warning';
/** Shows a top-right toast on the profile page. */
export type Notify = (message: string, severity?: ToastSeverity) => void;

type ProfileTab = 'profile' | 'notifications' | 'connected-accounts' | 'security' | 'my-day';

const TABS: PillTabItem<ProfileTab>[] = [
    { key: 'profile', label: 'Profile', icon: <PersonOutlineRoundedIcon sx={{ fontSize: 17 }} /> },
    { key: 'notifications', label: 'Notifications', icon: <NotificationsNoneRoundedIcon sx={{ fontSize: 17 }} /> },
    { key: 'connected-accounts', label: 'Connected accounts', icon: <LinkRoundedIcon sx={{ fontSize: 17 }} /> },
    { key: 'security', label: 'Security', icon: <ShieldOutlinedIcon sx={{ fontSize: 17 }} /> },
];

/** Only while Pulse shows everybody their own day (Pulse settings). */
const MY_DAY_TAB: PillTabItem<ProfileTab> = { key: 'my-day', label: 'My day', icon: <ScheduleRoundedIcon sx={{ fontSize: 17 }} /> };

function ProfileSkeleton() {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2 }} aria-busy aria-label="Loading your profile">
            <Box sx={{ ...surfaceSx, p: { xs: 2, md: 2.5 }, display: 'flex', gap: 2.5, alignItems: 'center', flexDirection: { xs: 'column', sm: 'row' } }}>
                <Skeleton variant="circular" width={88} height={88} />
                <Box sx={{ flex: 1, width: '100%' }}>
                    <Skeleton width="45%" height={30} />
                    <Skeleton width="30%" />
                    <Skeleton width="55%" />
                </Box>
            </Box>
            <Skeleton variant="rounded" width={200} height={36} />
            <Skeleton variant="rounded" height={260} />
        </Box>
    );
}

/**
 * My Profile: header card, then the Profile, Notifications, Connected accounts, Security and (while Pulse is on) My day
 * tabs (`?tab=notifications|connected-accounts|security|my-day`).
 *
 * Connected accounts hosts Gmail sending (the user's own Gmail for record emails, CRM-615) and the self-contained
 * CalendarConnectionsCard. The OAuth callback lands on
 * `?tab=connected-accounts&calendar=connected|error&reason=&provider=`: the card reads those params itself and drops
 * only them, so `?tab=` stays; a tab switch keeps every other param, as before.
 */
export function ProfileView() {
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const { data: pulse } = usePulseMe();
    const asked = searchParams.get('tab');
    // Until it is known, a link to My day waits there instead of showing Profile first.
    const tabs = (pulse ? pulse.ownDay : asked === MY_DAY_TAB.key) ? [...TABS, MY_DAY_TAB] : TABS;
    // Anything unknown opens Profile.
    const tab: ProfileTab = tabs.find(({ key }) => key === asked)?.key ?? 'profile';
    const { data: profile, isLoading, isError, error, refetch, isFetching } = useMyProfile();
    // "Sign in as" (SEC-11c): an admin signed in as this user sees My Profile read-only (the server refuses the writes).
    const impersonating = Boolean(useAuth().user?.impersonator);

    const [toast, setToast] = useState<{ open: boolean; message: string; severity: ToastSeverity }>({ open: false, message: '', severity: 'success' });
    const notify = useCallback<Notify>((message, severity = 'success') => setToast({ open: true, message, severity }), []);

    const changeTab = (next: ProfileTab) => {
        const params = new URLSearchParams(searchParams.toString());
        if (next === 'profile') params.delete('tab');
        else params.set('tab', next);
        const query = params.toString();
        router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    };

    const renderPanel = (current: ProfileTab, data: ProfileDto) => {
        switch (current) {
            case 'notifications':
                return <NotificationsPanel notify={notify} />;
            case 'connected-accounts':
                return (
                    <Box role="tabpanel" aria-label="Connected accounts" sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <GmailSendingCard notify={notify} readOnly={impersonating} />
                        <CalendarConnectionsCard />
                        <EmailLoggingStatusCard />
                    </Box>
                );
            case 'security':
                return (
                    <Box role="tabpanel" aria-label="Security" sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        {!impersonating && <ChangePasswordCard profile={data} notify={notify} />}
                        <SessionsCard notify={notify} readOnly={impersonating} />
                    </Box>
                );
            case 'my-day':
                return <MyDayPanel username={data.username} readOnly={impersonating} />;
            default:
                return (
                    <Box role="tabpanel" aria-label="Profile" sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                        <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'minmax(0, 3fr) minmax(0, 2fr)' }, gap: 2, alignItems: 'start' }}>
                            <PersonalDetailsCard profile={data} notify={notify} />
                            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                                <WorkDetailsCard profile={data} />
                                <AccessDetailsCard profile={data} />
                            </Box>
                        </Box>
                        <EmailSignatureCard notify={notify} />
                        <PdfSignatureCard profile={data} notify={notify} readOnly={impersonating} />
                    </Box>
                );
        }
    };

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            {isLoading ? (
                <ProfileSkeleton />
            ) : isError || !profile ? (
                <Alert
                    severity="error"
                    sx={{ borderRadius: '10px', alignItems: 'center' }}
                    action={
                        <Button variant="outlined" size="small" onClick={() => refetch()} disabled={isFetching} sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                            Try again
                        </Button>
                    }
                >
                    {errorMessage(error, 'Could not load your profile.')}
                </Alert>
            ) : (
                <>
                    {impersonating && (
                        <Alert severity="info" sx={{ borderRadius: '10px', fontSize: '0.82rem', overflowWrap: 'anywhere' }}>
                            You&apos;re signed in as this user, so their profile, photo, preferences, password and sessions are read-only here.
                        </Alert>
                    )}
                    {/* "Sign in as" (SEC-11c): the server refuses these writes, so the controls can't be used either. */}
                    <Box inert={impersonating} sx={{ minWidth: 0 }}>
                        <ProfileHeaderCard profile={profile} notify={notify} />
                    </Box>

                    <PillTabs<ProfileTab> items={tabs} value={tab} onChange={changeTab} sx={{ '& [role="tab"]': { minHeight: 40 } }} />

                    {/* My day only shows; its day can be picked. */}
                    <Box inert={impersonating && tab !== 'my-day'} sx={{ minWidth: 0 }}>
                        {renderPanel(tab, profile)}
                    </Box>
                </>
            )}

            <AppToast
                open={toast.open}
                message={toast.message}
                severity={toast.severity}
                onClose={() => setToast((t) => ({ ...t, open: false }))}
                autoHideDuration={toast.severity === 'error' ? 6000 : 4000}
            />
        </Box>
    );
}
