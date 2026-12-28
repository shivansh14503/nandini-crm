'use client';

import { useRef, useState } from 'react';
import { Box, Button, Drawer, InputAdornment, MenuItem, Popover, TextField, useMediaQuery, useTheme } from '@mui/material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import type { DefaultPeriodPreset, Period, PeriodPreset } from '@/types/dashboard.types';
import { dash, type } from '../kit/dash';
import { daysApart, daysText, plural, shiftDay } from '../kit/numbers';
import { periodText, presetLabel } from './dashboardFilters';
import { pillFieldSx } from './pill';
import { RangeCalendar } from './RangeCalendar';

/** The presets as the menu groups them, a hairline between the groups. */
const GROUPS: PeriodPreset[][] = [
    ['today', 'this_week', 'this_month', 'this_quarter', 'this_year'],
    ['last_month', 'last_quarter', 'last_7_days', 'last_30_days', 'last_90_days'],
    ['all', 'custom'],
];

export interface PeriodPillProps {
    /** The user's pick; null = what the dashboard opens on. */
    value: Period | null;
    /** What it opens on; null = all time. */
    opensOn: DefaultPeriodPreset | null;
    today: string;
    /** The last day their own dates can reach; null = any (a dashboard may show what is due next month). */
    max: string | null;
    onChange: (period: Period | null) => void;
}

/** The period a dashboard shows: a preset, or two days picked in a calendar. */
export function PeriodPill({ value, opensOn, today, max, onChange }: PeriodPillProps) {
    const field = useRef<HTMLDivElement>(null);
    const [picking, setPicking] = useState(false);
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    const base: PeriodPreset = opensOn ?? 'all';
    const preset = value?.preset ?? base;
    const custom = preset === 'custom' && value?.from && value.to ? { from: value.from, to: value.to } : null;
    const shown = value ? periodText(value, today) : presetLabel(base);

    const pick = (next: PeriodPreset) => {
        if (next === 'custom') return;
        // What it opens on anyway is no pick: another dashboard then opens on its own period.
        onChange(next === base ? null : { preset: next });
    };
    const calendar = picking && (
        <CustomRange
            initial={custom}
            today={today}
            max={max}
            onApply={(from, to) => {
                setPicking(false);
                onChange({ preset: 'custom', from, to });
            }}
        />
    );

    return (
        <>
            <TextField
                ref={field}
                select
                size="small"
                value={preset}
                onChange={(event) => pick(event.target.value as PeriodPreset)}
                sx={{ ...pillFieldSx, flex: { xs: '1 1 0', sm: '0 0 auto' }, minWidth: 0 }}
                slotProps={{
                    input: {
                        startAdornment: (
                            <InputAdornment position="start">
                                <CalendarMonthOutlinedIcon sx={{ fontSize: 17 }} />
                            </InputAdornment>
                        ),
                    },
                    select: { renderValue: () => shown, MenuProps: { slotProps: { paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } } } } },
                    htmlInput: { 'aria-label': 'Period' },
                }}
            >
                {GROUPS.flatMap((group, i) =>
                    group.map((option, j) => (
                        <MenuItem
                            key={option}
                            value={option}
                            // Picking it again has to open the calendar too, and that is no change.
                            onClick={option === 'custom' ? () => setPicking(true) : undefined}
                            sx={{ fontSize: '0.8125rem', minHeight: 36, justifyContent: 'space-between', gap: 3, ...(i > 0 && j === 0 ? { borderTop: `1px solid ${dash.line}`, mt: '5px', pt: '9px' } : {}) }}
                        >
                            {option === 'custom' ? 'Custom range…' : presetLabel(option)}
                            {opensOn && option === opensOn && (
                                <Box component="span" sx={type.small}>
                                    default
                                </Box>
                            )}
                        </MenuItem>
                    )),
                )}
            </TextField>
            {phone ? (
                <Drawer anchor="bottom" open={picking} onClose={() => setPicking(false)} slotProps={{ paper: { sx: { borderRadius: '18px 18px 0 0', alignItems: 'center', px: 2, pt: 2, pb: 'calc(16px + env(safe-area-inset-bottom))' } } }} sx={{ zIndex: 1300 }}>
                    {calendar}
                </Drawer>
            ) : (
                <Popover
                    open={picking}
                    anchorEl={picking ? () => field.current : null}
                    onClose={() => setPicking(false)}
                    anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                    transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                    slotProps={{ paper: { sx: { mt: '6px', p: 2, borderRadius: '16px', boxShadow: dash.shadowPop } } }}
                >
                    {calendar}
                </Popover>
            )}
        </>
    );
}

export interface CustomRangeProps {
    initial: { from: string; to: string } | null;
    today: string;
    /** The first and the last day that can be picked; null = any. */
    min?: string | null;
    max: string | null;
    /** A first day alone will do: just that day. */
    oneDay?: boolean;
    /** The most days it can have; left out = any number. */
    most?: number;
    onApply: (from: string, to: string) => void;
}

/** Two days picked in a calendar, taken over with Apply. */
export function CustomRange({ initial, today, min = null, max, oneDay = false, most = Infinity, onApply }: CustomRangeProps) {
    const [range, setRange] = useState(initial ?? { from: '', to: '' });
    const { from, to } = range;
    const limit = most < Infinity ? `${most} days at most` : '';
    const days = from && to ? daysApart(from, to) + 1 : from && oneDay ? 1 : 0;
    // From the first day on, only days it can still end on.
    const last = limit && from && !to ? [shiftDay(from, most - 1), max ?? ''].filter(Boolean).sort()[0] : max;
    return (
        <Box role="dialog" aria-label="Custom range" sx={{ width: '100%', maxWidth: 296, mx: 'auto' }}>
            <RangeCalendar from={from} to={to} today={today} min={min} max={last} onChange={(nextFrom, nextTo) => setRange({ from: nextFrom, to: nextTo })} />
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 1, mt: '12px', pt: '12px', borderTop: `1px solid ${dash.line}` }}>
                <Box aria-live="polite" sx={{ ...type.label, minWidth: 0 }}>
                    {from ? (
                        <>
                            <Box sx={{ fontWeight: 600, color: dash.ink }}>{to || oneDay ? daysText({ from, to: to || from }, today) : `${daysText({ from, to: from }, today)} – …`}</Box>
                            <Box sx={type.small}>{!to ? [oneDay ? 'or pick a last day too' : 'Last day?', limit].filter(Boolean).join(oneDay ? ', ' : ' ') : days > most ? limit : plural(days, 'day')}</Box>
                        </>
                    ) : (
                        <>
                            <Box sx={{ color: dash.muted }}>First day?</Box>
                            {limit && <Box sx={type.small}>{limit}</Box>}
                        </>
                    )}
                </Box>
                <Button variant="contained" disabled={!days || days > most} onClick={() => onApply(from, to || from)} sx={{ ...primaryButtonSx, flexShrink: 0 }}>
                    Apply
                </Button>
            </Box>
        </Box>
    );
}
