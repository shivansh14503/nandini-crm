'use client';

import { useMemo, useState } from 'react';
import NextLink from 'next/link';
import { Alert, Autocomplete, Box, Button, Chip, Link, Skeleton, TextField, Typography } from '@mui/material';
import { SectionCard } from '@/components/forms';
import { errorMessage, inputSx, LabeledSwitch, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { useNotificationCenterOverview } from '@/hooks/queries/useNotificationCenter';
import { findCrmUser } from '@/services/masterData.store';
import type { NotificationKind } from '@/types/notification.types';
import {
    ALSO_NOTIFY_ROLES_MAX,
    NOTIFICATION_CENTER_SETTING_KEY,
    type NotificationCenterOverview,
    type NotificationCenterSettings,
    type NotificationTypeDef,
    type NotificationTypeSetting,
} from '@/types/notificationCenter.types';
import { fmtInstant } from '@/utils/formats';

const smallText = { fontSize: '0.78rem', color: 'var(--mui-palette-text-secondary)', lineHeight: 1.5 } as const;

const linkSx = { color: 'var(--crm-text-blue-700)', fontWeight: 600, '&:hover': { color: 'var(--crm-text-blue-600)' } } as const;

/** One labelled switch in a type's control row (label beside the switch, wraps on phones). */
function Toggle({ label, hint, checked, onChange, disabled }: { label: string; hint?: string; checked: boolean; onChange: (on: boolean) => void; disabled?: boolean }) {
    return (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minHeight: 40 }}>
            <LabeledSwitch label={label} checked={checked} onChange={onChange} disabled={disabled} disabledReason={hint} />
            <Typography sx={{ fontSize: '0.8rem', color: disabled ? 'var(--mui-palette-text-muted)' : 'var(--crm-slate-700)' }}>{label}</Typography>
        </Box>
    );
}

function TypeRow({
    type,
    value,
    roles,
    pushAvailable,
    onChange,
    first,
}: {
    type: NotificationTypeDef;
    value: NotificationTypeSetting;
    roles: NotificationCenterOverview['roles'];
    pushAvailable: boolean;
    onChange: (patch: Partial<NotificationTypeSetting>) => void;
    first: boolean;
}) {
    const chosenRoles = roles.filter((role) => value.alsoRoleIds.includes(role.id));
    return (
        <Box sx={{ py: 1.75, borderTop: first ? 'none' : '1px solid var(--mui-palette-border-light)', minWidth: 0 }}>
            <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{type.label}</Typography>
            <Typography sx={smallText}>{type.description}</Typography>
            <Typography sx={{ ...smallText, mt: 0.25 }}>
                <Box component="span" sx={{ fontWeight: 600, color: 'var(--crm-slate-700)' }}>
                    Who gets it:
                </Box>{' '}
                {type.recipients}
            </Typography>

            <Box sx={{ mt: 1, display: 'flex', flexWrap: 'wrap', columnGap: 3, rowGap: 0.5, alignItems: 'center' }}>
                {type.email === 'switch' ? (
                    <Toggle label="Email" checked={value.email} onChange={(on) => onChange({ email: on })} />
                ) : (
                    <Typography sx={{ ...smallText, flexBasis: { xs: '100%', md: 'auto' } }}>
                        {type.emailNote}
                        {type.emailHref && (
                            <>
                                {' '}
                                <Link component={NextLink} href={type.emailHref} sx={linkSx}>
                                    Open
                                </Link>
                            </>
                        )}
                    </Typography>
                )}
                <Toggle
                    label="Browser notification"
                    checked={value.push}
                    onChange={(on) => onChange({ push: on })}
                    disabled={!pushAvailable && !value.push}
                    hint="Browser notifications are not set up on the server."
                />
                <Toggle label="People may turn it off" checked={value.userChoice} onChange={(on) => onChange({ userChoice: on })} />
                <Toggle label="Also notify their manager" checked={value.alsoManager} onChange={(on) => onChange({ alsoManager: on })} />
            </Box>

            <Autocomplete
                multiple
                size="small"
                options={roles}
                value={chosenRoles}
                getOptionLabel={(role) => role.name}
                isOptionEqualToValue={(a, b) => a.id === b.id}
                getOptionDisabled={() => value.alsoRoleIds.length >= ALSO_NOTIFY_ROLES_MAX}
                onChange={(_, picked) => onChange({ alsoRoleIds: picked.map((role) => role.id) })}
                renderValue={(picked, getItemProps) =>
                    picked.map((role, index) => {
                        const { key, ...itemProps } = getItemProps({ index });
                        return <Chip key={key} label={role.name} size="small" {...itemProps} />;
                    })
                }
                renderInput={(params) => <TextField {...params} label="Also notify these roles" placeholder={chosenRoles.length ? '' : 'No role'} sx={inputSx} />}
                sx={{ mt: 1, maxWidth: 560 }}
            />
        </Box>
    );
}

