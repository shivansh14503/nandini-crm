'use client';

import React, { useMemo, useState } from 'react';
import {
    Alert,
    Autocomplete,
    Box,
    Button,
    Checkbox,
    Dialog,
    DialogActions,
    DialogContent,
    DialogTitle,
    FormControlLabel,
    MenuItem,
    Switch,
    TextField,
    Typography,
    useMediaQuery,
    useTheme,
} from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { SectionCard } from '@/components/forms/SectionCard';
import { phoneDialogPaperSx } from '@/components/profile/profileUi';
import { errorMessage, inputSx, primaryButtonSx, secondaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { useAuth } from '@/context/AuthContext';
import { useDashboards } from '@/hooks/queries/useDashboards';
import { useReportScheduleMutations, useScheduleOptions } from '@/hooks/queries/useReportSchedules';
import { useReports, useStandardReports } from '@/hooks/queries/useReports';
import {
    FORMAT_LABELS,
    FREQUENCY_LABELS,
    LAST_DAY_OF_MONTH,
    MAX_MONTH_DAY,
    MAX_RECIPIENT_ROLES,
    MAX_RECIPIENT_USERS,
    SCHEDULE_FORMATS,
    SCHEDULE_FREQUENCIES,
    WEEKDAY_LABELS,
    type RecipientResult,
    type ReportScheduleDto,
    type ReportScheduleInput,
    type ReportSource,
    type ScheduleFrequency,
    type ScheduleTarget,
    type ScheduleTargetPreset,
} from '@/types/reportSchedule.types';
import { hourLabel, scheduleHint, targetKeyOf } from './scheduleUi';

/**
 * Add or change a scheduled report (RPT-04): what is sent (a saved or standard report, or a dashboard), as which file,
 * how often and at what hour, to which people and roles. "Send a test to me" emails it to the caller now.
 */

interface TargetOption {
    key: string;
    targetKind: ScheduleTarget;
    reportSource: ReportSource | null;
    targetId: string;
    label: string;
    group: string;
}

const HOURS = Array.from({ length: 24 }, (_, h) => h);
const MONTH_DAYS = Array.from({ length: MAX_MONTH_DAY }, (_, i) => i + 1);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
    <SectionCard label={title} noGap contentSx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {children}
    </SectionCard>
);

const pairSx = {
    display: 'grid',
    gridTemplateColumns: {
        xs: 'minmax(0, 1fr)',
        sm: 'repeat(2, minmax(0, 1fr))',
    },
    gap: 1.5,
} as const;

function initialDraft(schedule: ReportScheduleDto | null, preset: ScheduleTargetPreset | null, me: string | null): ReportScheduleInput {
    if (schedule) {
        const { name, targetKind, reportSource, targetId, format, frequency, dayOfPeriod, hour, recipients, skipEmpty, isActive } = schedule;
        return {
            name,
            targetKind,
            reportSource,
            targetId,
            format,
            frequency,
            dayOfPeriod,
            hour,
            recipients,
            skipEmpty,
            isActive,
        };
    }
    return {
        name: preset?.name ?? '',
        targetKind: preset?.targetKind ?? 'report',
        reportSource: preset?.reportSource ?? null,
        targetId: preset?.targetId ?? '',
        format: 'pdf',
        frequency: 'weekly',
        dayOfPeriod: 1,
        hour: 9,
        recipients: { users: me ? [me] : [], roleIds: [] },
        skipEmpty: false,
        isActive: true,
    };
}

