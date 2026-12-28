'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, Box, Button, Skeleton, Typography } from '@mui/material';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import { useQueryClient } from '@tanstack/react-query';
import { SaveActions } from '@/components/common/SaveActions';
import { minutesText } from '@/components/dashboards/kit/numbers';
import { TimePicker } from '@/components/forms/TimePicker';
import { errorMessage, LabeledSwitch, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { useAuth } from '@/context/AuthContext';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { pulseKeys } from '@/hooks/queries/usePulse';
import { findCrmUser } from '@/services/masterData.store';
import {
    ATTENTION_IDLE_CHOICES,
    ATTENTION_LATE_CHOICES,
    ATTENTION_ON_TIME_CHOICES,
    DETAIL_DAYS_CHOICES,
    IDLE_AFTER_CHOICES,
    LEVEL_HIGH_CHOICES,
    LEVEL_MEDIUM_CHOICES,
    LOCATION_DAYS_CHOICES,
    LOCATION_EVERY_CHOICES,
    PULSE_SETTING_KEY,
    type PulseSettings,
} from '@/types/pulse.types';
import { hasAdminArea } from '@/utils/adminRoles';
import { fmtInstant } from '@/utils/formats';
import { NoHttpsNote } from '../location/NoHttpsNote';
import { PulseFrame } from '../PulseFrame';
import { pulseHref, type PulseTab } from '../tabs';
import { ChoiceField, FIELD_WIDTH, SettingCard, SettingRow } from './SettingRows';

const NOT_SIGNED_IN_DEFAULT = '11:00';
const minutes = (n: number) => `${n} minutes`;
const activeText = (n: number) => `${minutesText(n)} a day`;
const everyText = (n: number) => (n === 1 ? 'Every minute' : n === 60 ? 'Every hour' : `Every ${n} minutes`);

/**
 * Pulse › Settings (CRM-687): whether activity is recorded, what counts as needing attention, what is recorded
 * and how long it is kept. Saves the `monitoring.pulse` setting as a whole.
 */
export function PulseSettingsTab({ tabs }: { tabs: readonly PulseTab[] }) {
    useMasterData();
    const { user } = useAuth();
    const queryClient = useQueryClient();
    const { query, save, reset } = useAdminSetting<PulseSettings>(PULSE_SETTING_KEY);
    const setting = query.data;
    const [draft, setDraft] = useState<PulseSettings | null>(null);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

    // The loaded value becomes the draft (again after a save, a reset or a reload): state adjusted while rendering.
    const [loaded, setLoaded] = useState<typeof setting>(undefined);
    if (setting && setting !== loaded) {
        setLoaded(setting);
        setDraft(structuredClone(setting.value));
    }

    if (query.isError || !setting || !draft) {
        return (
            <PulseFrame tabs={tabs} open="settings">
                {query.isError ? <Alert severity="error">{errorMessage(query.error, 'Couldn’t load the Pulse settings.')}</Alert> : <Skeleton variant="rounded" height={560} />}
            </PulseFrame>
        );
    }

    const busy = save.isPending || reset.isPending;
    const unsaved = JSON.stringify(setting.value) !== JSON.stringify(draft);
    const set = <K extends 'record' | 'attention' | 'levels' | 'summary' | 'access' | 'keep' | 'location'>(key: K, patch: Partial<PulseSettings[K]>) =>
        setDraft((now) => (now ? { ...now, [key]: { ...now[key], ...patch } } : now));

    const run = async (change: () => Promise<unknown>, done: string) => {
        setBanner(null);
        try {
            await change();
            // Whether this browser records, and who may open Pulse, can be another now.
            await queryClient.invalidateQueries({ queryKey: pulseKeys.all });
            setBanner({ severity: 'success', text: done });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };
    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const { attention, levels, record, access, summary, keep, location } = draft;

    return (
        <PulseFrame
            tabs={tabs}
            open="settings"
            actions={
                <SaveActions
                    reset={{ onClick: () => void run(() => reset.mutateAsync(), 'Pulse is back to its built-in settings, and off.'), disabled: setting.isDefault || busy }}
                    onCancel={() => setDraft(structuredClone(setting.value))}
                    cancelDisabled={!unsaved || busy}
                    onSave={() => void run(() => save.mutateAsync(draft), 'Pulse settings saved.')}
                    saving={save.isPending}
                    saveDisabled={!unsaved || busy}
                />
            }
        >
            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))' }, alignItems: 'start', gap: { xs: '12px', md: '14px' } }}>
                <Box sx={columnSx}>
                    <SettingCard title="Recording">
                        <SettingRow label="Record activity" hint={draft.enabled ? 'On: everyone’s activity is recorded' : 'Off: nothing is recorded or shown'}>
                            <LabeledSwitch label="Record activity" checked={draft.enabled} disabled={busy} onChange={(enabled) => setDraft({ ...draft, enabled })} />
                        </SettingRow>
                    </SettingCard>
                    <SettingCard title="Needs attention">
                        <SettingRow label="Not signed in by" hint="Skips leave, holidays and visits">
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                <Box sx={{ width: FIELD_WIDTH }}>
                                    <TimePicker
                                        value={attention.notSignedInBy ?? NOT_SIGNED_IN_DEFAULT}
                                        valueFormat="24h"
                                        now={null}
                                        ariaLabel="Not signed in by"
                                        disabled={attention.notSignedInBy === null}
                                        onChange={(time) => set('attention', { notSignedInBy: time || NOT_SIGNED_IN_DEFAULT })}
                                    />
                                </Box>
                                <LabeledSwitch
                                    label="Not signed in by"
                                    checked={attention.notSignedInBy !== null}
                                    onChange={(on) => set('attention', { notSignedInBy: on ? (setting.value.attention.notSignedInBy ?? NOT_SIGNED_IN_DEFAULT) : null })}
                                />
                            </Box>
                        </SettingRow>
                        <SettingRow label="Idle for" hint="Skips calls, meetings and visits">
                            <ChoiceField label="Idle for" value={attention.idleMinutes} choices={ATTENTION_IDLE_CHOICES} text={minutes} offLabel="Off" onChange={(idleMinutes) => set('attention', { idleMinutes })} />
                        </SettingRow>
                        <SettingRow label="Late work" hint="Follow-ups, tasks and tickets past their date">
                            <ChoiceField label="Late work" value={attention.lateItems} choices={ATTENTION_LATE_CHOICES} text={(n) => `${n} or more`} offLabel="Off" onChange={(lateItems) => set('attention', { lateItems })} />
                        </SettingRow>
                        <SettingRow label="On time below" hint="On 2 of the last 3 working days">
                            <ChoiceField label="On time below" value={attention.onTimeBelow} choices={ATTENTION_ON_TIME_CHOICES} text={(n) => `${n}%`} offLabel="Off" onChange={(onTimeBelow) => set('attention', { onTimeBelow })} />
                        </SettingRow>
                    </SettingCard>
                    <SettingCard title="Usage levels">
                        <SettingRow label="High use from" hint="Active in the CRM on an average working day">
                            <ChoiceField label="High use from" value={levels.highMinutes} choices={LEVEL_HIGH_CHOICES} text={activeText} onChange={(highMinutes) => set('levels', { highMinutes })} />
                        </SettingRow>
                        <SettingRow label="Medium use from" hint="Less than this is low. Not opening the CRM at all is inactive.">
                            <ChoiceField label="Medium use from" value={levels.mediumMinutes} choices={LEVEL_MEDIUM_CHOICES} text={activeText} onChange={(mediumMinutes) => set('levels', { mediumMinutes })} />
                        </SettingRow>
                    </SettingCard>
                    <SettingCard title="What Pulse records">
                        <SettingRow label="Pages and records opened" hint="Which one, and for how long">
                            <LabeledSwitch label="Pages and records opened" checked={record.pages} onChange={(pages) => set('record', { pages })} />
                        </SettingRow>
                        <SettingRow label="Active and idle time" hint="Idle without a click, typing or scrolling for">
                            <ChoiceField label="Idle after" value={record.idleAfterMinutes} choices={IDLE_AFTER_CHOICES} text={minutes} onChange={(idleAfterMinutes) => set('record', { idleAfterMinutes })} />
                        </SettingRow>
                        <SettingRow label="Calls, meetings and visits" hint="From Activities">
                            <LabeledSwitch label="Calls, meetings and visits" checked={record.meetings} onChange={(meetings) => set('record', { meetings })} />
                        </SettingRow>
                        <SettingRow label="Exports, PDFs and prints" hint="Always, at any hour. The audit log keeps them." />
                        <SettingRow label="Business hours only" hint="The company’s hours in Admin › Business Hours">
                            <LabeledSwitch label="Business hours only" checked={record.businessHoursOnly} onChange={(businessHoursOnly) => set('record', { businessHoursOnly })} />
                        </SettingRow>
                        <Box sx={neverSx}>
                            <ShieldOutlinedIcon aria-hidden sx={{ fontSize: 18, color: 'var(--mui-palette-text-secondary)' }} />
                            <span>Never recorded: screenshots, what people type, anything outside the CRM.</span>
                        </Box>
                    </SettingCard>
                </Box>
                <Box sx={columnSx}>
                    <SettingCard title="Who can see Pulse">
                        <SettingRow label="The activity of others" hint="Set for each role, with the rights to export and to see locations">
                            {hasAdminArea(user, 'users') && (
                                <Button component={Link} href={ROUTES.ADMIN_ROLES} variant="outlined" size="small" sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                                    Open Roles
                                </Button>
                            )}
                        </SettingRow>
                        <SettingRow label="Their own day" hint="Everyone, in My Profile">
                            <LabeledSwitch label="Their own day" checked={access.ownDay} onChange={(ownDay) => set('access', { ownDay })} />
                        </SettingRow>
                        <SettingRow label="Who looked" hint="Every view and export is kept in the audit log">
                            <Button component={Link} href={pulseHref('views')} variant="outlined" size="small" sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                                Open view log
                            </Button>
                        </SettingRow>
                    </SettingCard>
                    <SettingCard title="Location">
                        <SettingRow label="Record where people are" hint="While the CRM is open, in business hours. The CRM tells each person, then their browser asks them.">
                            <LabeledSwitch label="Record where people are" checked={location.enabled} onChange={(enabled) => set('location', { enabled })} />
                        </SettingRow>
                        <SettingRow label="Updates by itself" hint="Between pings, while the CRM is in front">
                            <ChoiceField label="Location updates" value={location.everyMinutes} choices={LOCATION_EVERY_CHOICES} text={everyText} onChange={(everyMinutes) => set('location', { everyMinutes })} />
                        </SettingRow>
                        <SettingRow label="Delete locations after">
                            <ChoiceField label="Delete locations after" value={location.keepDays} choices={LOCATION_DAYS_CHOICES} text={(n) => `${n} days`} onChange={(keepDays) => set('location', { keepDays })} />
                        </SettingRow>
                        {!window.isSecureContext && (
                            <Box sx={{ px: 2, pb: 1.75 }}>
                                <NoHttpsNote />
                            </Box>
                        )}
                    </SettingCard>
                    <SettingCard title="Daily summary">
                        <SettingRow label="Email to each manager" hint="Their people’s day: late work, who needs attention, what got done">
                            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
                                <Box sx={{ width: FIELD_WIDTH }}>
                                    <TimePicker value={summary.time} valueFormat="24h" now={null} ariaLabel="Daily summary at" disabled={!summary.enabled} onChange={(time) => time && set('summary', { time })} />
                                </Box>
                                <LabeledSwitch label="Email to each manager" checked={summary.enabled} onChange={(enabled) => set('summary', { enabled })} />
                            </Box>
                        </SettingRow>
                    </SettingCard>
                    <SettingCard title="Keep history">
                        <SettingRow label="Delete details after" hint="Daily totals stay for a year">
                            <ChoiceField label="Delete details after" value={keep.detailDays} choices={DETAIL_DAYS_CHOICES} text={(n) => (n === 365 ? 'A year' : `${n} days`)} onChange={(detailDays) => set('keep', { detailDays })} />
                        </SettingRow>
                    </SettingCard>
                </Box>
            </Box>
            {changedBy && setting.updatedAt && (
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)' }}>
                    Last changed by {changedBy} on {fmtInstant(setting.updatedAt)}.
                </Typography>
            )}
        </PulseFrame>
    );
}

const columnSx = { display: 'flex', flexDirection: 'column', gap: { xs: '12px', md: '14px' }, minWidth: 0 } as const;
const neverSx = {
    display: 'flex',
    alignItems: 'center',
    gap: 1.25,
    mx: 2,
    mt: 0.5,
    mb: 1.75,
    px: 1.5,
    py: 1.25,
    borderRadius: '8px',
    border: '1px solid var(--mui-palette-border-main)',
    backgroundColor: 'var(--mui-palette-background-subtle)',
    color: 'var(--crm-slate-700)',
    fontSize: '0.79rem',
} as const;
