'use client';

import { useEffect, useState } from 'react';
import { Alert, Box, Button, IconButton, Skeleton, Tooltip, Typography } from '@mui/material';
import NotificationsActiveRoundedIcon from '@mui/icons-material/NotificationsActiveRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import { errorMessage, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useDeletePushSubscription, usePushStatus, useRemovePushDevice, useSavePushSubscription, useTestPush } from '@/hooks/queries/usePush';
import { browserPushSupport, currentSubscription, notificationPermission, subscribeThisBrowser, unsubscribeThisBrowser, type BrowserPushSupport } from '@/utils/browserPush';
import { formatDateTime } from '@/utils/date';
import type { Notify } from './ProfileView';
import { ProfileCard, solidButtonSx } from './profileUi';

const SUPPORT_MESSAGES: Record<Exclude<BrowserPushSupport, 'supported'>, string> = {
    unsupported: 'This browser can’t show notifications from the CRM. Use a recent Chrome, Edge, Firefox or Safari.',
    'ios-home-screen': 'On an iPhone or iPad, add the CRM to your home screen first (Share › Add to Home Screen), open it from there and come back here.',
    insecure: 'Browser notifications need the CRM to be opened over https.',
};

const removeButtonSx = {
    width: 36,
    height: 36,
    color: 'var(--mui-palette-text-secondary)',
    '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
} as const;

/**
 * My Profile › Notifications › Browser notifications (COM-02): turns push on or off for this browser, sends a test, and
 * lists the other devices it is on for (each removable). What arrives as a push is set per type in the card above.
 */
