'use client';

import { Fragment, useState } from 'react';
import { Box, Switch, Typography } from '@mui/material';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import { errorMessage } from '@/components/settings/form-customization/builderUi';
import { useUpdatePreferences } from '@/hooks/queries/useProfile';
import type { NotificationKind } from '@/types/notification.types';
import type { NotificationChoice, PreferencesDto, PreferencesPatch } from '@/types/preferences.types';
import { NOTIFICATION_CHANNELS, type NotificationChannel } from '@/utils/notificationPreferences';
import type { Notify } from './ProfileView';
import { CardSaveFooter, ProfileCard } from './profileUi';

const CHANNEL_LABELS: Record<NotificationChannel, string> = { bell: 'Bell', email: 'Email', push: 'Browser' };

/** Width of a channel column: the switch plus room for its caption. */
const CHANNEL_COLUMN = 72;

type Values = Record<NotificationChannel, boolean>;
type Draft = Partial<Record<NotificationKind, Values>>;

/** Whether the company sends this type on the channel (the bell always). */
const offered = (row: NotificationChoice, channel: NotificationChannel) => channel === 'bell' || row.channels[channel];

/** The switches that differ from the saved ones, as the PATCH body. */
function changesOf(rows: readonly NotificationChoice[], draft: Draft): PreferencesPatch['notifications'] {
    const out: NonNullable<PreferencesPatch['notifications']> = {};
    for (const row of rows) {
        const next = draft[row.kind];
        if (!next) continue;
        const changed = NOTIFICATION_CHANNELS.filter((channel) => next[channel] !== row.values[channel]);
        if (changed.length) out[row.kind] = Object.fromEntries(changed.map((channel) => [channel, next[channel]]));
    }
    return out;
}

/**
 * My Profile › Notifications › Notifications (COM-02): per type the admin lets users change, which channels the user
 * gets it on: the bell, email and browser push (only the channels the company sends it on; Admin › Notifications).
 * The bell off turns the whole type off. Explicit save; turning something off stops new ones only.
 */
