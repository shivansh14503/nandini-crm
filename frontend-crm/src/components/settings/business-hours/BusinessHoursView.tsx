'use client';

import React, { useEffect, useMemo, useState } from 'react';
import NextLink from 'next/link';
import { Alert, Box, Button, Checkbox, Chip, FormControlLabel, IconButton, Link, Skeleton, Switch, Tooltip, Typography } from '@mui/material';
import AddRoundedIcon from '@mui/icons-material/AddRounded';
import CloseRoundedIcon from '@mui/icons-material/CloseRounded';
import ContentCopyOutlinedIcon from '@mui/icons-material/ContentCopyOutlined';
import { errorMessage, primaryButtonSx, secondaryButtonSx, surfaceSx } from '@/components/settings/form-customization/builderUi';
import { TimePicker } from '@/components/forms/TimePicker';
import { formatDayLabel, formatWallTime } from '@/components/activities/activityTime';
import { ROUTES } from '@/config/constants';
import { useBusinessHoursPreview, useBusinessHoursSetting } from '@/hooks/queries/useBusinessHours';
import {
    MAX_WINDOWS_PER_DAY,
    WEEKDAYS,
    WEEKDAY_NAMES,
    type BusinessHoursPreview,
    type BusinessHoursSettings,
    type HoursWindow,
    type Weekday,
} from '@/types/businessHours.types';
import { fmtTime, fmtWallClock, getBusinessTimeZone } from '@/utils/formats';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const END = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;
const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const WEEKDAYS_MON_FRI: Weekday[] = ['1', '2', '3', '4', '5'];

/** The problem with each window of a day (same rules as the API), or null. */
function windowIssues(windows: HoursWindow[]): (string | null)[] {
    return windows.map((w, i) => {
        if (!TIME.test(w.start) || !END.test(w.end)) return 'Pick both times.';
        if (minutesOf(w.end) <= minutesOf(w.start)) return 'Closing time must be after opening time.';
        const prev = windows[i - 1];
        if (prev && TIME.test(prev.start) && END.test(prev.end) && minutesOf(w.start) < minutesOf(prev.end)) return 'Overlaps the hours above. Keep them in order.';
        return null;
    });
}

/** `09:00 – 13:00, 14:00 – 18:00` in the company time format. */
const hoursText = (windows: HoursWindow[]) => windows.map((w) => `${fmtTime(w.start)} – ${w.end === '24:00' ? 'midnight' : fmtTime(w.end)}`).join(', ');

const cloneWeek = (hours: BusinessHoursSettings): BusinessHoursSettings => ({
    holidaysClosed: hours.holidaysClosed,
    week: Object.fromEntries(WEEKDAYS.map((d) => [d, hours.week[d].map((w) => ({ ...w }))])) as BusinessHoursSettings['week'],
});

/**
 * Admin › Company › Business hours (ORG-02, Jira CRM-264): the company's opening hours per weekday (up to three
 * windows a day, for a lunch break or a split shift), in the business time zone, and whether company holidays are
 * closed days. Saved as the `company.businessHours` setting; the preview shows how the hours work out (open now, next
 * opening, 4 business hours and 2 business days from now, the next 14 days) before saving.
 */
