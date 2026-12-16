'use client';

import React, { useMemo, useState } from 'react';
import { Alert, Box, Button, Chip, MenuItem, Skeleton, TextField, Typography } from '@mui/material';
import { TimePicker } from '@/components/forms/TimePicker';
import { errorMessage, inputSx, LabeledSwitch, panelHeaderSx, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { useAdminSetting } from '@/hooks/queries/useAdminSetting';
import { useMasterData } from '@/hooks/queries/useMasterData';
import { findCrmUser } from '@/services/masterData.store';
import {
    clockMinutes,
    JOB_SCHEDULES_SETTING_KEY,
    minutesClock,
    NIGHTLY_JOBS,
    NIGHTLY_LATEST,
    POLL_MINUTE_STEPS,
    SCHEDULE_DAYS,
    SWEEP_MINUTE_STEPS,
    type JobSchedules,
} from '@/types/jobSchedules.types';
import { fmtInstant, fmtTime, getBusinessTimeZone } from '@/utils/formats';
import { sectionTitleCaseSx } from '@/components/forms/SectionCard';

const smallText = { fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' } as const;
const labelSx = { fontSize: '0.78rem', fontWeight: 700, color: 'var(--crm-slate-700)', mb: 0.5 } as const;
/** A time field wide enough for the clock icon and its 12-hour pill. */
const timeBoxSx = { width: { xs: '100%', sm: 176 }, minWidth: 0 } as const;

/** `09:00` in the company time format. */
const timeText = (time: string) => fmtTime(time);

/** What is wrong with the draft (same rules as the API), by section, or none. */
function problemsOf(d: JobSchedules): Partial<Record<keyof JobSchedules, string>> {
    const problems: Partial<Record<keyof JobSchedules, string>> = {};
    if (d.morningSummary.days.length === 0) problems.morningSummary = 'Pick at least one day.';
    if (clockMinutes(d.reminderSweep.end) <= clockMinutes(d.reminderSweep.start)) problems.reminderSweep = 'The end time must be after the start time.';
    if (clockMinutes(d.calendarSync.end) <= clockMinutes(d.calendarSync.start)) problems.calendarSync = 'The end time must be after the start time.';
    if (clockMinutes(d.nightly.time) > clockMinutes(NIGHTLY_LATEST)) problems.nightly = `Night jobs must start by ${timeText(NIGHTLY_LATEST)}.`;
    return problems;
}

function Section({ title, subtitle, action, children }: { title: string; subtitle: string; action?: React.ReactNode; children: React.ReactNode }) {
    return (
        <Box component="section" sx={{ ...surfaceSx, overflow: 'hidden', minWidth: 0 }}>
            <Box sx={{ ...panelHeaderSx, display: 'flex', alignItems: 'flex-start', gap: 1.5 }}>
                <Box sx={{ flex: 1, minWidth: 0 }}>
                    <Typography component="h2" sx={{ ...sectionTitleCaseSx, fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>
                        {title}
                    </Typography>
                    <Typography sx={{ ...smallText, mt: 0.25 }}>{subtitle}</Typography>
                </Box>
                {action && <Box sx={{ flexShrink: 0, pt: 0.25 }}>{action}</Box>}
            </Box>
            <Box sx={{ p: { xs: 1.5, sm: 2 }, display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>{children}</Box>
        </Box>
    );
}

function TimeField({ label, value, onChange, error, disabled }: { label: string; value: string; onChange: (v: string) => void; error?: boolean; disabled?: boolean }) {
    return (
        <Box sx={timeBoxSx}>
            <Typography sx={labelSx}>{label}</Typography>
            <TimePicker value={value} valueFormat="24h" now={null} onChange={onChange} ariaLabel={label} error={error} disabled={disabled} />
        </Box>
    );
}

function EveryField({ label, value, steps, onChange }: { label: string; value: number; steps: readonly number[]; onChange: (v: number) => void }) {
    return (
        <Box sx={{ width: { xs: '100%', sm: 200 }, minWidth: 0 }}>
            <Typography sx={labelSx}>{label}</Typography>
            <TextField select fullWidth size="small" value={value} onChange={(e) => onChange(Number(e.target.value))} sx={inputSx} slotProps={{ htmlInput: { 'aria-label': label } }}>
                {steps.map((m) => (
                    <MenuItem key={m} value={m}>
                        {m === 60 ? 'Every hour' : m === 1 ? 'Every minute' : `Every ${m} minutes`}
                    </MenuItem>
                ))}
            </TextField>
        </Box>
    );
}

const rowSx = { display: 'flex', alignItems: 'flex-end', columnGap: 2, rowGap: 1.5, flexWrap: 'wrap', minWidth: 0 } as const;

/**
 * Admin › Jobs Monitor › Schedules (admin plan SYS-01, Jira CRM-334): when the morning summary, reminder checks,
 * calendar sync and night jobs run, in the business time zone. Saves the `system.jobSchedules` setting; the jobs move
 * at once.
 */
export function JobSchedulesPanel() {
    useMasterData();
    const { query, save, reset } = useAdminSetting<JobSchedules>(JOB_SCHEDULES_SETTING_KEY);
    const setting = query.data;
    const [draft, setDraft] = useState<JobSchedules | null>(null);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);

    // The loaded value becomes the draft (again after a save, a reset or a reload): state adjusted while rendering.
    const [loaded, setLoaded] = useState<typeof setting>(undefined);
    if (setting && setting !== loaded) {
        setLoaded(setting);
        setDraft(structuredClone(setting.value));
    }

    const unsaved = useMemo(() => Boolean(setting && draft && JSON.stringify(setting.value) !== JSON.stringify(draft)), [setting, draft]);
    const problems = draft ? problemsOf(draft) : {};
    const hasProblems = Object.keys(problems).length > 0;
    const busy = save.isPending || reset.isPending;

    if (query.isError) return <Alert severity="error">{errorMessage(query.error, "Couldn't load the job schedules.")}</Alert>;
    if (!setting || !draft) return <Skeleton variant="rounded" height={420} />;

    const set = <K extends keyof JobSchedules>(key: K, patch: Partial<JobSchedules[K]>) => setDraft((d) => (d ? { ...d, [key]: { ...d[key], ...patch } } : d));
    const toggleDay = (day: number) => {
        const days = draft.morningSummary.days.includes(day) ? draft.morningSummary.days.filter((d) => d !== day) : [...draft.morningSummary.days, day];
        set('morningSummary', { days: days.sort((a, b) => a - b) });
    };

    const onSave = async () => {
        setBanner(null);
        try {
            await save.mutateAsync(draft);
            setBanner({ severity: 'success', text: 'Schedules saved. The jobs follow the new times from now on.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };
    const onReset = async () => {
        setBanner(null);
        try {
            await reset.mutateAsync();
            setBanner({ severity: 'success', text: 'Schedules are back to the built-in times.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    const changedBy = setting.updatedBy ? findCrmUser(setting.updatedBy)?.name || setting.updatedBy : null;
    const morning = draft.morningSummary;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Typography sx={{ ...smallText, maxWidth: 820 }}>
                When the scheduled background jobs run. Times are in the company time zone, <strong>{getBusinessTimeZone()}</strong>. Keeping database work inside
                working hours and one short night run lets the database rest overnight.
            </Typography>

            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            <Section
                title="Morning summary email"
                subtitle="Each user's activities, follow-ups and renewals for the day. People can still switch it off for themselves in their preferences."
                action={<LabeledSwitch label="Morning summary email" checked={morning.enabled} onChange={(on) => set('morningSummary', { enabled: on })} />}
            >
                <Box sx={rowSx}>
                    <TimeField label="Sent at" value={morning.time} onChange={(v) => set('morningSummary', { time: v })} disabled={!morning.enabled} />
                    <Box sx={{ minWidth: 0 }}>
                        <Typography sx={labelSx}>On</Typography>
                        <Box role="group" aria-label="Days the morning summary goes out" sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
                            {SCHEDULE_DAYS.map(({ day, short, name }) => {
                                const on = morning.days.includes(day);
                                return (
                                    <Chip
                                        key={day}
                                        label={short}
                                        aria-label={name}
                                        aria-pressed={on}
                                        disabled={!morning.enabled}
                                        onClick={() => toggleDay(day)}
                                        sx={{
                                            height: 36,
                                            minWidth: 52,
                                            borderRadius: '8px',
                                            fontWeight: 600,
                                            fontSize: '0.8rem',
                                            border: '1px solid',
                                            borderColor: on ? 'var(--mui-palette-primary-softBorder)' : 'var(--mui-palette-border-main)',
                                            backgroundColor: on ? 'var(--mui-palette-primary-soft)' : 'var(--mui-palette-background-paper)',
                                            color: on ? 'var(--crm-text-blue-900)' : 'var(--mui-palette-text-secondary)',
                                            '&:hover': { borderColor: 'var(--crm-blue-300)', backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-700)' },
                                        }}
                                    />
                                );
                            })}
                        </Box>
                    </Box>
                </Box>
                {problems.morningSummary && <Alert severity="error">{problems.morningSummary}</Alert>}
                {!morning.enabled && <Typography sx={smallText}>Off: nobody gets the morning summary.</Typography>}
            </Section>

            <Section title="Reminder checks" subtitle="Picks up missed activity reminders, contract renewals and development project reminders. Reminders set for a time still ring on time.">
                <Box sx={rowSx}>
                    <TimeField label="From" value={draft.reminderSweep.start} onChange={(v) => set('reminderSweep', { start: v })} error={Boolean(problems.reminderSweep)} />
                    <TimeField label="Until" value={draft.reminderSweep.end === '24:00' ? '23:59' : draft.reminderSweep.end} onChange={(v) => set('reminderSweep', { end: v })} error={Boolean(problems.reminderSweep)} />
                    <EveryField label="How often" value={draft.reminderSweep.everyMinutes} steps={SWEEP_MINUTE_STEPS} onChange={(v) => set('reminderSweep', { everyMinutes: v })} />
                </Box>
                {problems.reminderSweep && <Alert severity="error">{problems.reminderSweep}</Alert>}
            </Section>

            <Section title="Calendar and email sync" subtitle="Background pulls from Google and Outlook calendars, and email logging. Outside these hours changes wait until the next start, or Sync now.">
                <Box sx={rowSx}>
                    <TimeField label="From" value={draft.calendarSync.start} onChange={(v) => set('calendarSync', { start: v })} error={Boolean(problems.calendarSync)} />
                    <TimeField label="Until" value={draft.calendarSync.end === '24:00' ? '23:59' : draft.calendarSync.end} onChange={(v) => set('calendarSync', { end: v })} error={Boolean(problems.calendarSync)} />
                    <EveryField label="How often" value={draft.calendarSync.pollMinutes} steps={POLL_MINUTE_STEPS} onChange={(v) => set('calendarSync', { pollMinutes: v })} />
                </Box>
                {problems.calendarSync && <Alert severity="error">{problems.calendarSync}</Alert>}
            </Section>

            <Section title="Night jobs" subtitle={`One short run each night, started by ${timeText(NIGHTLY_LATEST)} at the latest. The jobs run a few minutes apart in this order.`}>
                <TimeField label="Start at" value={draft.nightly.time} onChange={(v) => set('nightly', { time: v })} error={Boolean(problems.nightly)} />
                {problems.nightly && <Alert severity="error">{problems.nightly}</Alert>}
                <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', minWidth: 0 }}>
                    {NIGHTLY_JOBS.map((job) => (
                        <Box
                            component="li"
                            key={job.label}
                            sx={{ display: 'flex', alignItems: 'baseline', gap: 1.5, py: 0.75, borderTop: '1px solid var(--mui-palette-border-light)', '&:first-of-type': { borderTop: 'none' }, minWidth: 0 }}
                        >
                            <Typography sx={{ width: 72, flexShrink: 0, fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums' }}>
                                {timeText(minutesClock(clockMinutes(draft.nightly.time) + job.offset))}
                            </Typography>
                            <Box sx={{ minWidth: 0 }}>
                                <Typography sx={{ fontSize: '0.84rem', fontWeight: 600, color: 'var(--crm-slate-900)' }}>{job.label}</Typography>
                                <Typography sx={smallText}>{job.text}</Typography>
                            </Box>
                        </Box>
                    ))}
                </Box>
            </Section>

            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                <Button variant="contained" disabled={!unsaved || hasProblems || busy} onClick={() => void onSave()} sx={primaryButtonSx}>
                    {save.isPending ? 'Saving…' : 'Save schedules'}
                </Button>
                <Button variant="outlined" disabled={!unsaved || busy} onClick={() => setDraft(structuredClone(setting.value))} sx={secondaryButtonSx}>
                    Discard changes
                </Button>
                <Button variant="outlined" disabled={setting.isDefault || busy} onClick={() => void onReset()} sx={secondaryButtonSx}>
                    Back to built-in times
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
