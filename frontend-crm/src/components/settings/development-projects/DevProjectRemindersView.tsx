'use client';

import { useState } from 'react';
import { Alert, Box, Skeleton, Typography } from '@mui/material';
import { errorMessage, LabeledSwitch, panelHeaderSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { findCrmUser } from '@/services/masterData.store';
import { fmtInstant } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

/** The company setting this page edits (backend development-projects/devProject.reminders.setting.ts). */
const SETTING_KEY = 'developmentProjects.reminders';

interface DevProjectReminders {
    testing: boolean;
    overdue: boolean;
}

const REMINDERS: { key: keyof DevProjectReminders; title: string; text: string }[] = [
    {
        key: 'testing',
        title: 'Version waiting for its test',
        text: 'Tells the project creator once when a version sent by the developer has waited 2 working days without a test result.',
    },
    {
        key: 'overdue',
        title: 'Project past its Expected Close Date',
        text: 'Reminds the creator and the developer every working day while a project is past its Expected Close Date. Deployed, closed, cancelled and on hold projects are left out.',
    },
];

/**
 * Admin › Development Projects (Jira CRM-310, owner's answer Q15): switches for the two reminders of development
 * projects. Each reminder rings the bell and sends an email; a switch saves at once. Working days follow Admin › Business
 * Hours.
 */
export function DevProjectRemindersView() {
    useMasterData();
    const { query, save } = useAdminSetting<DevProjectReminders>(SETTING_KEY);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
    const setting = query.data;

    const onToggle = async (key: keyof DevProjectReminders, on: boolean) => {
        if (!setting) return;
        setBanner(null);
        try {
            await save.mutateAsync({ ...setting.value, [key]: on });
            const title = REMINDERS.find((r) => r.key === key)?.title ?? 'Reminder';
            setBanner({ severity: 'success', text: `${title} reminder ${on ? 'switched on' : 'switched off'}.` });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    if (query.isError) return <Alert severity="error">{errorMessage(query.error, "Couldn't load the development project settings.")}</Alert>;

    const changedBy = setting?.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography sx={{ fontSize: { xs: '1.1rem', md: '1.25rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>Development Projects</Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 760 }}>
                    Reminders of Tally customization projects. Each one rings the bell and sends an email. Working days follow Admin › Business Hours.
                </Typography>
            </Box>

            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            <Box sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
                <Box sx={panelHeaderSx}>
                    <Typography sx={{ ...sectionTitleCaseSx, fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>Reminders</Typography>
                </Box>
                {REMINDERS.map((reminder, i) => (
                    <Box
                        key={reminder.key}
                        sx={{
                            display: 'flex',
                            alignItems: 'flex-start',
                            gap: 2,
                            px: { xs: 1.5, sm: 2 },
                            py: 1.5,
                            borderTop: i === 0 ? 'none' : '1px solid var(--mui-palette-border-light)',
                        }}
                    >
                        <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography sx={{ fontSize: '0.88rem', fontWeight: 700, color: 'var(--crm-slate-900)' }}>{reminder.title}</Typography>
                            <Typography sx={{ mt: 0.25, fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{reminder.text}</Typography>
                        </Box>
                        <Box sx={{ flexShrink: 0, pt: 0.25 }}>
                            {setting ? (
                                <LabeledSwitch
                                    label={reminder.title}
                                    checked={setting.value[reminder.key]}
                                    disabled={save.isPending}
                                    onChange={(on) => void onToggle(reminder.key, on)}
                                />
                            ) : (
                                <Skeleton variant="rounded" width={34} height={20} />
                            )}
                        </Box>
                    </Box>
                ))}
            </Box>

            {changedBy && setting?.updatedAt && (
                <Typography sx={{ fontSize: '0.76rem', color: 'var(--mui-palette-text-muted)' }}>
                    Last changed by {changedBy} on {fmtInstant(setting.updatedAt)}.
                </Typography>
            )}
        </Box>
    );
}