export function BusinessHoursView() {
    const { query, save, reset } = useBusinessHoursSetting();
    const [draft, setDraft] = useState<BusinessHoursSettings | null>(null);
    const [banner, setBanner] = useState<{ severity: 'success' | 'error'; text: string } | null>(null);
    const saved = query.data?.value ?? null;
    const hours = draft ?? saved;

    const issues = useMemo(() => (hours ? (Object.fromEntries(WEEKDAYS.map((d) => [d, windowIssues(hours.week[d])])) as Record<Weekday, (string | null)[]>) : null), [hours]);
    const valid = Boolean(issues && WEEKDAYS.every((d) => issues[d].every((x) => x === null)));
    const dirty = Boolean(draft && saved && JSON.stringify(draft) !== JSON.stringify(saved));

    // The preview follows the screen a moment after the last change, while the hours are valid.
    const [previewHours, setPreviewHours] = useState<BusinessHoursSettings | null>(null);
    useEffect(() => {
        if (!hours || !valid) return;
        const t = setTimeout(() => setPreviewHours(hours), 400);
        return () => clearTimeout(t);
    }, [hours, valid]);
    const preview = useBusinessHoursPreview(previewHours);

    const change = (fn: (next: BusinessHoursSettings) => void) => {
        if (!hours) return;
        const next = cloneWeek(hours);
        fn(next);
        setDraft(next);
        setBanner(null);
    };

    const onSave = async () => {
        if (!draft || !valid) return;
        try {
            await save.mutateAsync(draft);
            setDraft(null);
            setBanner({ severity: 'success', text: 'Business hours saved.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    const onReset = async () => {
        try {
            await reset.mutateAsync();
            setDraft(null);
            setBanner({ severity: 'success', text: 'Business hours are back to the built-in Monday to Saturday, 9 AM to 7 PM.' });
        } catch (err) {
            setBanner({ severity: 'error', text: errorMessage(err) });
        }
    };

    if (query.isError) return <Alert severity="error">{errorMessage(query.error, "Couldn't load the business hours.")}</Alert>;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
            <Box>
                <Typography sx={{ fontSize: { xs: '1.1rem', md: '1.25rem' }, fontWeight: 800, color: 'var(--crm-slate-900)' }}>Business hours</Typography>
                <Typography sx={{ mt: 0.5, fontSize: '0.84rem', color: 'var(--mui-palette-text-secondary)', maxWidth: 760 }}>
                    When the company is open. Lead assignment (only to people at work), SLA timers and &quot;business days&quot; rules count time by these hours. Times are
                    in the company time zone, <strong>{getBusinessTimeZone()}</strong>.
                </Typography>
            </Box>

            {banner && (
                <Alert severity={banner.severity} onClose={() => setBanner(null)}>
                    {banner.text}
                </Alert>
            )}

            <Box sx={{ display: 'grid', gap: 2, gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 1.4fr) minmax(0, 1fr)' }, alignItems: 'start' }}>
                <Box sx={{ ...surfaceSx, p: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
                    <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)', mb: 1 }}>Opening hours</Typography>
                    {!hours || !issues ? (
                        <Skeleton variant="rounded" height={360} />
                    ) : (
                        <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                            {WEEKDAYS.map((day) => (
                                <DayRow
                                    key={day}
                                    day={day}
                                    windows={hours.week[day]}
                                    issues={issues[day]}
                                    onChange={(windows) => change((next) => void (next.week[day] = windows))}
                                    onCopyToWeekdays={
                                        day === '1'
                                            ? () =>
                                                  change((next) => {
                                                      for (const d of WEEKDAYS_MON_FRI) next.week[d] = next.week['1'].map((w) => ({ ...w }));
                                                  })
                                            : undefined
                                    }
                                />
                            ))}
                            <FormControlLabel
                                sx={{ mt: 1.5, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { fontSize: '0.84rem', pt: 0.75 } }}
                                control={<Checkbox size="small" checked={hours.holidaysClosed} onChange={(e) => change((next) => void (next.holidaysClosed = e.target.checked))} />}
                                label={
                                    <span>
                                        Company holidays are closed days (the active holidays in{' '}
                                        <Link component={NextLink} href={ROUTES.HOLIDAYS} sx={{ color: 'var(--crm-text-blue-700)', '&:hover': { color: 'var(--crm-text-blue-600)' } }}>
                                            Holidays
                                        </Link>
                                        )
                                    </span>
                                }
                            />
                        </Box>
                    )}
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', justifyContent: 'flex-end', mt: 2 }}>
                        <Button variant="outlined" onClick={() => void onReset()} disabled={!saved || reset.isPending || save.isPending} sx={secondaryButtonSx}>
                            Reset to built-in hours
                        </Button>
                        <Button variant="outlined" onClick={() => setDraft(null)} disabled={!dirty || save.isPending} sx={secondaryButtonSx}>
                            Discard changes
                        </Button>
                        <Button variant="contained" onClick={() => void onSave()} disabled={!dirty || !valid || save.isPending} sx={primaryButtonSx}>
                            {save.isPending ? 'Saving…' : 'Save'}
                        </Button>
                    </Box>
                </Box>

                <PreviewPanel loading={!previewHours || preview.isLoading} error={preview.isError ? errorMessage(preview.error) : null} data={preview.data ?? null} unsaved={dirty} />
            </Box>
        </Box>
    );
}

function DayRow({
    day,
    windows,
    issues,
    onChange,
    onCopyToWeekdays,
}: {
    day: Weekday;
    windows: HoursWindow[];
    issues: (string | null)[];
    onChange: (windows: HoursWindow[]) => void;
    onCopyToWeekdays?: () => void;
}) {
    const open = windows.length > 0;
    const setWindow = (i: number, patch: Partial<HoursWindow>) => onChange(windows.map((w, j) => (j === i ? { ...w, ...patch } : w)));
    const addWindow = () => {
        const last = windows[windows.length - 1];
        const from = last && END.test(last.end) && last.end !== '24:00' ? minutesOf(last.end) + 60 : 14 * 60;
        const start = Math.min(from, 22 * 60);
        const pad = (n: number) => String(n).padStart(2, '0');
        onChange([...windows, { start: `${pad(Math.floor(start / 60))}:${pad(start % 60)}`, end: `${pad(Math.min(Math.floor(start / 60) + 1, 23))}:${pad(start % 60)}` }]);
    };

    return (
        <Box
            sx={{
                display: 'grid',
                gridTemplateColumns: { xs: 'minmax(0, 1fr)', sm: '150px minmax(0, 1fr)' },
                gap: { xs: 0.5, sm: 1.5 },
                py: 1.25,
                borderBottom: '1px solid var(--mui-palette-border-light)',
                '&:last-of-type': { borderBottom: 'none' },
            }}
        >
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: { xs: 'space-between', sm: 'flex-start' }, gap: 1, minHeight: 40 }}>
                <Typography sx={{ fontSize: '0.86rem', fontWeight: 700, color: 'var(--crm-slate-900)', minWidth: 84 }}>{WEEKDAY_NAMES[day]}</Typography>
                <FormControlLabel
                    sx={{ m: 0, '& .MuiFormControlLabel-label': { fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' } }}
                    control={<Switch size="small" checked={open} onChange={(e) => onChange(e.target.checked ? [{ start: '09:00', end: '19:00' }] : [])} slotProps={{ input: { 'aria-label': `${WEEKDAY_NAMES[day]} open` } }} />}
                    label={open ? 'Open' : 'Closed'}
                />
            </Box>
            <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0, justifyContent: 'center' }}>
                {!open && <Typography sx={{ fontSize: '0.82rem', color: 'var(--mui-palette-text-muted)' }}>Closed all day</Typography>}
                {windows.map((w, i) => (
                    <Box key={i}>
                        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}>
                            <Box sx={{ width: 150, maxWidth: '100%' }}>
                                <TimePicker value={w.start} valueFormat="24h" now={null} onChange={(v) => setWindow(i, { start: v })} ariaLabel={`${WEEKDAY_NAMES[day]} opens`} error={Boolean(issues[i])} />
                            </Box>
                            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>to</Typography>
                            <Box sx={{ width: 150, maxWidth: '100%' }}>
                                {w.end === '24:00' ? (
                                    <Chip label="Midnight" onDelete={() => setWindow(i, { end: '23:00' })} sx={{ height: 40, borderRadius: '8px' }} />
                                ) : (
                                    <TimePicker value={w.end} valueFormat="24h" now={null} onChange={(v) => setWindow(i, { end: v })} ariaLabel={`${WEEKDAY_NAMES[day]} closes`} error={Boolean(issues[i])} />
                                )}
                            </Box>
                            <Tooltip title="Remove these hours">
                                <IconButton
                                    size="small"
                                    aria-label="Remove these hours"
                                    onClick={() => onChange(windows.filter((_, j) => j !== i))}
                                    sx={{
                                        width: 36,
                                        height: 36,
                                        color: 'var(--mui-palette-text-muted)',
                                        '&:hover': { color: 'var(--mui-palette-error-main)', backgroundColor: 'var(--mui-palette-error-soft)' },
                                    }}
                                >
                                    <CloseRoundedIcon fontSize="small" />
                                </IconButton>
                            </Tooltip>
                        </Box>
                        {issues[i] && <Typography sx={{ mt: 0.5, fontSize: '0.75rem', color: 'var(--mui-palette-error-main)' }}>{issues[i]}</Typography>}
                    </Box>
                ))}
                {(windows.length < MAX_WINDOWS_PER_DAY || onCopyToWeekdays) && (
                    <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        {windows.length < MAX_WINDOWS_PER_DAY && (
                            <Button size="small" startIcon={<AddRoundedIcon fontSize="small" />} onClick={addWindow} sx={{ ...linkButtonSx }}>
                                {open ? 'Add hours (e.g. after a lunch break)' : 'Add hours'}
                            </Button>
                        )}
                        {onCopyToWeekdays && (
                            <Button size="small" startIcon={<ContentCopyOutlinedIcon fontSize="small" />} onClick={onCopyToWeekdays} sx={{ ...linkButtonSx }}>
                                Copy to Tuesday–Friday
                            </Button>
                        )}
                    </Box>
                )}
            </Box>
        </Box>
    );
}

const linkButtonSx = {
    textTransform: 'none',
    fontWeight: 600,
    fontSize: '0.78rem',
    color: 'var(--crm-text-blue-700)',
    minHeight: 32,
    '&:hover': { backgroundColor: 'var(--mui-palette-primary-soft)', color: 'var(--crm-text-blue-600)' },
} as const;

function PreviewPanel({ loading, error, data, unsaved }: { loading: boolean; error: string | null; data: BusinessHoursPreview | null; unsaved: boolean }) {
    const fact = (label: string, value: string) => (
        <Box sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, py: 0.75, borderBottom: '1px solid var(--mui-palette-border-light)', flexWrap: 'wrap' }}>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{label}</Typography>
            <Typography sx={{ fontSize: '0.82rem', fontWeight: 700, color: 'var(--crm-slate-900)', textAlign: 'right' }}>{value}</Typography>
        </Box>
    );
    const when = (wall: string | null) => (wall ? fmtWallClock(wall, { weekday: true }) : 'Not within a year');

    return (
        <Box sx={{ ...surfaceSx, p: { xs: 1.5, sm: 2 }, minWidth: 0 }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', mb: 1 }}>
                <Typography sx={{ fontSize: '0.92rem', fontWeight: 800, color: 'var(--crm-slate-900)' }}>How it works out</Typography>
                {unsaved && <Chip size="small" label="Unsaved changes" sx={{ height: 22, fontSize: '0.7rem', backgroundColor: 'var(--mui-palette-warning-soft)', color: 'var(--crm-amber-700)', border: '1px solid var(--mui-palette-warning-softBorder)' }} />}
            </Box>
            {error ? (
                <Alert severity="error">{error}</Alert>
            ) : loading || !data ? (
                <Skeleton variant="rounded" height={320} />
            ) : (
                <>
                    {fact('Now', fmtWallClock(data.now, { weekday: true }))}
                    {fact(data.openNow ? 'Open now, closes' : 'Closed now, opens', data.openNow ? (data.closesAt ? formatWallTime(data.closesAt) : '—') : when(data.nextOpening))}
                    {fact('4 business hours from now', when(data.in4BusinessHours))}
                    {fact('2 business days after today', data.in2BusinessDays ? formatDayLabel(data.in2BusinessDays) : 'Not within a year')}
                    <Typography sx={{ mt: 1.5, mb: 0.5, fontSize: '0.78rem', fontWeight: 700, color: 'var(--crm-slate-700)' }}>Next 14 days</Typography>
                    <Box sx={{ display: 'flex', flexDirection: 'column' }}>
                        {data.days.map((d) => (
                            <Box key={d.day} sx={{ display: 'flex', justifyContent: 'space-between', gap: 1.5, py: 0.5, flexWrap: 'wrap' }}>
                                <Typography sx={{ fontSize: '0.8rem', color: 'var(--crm-slate-900)' }}>{formatDayLabel(d.day)}</Typography>
                                <Typography sx={{ fontSize: '0.8rem', color: d.open.length ? 'var(--mui-palette-text-secondary)' : 'var(--mui-palette-text-muted)', textAlign: 'right', overflowWrap: 'anywhere' }}>
                                    {d.holiday ? `Closed: ${d.holiday}` : d.open.length ? hoursText(d.open) : 'Closed'}
                                </Typography>
                            </Box>
                        ))}
                    </Box>
                </>
            )}
        </Box>
    );
}