export function ScheduleDialog({
    schedule,
    preset,
    onClose,
    onSaved,
}: {
    /** The schedule to change; null adds one. */
    schedule: ReportScheduleDto | null;
    /** The report or dashboard a Schedule button opened the dialog from. */
    preset?: ScheduleTargetPreset | null;
    onClose: () => void;
    onSaved?: (saved: ReportScheduleDto) => void;
}) {
    const theme = useTheme();
    const phone = useMediaQuery(theme.breakpoints.down('sm'));
    const { user } = useAuth();
    const [draft, setDraft] = useState<ReportScheduleInput>(() => initialDraft(schedule, preset ?? null, user?.username ?? null));
    const [touched, setTouched] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [test, setTest] = useState<RecipientResult | null>(null);
    const options = useScheduleOptions();
    const reports = useReports();
    const standard = useStandardReports();
    const dashboards = useDashboards();
    const { create, update, test: sendTest } = useReportScheduleMutations();
    const saving = create.isPending || update.isPending;
    const set = (patch: Partial<ReportScheduleInput>) => setDraft((d) => ({ ...d, ...patch }));

    const targets = useMemo<TargetOption[]>(() => {
        const list: TargetOption[] = [
            ...(reports.data ?? [])
                .filter((r) => r.definition)
                .map((r) => ({
                    key: targetKeyOf('report', 'saved', r.id),
                    targetKind: 'report' as const,
                    reportSource: 'saved' as const,
                    targetId: r.id,
                    label: r.name,
                    group: 'Saved reports',
                })),
            ...(standard.data ?? []).map((r) => ({
                key: targetKeyOf('report', 'standard', r.id),
                targetKind: 'report' as const,
                reportSource: 'standard' as const,
                targetId: r.id,
                label: r.name,
                group: 'Standard reports',
            })),
            ...(dashboards.data?.dashboards ?? []).map((d) => ({
                key: targetKeyOf('dashboard', null, d.id),
                targetKind: 'dashboard' as const,
                reportSource: null,
                targetId: d.id,
                label: d.name,
                group: 'Dashboards',
            })),
        ];
        // A schedule an admin opens may send a report only its owner can open: keep it listed under its own name.
        const key = targetKeyOf(draft.targetKind, draft.reportSource, draft.targetId);
        if (draft.targetId && !list.some((t) => t.key === key)) {
            list.unshift({
                key,
                targetKind: draft.targetKind,
                reportSource: draft.reportSource,
                targetId: draft.targetId,
                label: schedule?.targetName ?? preset?.name ?? 'Report no longer available',
                group: 'Current',
            });
        }
        return list;
    }, [reports.data, standard.data, dashboards.data, draft.targetKind, draft.reportSource, draft.targetId, schedule?.targetName, preset?.name]);
    const target = targets.find((t) => t.key === targetKeyOf(draft.targetKind, draft.reportSource, draft.targetId)) ?? null;
    const isDashboard = draft.targetKind === 'dashboard';

    const users = options.data?.users ?? [];
    const roles = options.data?.roles ?? [];
    const pickedUsers = draft.recipients.users.map(
        (u) =>
            users.find((o) => o.username.toLowerCase() === u.toLowerCase()) ?? {
                username: u,
                fullName: u,
            }
    );
    const pickedRoles = roles.filter((r) => draft.recipients.roleIds.includes(r.id));

    const nameIssue = !draft.name.trim() ? 'Give the schedule a name.' : draft.name.trim().length > 120 ? 'A name cannot exceed 120 characters.' : null;
    const targetIssue = draft.targetId ? null : 'Pick the report or dashboard to send.';
    const recipientIssue = draft.recipients.users.length + draft.recipients.roleIds.length === 0 ? 'Pick who gets the email: people, roles or both.' : null;
    const issue = nameIssue ?? targetIssue ?? recipientIssue;

    const pickTarget = (option: TargetOption | null) => {
        if (!option) {
            set({ targetId: '', reportSource: null });
            return;
        }
        setDraft((d) => ({
            ...d,
            targetKind: option.targetKind,
            reportSource: option.reportSource,
            targetId: option.targetId,
            format: option.targetKind === 'dashboard' ? 'pdf' : d.format,
            // A name still empty or still the last target's name follows the pick.
            name: !d.name.trim() || d.name === target?.label ? option.label : d.name,
        }));
    };

    const pickFrequency = (frequency: ScheduleFrequency) =>
        set({
            frequency,
            dayOfPeriod:
                frequency === 'weekly'
                    ? draft.frequency === 'weekly'
                        ? draft.dayOfPeriod
                        : 1
                    : frequency === 'monthly'
                      ? draft.frequency === 'monthly'
                          ? draft.dayOfPeriod
                          : 1
                      : null,
        });

    const save = async () => {
        setTouched(true);
        if (issue) return;
        setError(null);
        try {
            const input = { ...draft, name: draft.name.trim() };
            const saved = schedule ? await update.mutateAsync({ schedule, input }) : await create.mutateAsync(input);
            onSaved?.(saved);
            onClose();
        } catch (err) {
            setError(errorMessage(err, 'Could not save the schedule. Try again.'));
        }
    };

    const runTest = async () => {
        setTest(null);
        setError(null);
        if (!draft.targetId) {
            setTouched(true);
            return;
        }
        try {
            setTest(
                await sendTest.mutateAsync({
                    name: draft.name.trim() || target?.label || 'Report',
                    targetKind: draft.targetKind,
                    reportSource: draft.reportSource,
                    targetId: draft.targetId,
                    format: draft.format,
                })
            );
        } catch (err) {
            setError(errorMessage(err, 'Could not send the test. Try again.'));
        }
    };

    return (
        <Dialog open onClose={saving ? undefined : onClose} fullScreen={phone} maxWidth="sm" fullWidth slotProps={{ paper: { sx: phone ? undefined : phoneDialogPaperSx } }}>
            <DialogTitle
                sx={{
                    fontSize: '1rem',
                    fontWeight: 800,
                    color: 'var(--crm-slate-900)',
                }}
            >
                {schedule ? 'Edit scheduled report' : 'Schedule a report'}
            </DialogTitle>
            <DialogContent
                dividers
                sx={{
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 2,
                    backgroundColor: 'var(--mui-palette-background-subtle)',
                }}
            >
                {error && <Alert severity="error">{error}</Alert>}
                {test && (
                    <Alert severity={test.status === 'sent' ? 'success' : test.status === 'skipped' ? 'info' : 'error'} onClose={() => setTest(null)}>
                        {test.status === 'sent' ? `Test sent. ${test.message}.` : test.message}
                    </Alert>
                )}

                <Section title="What to send">
                    <Autocomplete
                        size="small"
                        options={targets}
                        value={target}
                        groupBy={(o) => o.group}
                        getOptionLabel={(o) => o.label}
                        isOptionEqualToValue={(a, b) => a.key === b.key}
                        loading={reports.isLoading || standard.isLoading || dashboards.isLoading}
                        onChange={(_e, value) => pickTarget(value)}
                        renderInput={(params) => (
                            <TextField
                                {...params}
                                label="Report or dashboard"
                                error={touched && Boolean(targetIssue)}
                                helperText={touched && targetIssue ? targetIssue : 'Each person gets it as they would see it: only the records they can open.'}
                                sx={inputSx}
                            />
                        )}
                    />
                    <Box sx={pairSx}>
                        <TextField
                            label="Schedule name"
                            size="small"
                            value={draft.name}
                            onChange={(e) => set({ name: e.target.value })}
                            error={touched && Boolean(nameIssue)}
                            helperText={touched && nameIssue ? nameIssue : 'The email subject.'}
                            slotProps={{ htmlInput: { maxLength: 120 } }}
                            sx={inputSx}
                        />
                        <TextField
                            select
                            size="small"
                            label="File"
                            value={draft.format}
                            disabled={isDashboard}
                            onChange={(e) => set({ format: e.target.value as ReportScheduleInput['format'] })}
                            helperText={isDashboard ? 'A dashboard is sent as a PDF.' : draft.format === 'pdf' ? 'Up to 2,000 records.' : 'Like Export on the report.'}
                            sx={inputSx}
                        >
                            {SCHEDULE_FORMATS.map((f) => (
                                <MenuItem key={f} value={f}>
                                    {FORMAT_LABELS[f]}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                </Section>

                <Section title="When">
                    <Box sx={pairSx}>
                        <TextField select size="small" label="How often" value={draft.frequency} onChange={(e) => pickFrequency(e.target.value as ScheduleFrequency)} sx={inputSx}>
                            {SCHEDULE_FREQUENCIES.map((f) => (
                                <MenuItem key={f} value={f}>
                                    {FREQUENCY_LABELS[f]}
                                </MenuItem>
                            ))}
                        </TextField>
                        {draft.frequency === 'weekly' && (
                            <TextField select size="small" label="On" value={draft.dayOfPeriod ?? 1} onChange={(e) => set({ dayOfPeriod: Number(e.target.value) })} sx={inputSx}>
                                {WEEKDAY_LABELS.map((label, i) => (
                                    <MenuItem key={label} value={i + 1}>
                                        {label}
                                    </MenuItem>
                                ))}
                            </TextField>
                        )}
                        {draft.frequency === 'monthly' && (
                            <TextField
                                select
                                size="small"
                                label="On day"
                                value={draft.dayOfPeriod ?? 1}
                                onChange={(e) => set({ dayOfPeriod: Number(e.target.value) })}
                                sx={inputSx}
                            >
                                {MONTH_DAYS.map((d) => (
                                    <MenuItem key={d} value={d}>
                                        {d}
                                    </MenuItem>
                                ))}
                                <MenuItem value={LAST_DAY_OF_MONTH}>Last day of the month</MenuItem>
                            </TextField>
                        )}
                        <TextField select size="small" label="At" value={draft.hour} onChange={(e) => set({ hour: Number(e.target.value) })} sx={inputSx}>
                            {HOURS.map((h) => (
                                <MenuItem key={h} value={h}>
                                    {hourLabel(h)}
                                </MenuItem>
                            ))}
                        </TextField>
                    </Box>
                    <Typography
                        sx={{
                            fontSize: '0.76rem',
                            color: 'var(--mui-palette-text-secondary)',
                        }}
                    >
                        {scheduleHint(draft.frequency)}
                    </Typography>
                </Section>

                <Section title="Who gets it">
                    <Autocomplete
                        multiple
                        disableCloseOnSelect
                        size="small"
                        options={users}
                        value={pickedUsers}
                        loading={options.isLoading}
                        getOptionLabel={(o) => o.fullName}
                        isOptionEqualToValue={(a, b) => a.username.toLowerCase() === b.username.toLowerCase()}
                        getOptionDisabled={(o) => draft.recipients.users.length >= MAX_RECIPIENT_USERS && !pickedUsers.some((p) => p.username === o.username)}
                        onChange={(_e, value) =>
                            set({
                                recipients: {
                                    ...draft.recipients,
                                    users: value.map((u) => u.username),
                                },
                            })
                        }
                        renderOption={(props, option, { selected }) => {
                            const { key, ...rest } = props as typeof props & {
                                key: React.Key;
                            };
                            return (
                                <li key={key} {...rest}>
                                    <Checkbox size="small" checked={selected} sx={{ mr: 1, p: 0.25 }} />
                                    <Box sx={{ minWidth: 0 }}>
                                        <Typography sx={{ fontSize: '0.86rem', overflowWrap: 'anywhere' }}>{option.fullName}</Typography>
                                        <Typography
                                            sx={{
                                                fontSize: '0.72rem',
                                                color: 'var(--mui-palette-text-secondary)',
                                            }}
                                        >
                                            {option.username}
                                        </Typography>
                                    </Box>
                                </li>
                            );
                        }}
                        renderInput={(params) => <TextField {...params} label="People" error={touched && Boolean(recipientIssue)} sx={inputSx} />}
                    />
                    <Autocomplete
                        multiple
                        disableCloseOnSelect
                        size="small"
                        options={roles}
                        value={pickedRoles}
                        loading={options.isLoading}
                        getOptionLabel={(o) => o.name}
                        isOptionEqualToValue={(a, b) => a.id === b.id}
                        getOptionDisabled={(o) => draft.recipients.roleIds.length >= MAX_RECIPIENT_ROLES && !draft.recipients.roleIds.includes(o.id)}
                        onChange={(_e, value) =>
                            set({
                                recipients: {
                                    ...draft.recipients,
                                    roleIds: value.map((r) => r.id),
                                },
                            })
                        }
                        renderOption={(props, option, { selected }) => {
                            const { key, ...rest } = props as typeof props & {
                                key: React.Key;
                            };
                            return (
                                <li key={key} {...rest}>
                                    <Checkbox size="small" checked={selected} sx={{ mr: 1, p: 0.25 }} />
                                    {option.name}
                                </li>
                            );
                        }}
                        renderInput={(params) => (
                            <TextField
                                {...params}
                                label="Roles"
                                error={touched && Boolean(recipientIssue)}
                                helperText={
                                    touched && recipientIssue ? recipientIssue : 'Everyone active in these roles, now and later. Only CRM users with an email address get it.'
                                }
                                sx={inputSx}
                            />
                        )}
                    />
                </Section>

                <Section title="Options">
                    <FormControlLabel
                        control={<Switch size="small" checked={draft.skipEmpty} onChange={(e) => set({ skipEmpty: e.target.checked })} />}
                        label={<Typography sx={{ fontSize: '0.86rem' }}>Don&apos;t send when there are no records</Typography>}
                    />
                    <FormControlLabel
                        control={<Switch size="small" checked={draft.isActive} onChange={(e) => set({ isActive: e.target.checked })} />}
                        label={<Typography sx={{ fontSize: '0.86rem' }}>On</Typography>}
                    />
                </Section>
            </DialogContent>
            <DialogActions sx={{ px: 3, py: 1.5, gap: 1, flexWrap: 'wrap' }}>
                <Button
                    variant="outlined"
                    startIcon={<SendOutlinedIcon />}
                    onClick={() => void runTest()}
                    disabled={saving || sendTest.isPending}
                    sx={{ ...secondaryButtonSx, mr: { sm: 'auto' }, minHeight: 36 }}
                >
                    {sendTest.isPending ? 'Sending…' : 'Send a test to me'}
                </Button>
                <Button onClick={onClose} disabled={saving} variant="outlined" sx={{ ...secondaryButtonSx, minHeight: 36 }}>
                    Cancel
                </Button>
                <Button onClick={() => void save()} disabled={saving} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    {saving ? 'Saving…' : schedule ? 'Save' : 'Schedule'}
                </Button>
            </DialogActions>
        </Dialog>
    );
}