export function NotificationTypesCard({ preferences, notify }: { preferences: PreferencesDto; notify: Notify }) {
    const update = useUpdatePreferences();
    const rows = preferences.notifications;
    // Unsaved changes only; a type without a draft follows the server.
    const [draft, setDraft] = useState<Draft>({});
    const changes = changesOf(rows, draft) ?? {};
    const dirty = Object.keys(changes).length > 0;
    const saving = update.isPending;
    const channels = NOTIFICATION_CHANNELS.filter((channel) => rows.some((row) => offered(row, channel)));
    const columns = `minmax(0, 1fr) repeat(${channels.length}, ${CHANNEL_COLUMN}px)`;

    const valuesOf = (row: NotificationChoice): Values => draft[row.kind] ?? row.values;
    const toggle = (row: NotificationChoice, channel: NotificationChannel, on: boolean) => setDraft((d) => ({ ...d, [row.kind]: { ...valuesOf(row), [channel]: on } }));

    const onSubmit = async (event: React.FormEvent) => {
        event.preventDefault();
        if (!dirty) return;
        try {
            await update.mutateAsync({ notifications: changes });
            setDraft({});
            notify('Notification settings saved.');
        } catch (err) {
            notify(errorMessage(err, 'Could not save your notification settings.'), 'error');
        }
    };

    if (rows.length === 0) {
        return (
            <ProfileCard id="notification-types" icon={<NotificationsActiveOutlinedIcon fontSize="small" />} title="Notifications" description="Which notifications you get.">
                <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.55 }}>
                    Your admin decides which notifications everyone gets, so there is nothing to change here.
                </Typography>
            </ProfileCard>
        );
    }

    return (
        <ProfileCard
            id="notification-types"
            icon={<NotificationsActiveOutlinedIcon fontSize="small" />}
            title="Notifications"
            description="Choose which notifications you get, and where: under the bell, by email, or as a browser notification."
        >
            <Box component="form" noValidate onSubmit={onSubmit}>
                {/* Column headers (tablet and up); on phones each switch carries its own caption. */}
                <Box aria-hidden sx={{ display: { xs: 'none', sm: 'grid' }, gridTemplateColumns: columns, gap: 1.5, px: 1.5, pb: 0.75 }}>
                    <Typography sx={headerSx}>Type</Typography>
                    {channels.map((channel) => (
                        <Typography key={channel} sx={{ ...headerSx, textAlign: 'center' }}>
                            {CHANNEL_LABELS[channel]}
                        </Typography>
                    ))}
                </Box>
                <Box
                    component="ul"
                    aria-label="Notification types"
                    sx={{ listStyle: 'none', m: 0, p: 0, border: '1px solid var(--mui-palette-border-main)', borderRadius: '10px', overflow: 'hidden' }}
                >
                    {rows.map((row, index) => {
                        const values = valuesOf(row);
                        const newGroup = index === 0 || rows[index - 1].group !== row.group;
                        return (
                            <Fragment key={row.kind}>
                                {newGroup && (
                                    <Box
                                        component="li"
                                        aria-hidden
                                        sx={{
                                            px: 1.5,
                                            py: 0.6,
                                            fontSize: '0.7rem',
                                            fontWeight: 700,
                                            letterSpacing: '0.04em',
                                            textTransform: 'uppercase',
                                            color: 'var(--mui-palette-text-secondary)',
                                            backgroundColor: 'var(--mui-palette-background-subtle)',
                                            borderBottom: '1px solid var(--mui-palette-border-light)',
                                        }}
                                    >
                                        {row.group}
                                    </Box>
                                )}
                                <Box
                                    component="li"
                                    sx={{
                                        display: 'grid',
                                        gridTemplateColumns: columns,
                                        alignItems: 'center',
                                        gap: 1.5,
                                        px: 1.5,
                                        py: 1,
                                        minHeight: 56,
                                        backgroundColor: 'var(--mui-palette-background-paper)',
                                        borderBottom: '1px solid var(--mui-palette-border-light)',
                                        '&:last-of-type': { borderBottom: 'none' },
                                    }}
                                >
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)', overflowWrap: 'anywhere' }}>{row.label}</Typography>
                                        <Typography sx={{ fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.45, overflowWrap: 'anywhere' }}>
                                            {row.description}
                                        </Typography>
                                    </Box>
                                    {channels.map((channel) =>
                                        offered(row, channel) ? (
                                            <Box
                                                key={channel}
                                                component="label"
                                                sx={{
                                                    display: 'flex',
                                                    flexDirection: 'column',
                                                    alignItems: 'center',
                                                    justifyContent: 'center',
                                                    minHeight: 44,
                                                    minWidth: 44,
                                                    cursor: saving ? 'default' : 'pointer',
                                                }}
                                            >
                                                <Switch
                                                    checked={channel === 'bell' ? values.bell : values.bell && values[channel]}
                                                    onChange={(e) => toggle(row, channel, e.target.checked)}
                                                    // The bell off turns the type off: its email / browser switches wait for it.
                                                    disabled={saving || (channel !== 'bell' && !values.bell)}
                                                    slotProps={{ input: { 'aria-label': `${CHANNEL_LABELS[channel]}: ${row.label}` } }}
                                                />
                                                <Typography
                                                    aria-hidden
                                                    component="span"
                                                    sx={{ display: { xs: 'block', sm: 'none' }, fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)', lineHeight: 1 }}
                                                >
                                                    {CHANNEL_LABELS[channel]}
                                                </Typography>
                                            </Box>
                                        ) : (
                                            <Typography
                                                key={channel}
                                                aria-label={`${CHANNEL_LABELS[channel]}: not sent for this type`}
                                                sx={{ textAlign: 'center', color: 'var(--mui-palette-text-muted)', fontSize: '0.8rem' }}
                                            >
                                                –
                                            </Typography>
                                        ),
                                    )}
                                </Box>
                            </Fragment>
                        );
                    })}
                </Box>
                <Typography sx={{ mt: 1.25, fontSize: '0.75rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 }}>
                    The bell off turns the whole type off. Browser notifications reach the devices you turn them on for below. Turning something off stops new
                    ones; ones already in the bell stay.
                </Typography>
                <CardSaveFooter dirty={dirty} saving={saving} onCancel={() => setDraft({})} />
            </Box>
        </ProfileCard>
    );
}

const headerSx = {
    fontSize: '0.7rem',
    fontWeight: 700,
    color: 'var(--mui-palette-text-muted)',
    textTransform: 'uppercase',
    letterSpacing: '0.04em',
} as const;