export function BrowserPushCard({ notify }: { notify: Notify }) {
    const { data: status, isPending, isError, error } = usePushStatus();
    const save = useSavePushSubscription();
    const remove = useDeletePushSubscription();
    const removeDevice = useRemovePushDevice();
    const test = useTestPush();
    const [support] = useState<BrowserPushSupport>(() => browserPushSupport());
    // This browser's endpoint while subscribed (read once on open).
    const [endpoint, setEndpoint] = useState<string | null | undefined>(undefined);
    const [working, setWorking] = useState(false);

    useEffect(() => {
        let cancelled = false;
        void currentSubscription()
            .then((sub) => !cancelled && setEndpoint(sub?.endpoint ?? null))
            .catch(() => !cancelled && setEndpoint(null));
        return () => {
            cancelled = true;
        };
    }, []);

    const thisDeviceOn = Boolean(endpoint) && notificationPermission() === 'granted';
    const busy = working || save.isPending || remove.isPending || test.isPending || removeDevice.isPending;

    const turnOn = async () => {
        if (!status?.publicKey) return;
        setWorking(true);
        try {
            const subscription = await subscribeThisBrowser(status.publicKey);
            await save.mutateAsync(subscription);
            setEndpoint(subscription.endpoint);
            notify('Browser notifications are on for this device.');
        } catch (err) {
            notify(errorMessage(err, 'Could not turn browser notifications on.'), 'error');
        } finally {
            setWorking(false);
        }
    };

    const turnOff = async () => {
        setWorking(true);
        try {
            const old = await unsubscribeThisBrowser();
            if (old) await remove.mutateAsync(old);
            setEndpoint(null);
            notify('Browser notifications are off for this device.');
        } catch (err) {
            notify(errorMessage(err, 'Could not turn browser notifications off.'), 'error');
        } finally {
            setWorking(false);
        }
    };

    const sendTest = async () => {
        try {
            const result = await test.mutateAsync();
            notify(result.failed > 0 ? `Sent to ${result.sent} device(s); ${result.failed} could not be reached.` : 'Test notification sent.', result.failed > 0 ? 'error' : 'success');
        } catch (err) {
            notify(errorMessage(err, 'Could not send a test notification.'), 'error');
        }
    };

    const devices = status?.devices ?? [];

    return (
        <ProfileCard
            id="browser-notifications"
            icon={<NotificationsActiveRoundedIcon fontSize="small" />}
            title="Browser notifications"
            description="Get notifications on this computer or phone even when the CRM isn’t open in front of you."
        >
            {isPending ? (
                <Skeleton variant="rounded" height={72} sx={{ borderRadius: '10px' }} />
            ) : isError || !status ? (
                <Alert severity="error" sx={{ borderRadius: '10px' }}>
                    {errorMessage(error, 'Could not load your browser notification settings.')}
                </Alert>
            ) : !status.available ? (
                <Alert severity="info" sx={{ borderRadius: '10px' }}>
                    Browser notifications are not set up on the server yet. Ask your admin (Admin › Notifications).
                </Alert>
            ) : support !== 'supported' ? (
                <Alert severity="info" sx={{ borderRadius: '10px' }}>
                    {SUPPORT_MESSAGES[support]}
                </Alert>
            ) : (
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
                        <Typography sx={{ flex: '1 1 240px', minWidth: 0, fontSize: '0.84rem', color: 'var(--crm-slate-900)', fontWeight: 600 }}>
                            {endpoint === undefined ? 'Checking this device…' : thisDeviceOn ? 'On for this device' : 'Off for this device'}
                        </Typography>
                        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', width: { xs: '100%', sm: 'auto' } }}>
                            {thisDeviceOn ? (
                                <>
                                    <Button variant="outlined" onClick={() => void sendTest()} disabled={busy} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                                        Send a test
                                    </Button>
                                    <Button variant="outlined" onClick={() => void turnOff()} disabled={busy} sx={{ ...secondaryButtonSx, minHeight: 40, flex: { xs: 1, sm: 'none' } }}>
                                        Turn off
                                    </Button>
                                </>
                            ) : (
                                <Button variant="contained" onClick={() => void turnOn()} disabled={busy || endpoint === undefined} sx={solidButtonSx}>
                                    {working ? 'Turning on…' : 'Turn on for this device'}
                                </Button>
                            )}
                        </Box>
                    </Box>
                    {notificationPermission() === 'denied' && (
                        <Alert severity="warning" sx={{ borderRadius: '10px' }}>
                            Notifications are blocked for this site in this browser. Allow them in the browser’s site settings, then turn them on here.
                        </Alert>
                    )}
                </Box>
            )}

            {status?.available && devices.length > 0 && (
                <Box sx={{ mt: 2 }}>
                    <Typography sx={{ fontSize: '0.72rem', fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.04em', color: 'var(--mui-palette-text-muted)', mb: 0.75 }}>
                        Devices with browser notifications on
                    </Typography>
                    <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflow: 'hidden' }}>
                        {devices.map((device) => (
                            <Box
                                component="li"
                                key={device.id}
                                sx={{
                                    display: 'flex',
                                    alignItems: 'center',
                                    gap: 1,
                                    px: 1.5,
                                    py: 1,
                                    backgroundColor: 'var(--mui-palette-background-paper)',
                                    '& + &': { borderTop: '1px solid var(--mui-palette-border-light)' },
                                }}
                            >
                                <Box sx={{ flex: 1, minWidth: 0 }}>
                                    <Typography sx={{ fontSize: '0.82rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{device.label}</Typography>
                                    <Typography sx={{ fontSize: '0.74rem', color: 'var(--mui-palette-text-secondary)' }}>
                                        Turned on {formatDateTime(device.createdAt)}
                                        {device.lastSentAt ? ` · last notification ${formatDateTime(device.lastSentAt)}` : ''}
                                    </Typography>
                                </Box>
                                <Tooltip title="Remove this device">
                                    <span>
                                        <IconButton
                                            aria-label={`Remove ${device.label}`}
                                            onClick={() =>
                                                removeDevice.mutate(device.id, {
                                                    onSuccess: () => notify('Device removed.'),
                                                    onError: (err) => notify(errorMessage(err, 'Could not remove the device.'), 'error'),
                                                })
                                            }
                                            disabled={busy}
                                            sx={removeButtonSx}
                                        >
                                            <CloseRoundedIcon fontSize="small" />
                                        </IconButton>
                                    </span>
                                </Tooltip>
                            </Box>
                        ))}
                    </Box>
                </Box>
            )}
        </ProfileCard>
    );
}