/**
 * Admin › Notifications (admin plan COM-02, Jira CRM-338): every notification type the CRM sends, grouped, with who
 * gets it and the company's choices per type: the email copy, the browser notification, whether people may turn it
 * off on My Profile, and who else to notify (the recipient's manager, chosen roles). Saves the `notifications.center`
 * setting; the bell itself is every type's record and always on.
 */
export function NotificationCenterView() {
    useMasterData();
    const overview = useNotificationCenterOverview();
    const { query, save, reset } = useAdminSetting<NotificationCenterSettings>(NOTIFICATION_CENTER_SETTING_KEY);
    const setting = query.data;
    const [draft, setDraft] = useState<NotificationCenterSettings | null>(null);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

    // The loaded value becomes the draft (again after a save, a reset or a reload): state adjusted while rendering.
    const [loaded, setLoaded] = useState<typeof setting>(undefined);
    if (setting && setting !== loaded) {
        setLoaded(setting);
        setDraft(structuredClone(setting.value));
    }

    const unsaved = useMemo(() => Boolean(setting && draft && JSON.stringify(setting.value) !== JSON.stringify(draft)), [setting, draft]);
    const busy = save.isPending || reset.isPending;

    const groups = useMemo(() => {
        const out: { group: string; types: NotificationTypeDef[] }[] = [];
        for (const type of overview.data?.types ?? []) {
            const last = out[out.length - 1];
            if (last && last.group === type.group) last.types.push(type);
            else out.push({ group: type.group, types: [type] });
        }
        return out;
    }, [overview.data]);

    if (query.isError || overview.isError) return <Alert severity="error">{errorMessage(query.error ?? overview.error, "Couldn't load the notification settings.")}</Alert>;
    if (!setting || !draft || !overview.data) return <Skeleton variant="rounded" height={520} />;

    const info = overview.data;
    const change = (kind: NotificationKind, patch: Partial<NotificationTypeSetting>) => setDraft((d) => (d ? { ...d, [kind]: { ...d[kind], ...patch } } : d));

    const onSave = async () => {
        setBanner(null);
        try {
            await save.mutateAsync(draft);
            setBanner({ severity: 'success', text: 'Notification settings saved. They apply to the next notifications.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };
    const onReset = async () => {
        setBanner(null);
        try {
            await reset.mutateAsync();
            setBanner({ severity: 'success', text: 'Notification settings are back to the built-in ones.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography component="h1" sx={{ fontSize: { xs: '1.1rem', md: '1.25rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                    Notifications
                </Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 820, lineHeight: 1.55 }}>
                    Every notification appears under the bell of the people it is for. Choose per type whether it is also emailed and shown as a browser notification,
                    whether people may turn it off on My Profile, and who else gets a copy. Email uses the{' '}
                    <Link component={NextLink} href={`${ROUTES.ADMIN_EMAIL}?tab=templates`} sx={linkSx}>
                        Notification email template
                    </Link>
                    .
                </Typography>
            </Box>

            {!info.mail.ready && (
                <Alert severity="info">
                    Outgoing email is not set up, so no notification email goes out yet.{' '}
                    <Link component={NextLink} href={`${ROUTES.ADMIN_EMAIL}?tab=outbound`} sx={linkSx}>
                        Set up outgoing email
                    </Link>
                </Alert>
            )}
            {!info.push.available && (
                <Alert severity="info">
                    {info.push.reason === 'keys_unreadable'
                        ? 'Browser notifications are off: the stored push keys cannot be opened (the encryption key changed). Set WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY on the server.'
                        : 'Browser notifications are off: set INTEGRATIONS_ENCRYPTION_KEY on the server (the CRM then makes its own push keys), or WEB_PUSH_PUBLIC_KEY and WEB_PUSH_PRIVATE_KEY.'}
                </Alert>
            )}
            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            {groups.map(({ group, types }) => (
                <SectionCard key={group} label={group} contentSx={{ py: 0 }}>
                    {types.map((type, index) => (
                        <TypeRow
                            key={type.kind}
                            type={type}
                            value={draft[type.kind]}
                            roles={info.roles}
                            pushAvailable={info.push.available}
                            onChange={(patch) => change(type.kind, patch)}
                            first={index === 0}
                        />
                    ))}
                </SectionCard>
            ))}

            <Typography sx={smallText}>
                People get browser notifications only on devices where they turned them on (My Profile › Notifications). A copy for a manager or a role says who it
                was for, and nobody gets the same notification twice.
            </Typography>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Button variant="contained" disabled={!unsaved || busy} onClick={() => void onSave()} sx={primaryButtonSx}>
                    {save.isPending ? 'Saving…' : 'Save notification settings'}
                </Button>
                <Button variant="outlined" disabled={!unsaved || busy} onClick={() => setDraft(structuredClone(setting.value))} sx={secondaryButtonSx}>
                    Discard changes
                </Button>
                <Button variant="outlined" disabled={setting.isDefault || busy} onClick={() => void onReset()} sx={secondaryButtonSx}>
                    Back to built-in settings
                </Button>
            </Box>
            {changedBy && setting.updatedAt && (
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)' }}>
                    Last changed by {changedBy} on {fmtInstant(setting.updatedAt)}.
                </Typography>
            )}
        </Box>
    );
}
