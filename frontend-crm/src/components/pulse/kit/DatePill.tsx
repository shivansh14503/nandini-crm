'use client';

import { useRef, useState } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { Box, Popover } from '@mui/material';
import { CustomRange } from '@/components/dashboards/filters/PeriodPill';
import { PILL_HEIGHT, pillSx } from '@/components/dashboards/filters/pill';
import { RangeCalendar } from '@/components/dashboards/filters/RangeCalendar';
import { dash, focusRing, HOVER, plainButton, tint, type Sx } from '@/components/dashboards/kit/dash';
import { daysApart, daysText, monthOf, plural, shiftDay } from '@/components/dashboards/kit/numbers';
import type { PulseDays } from '@/types/pulseScreens.types';
import { fmtShortDay } from '@/utils/formats';

export interface DatePillProps {
    /** One day when both are the same. */
    days: PulseDays;
    today: string;
    /** The first day there can be anything of. */
    min: string;
    /** Only ever one day: picked with one press. */
    single?: boolean;
    onChange: (days: PulseDays) => void;
}

/** The longest period (backend `MAX_DAYS`). */
const MAX_DAYS = 92;

/** A press away, without the calendar. */
const shortcuts = (today: string): { label: string; days: PulseDays }[] => {
    const yesterday = shiftDay(today, -1);
    const back = (days: number) => ({ from: shiftDay(today, 1 - days), to: today });
    return [
        { label: 'Today', days: { from: today, to: today } },
        { label: 'Yesterday', days: { from: yesterday, to: yesterday } },
        { label: 'Last 7 days', days: back(7) },
        { label: 'Last 30 days', days: back(30) },
        { label: 'This month', days: { from: monthOf(today).from, to: today } },
        { label: 'Last month', days: monthOf(shiftDay(monthOf(today).from, -1)) },
    ];
};

const isSame = (a: PulseDays, b: PulseDays) => a.from === b.from && a.to === b.to;

function textOf(days: PulseDays, today: string): string {
    const { from, to } = days;
    if (from !== to) return daysText(days, today);
    if (from === today) return `Today, ${fmtShortDay(from)}`;
    return from.slice(0, 4) === today.slice(0, 4) ? fmtShortDay(from, { weekday: true }) : daysText(days, today);
}

const button: Sx = { appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexShrink: 0, ...focusRing };

/** One day, or the days from one to another, with those before and after them a press away. */
export function DatePill({ days, today, min, single = false, onChange }: DatePillProps) {
    const field = useRef<HTMLButtonElement>(null);
    const [picking, setPicking] = useState(false);
    const { from, to } = days;
    const count = daysApart(from, to) + 1;
    const pick = (next: PulseDays) => {
        setPicking(false);
        onChange({ from: next.from < min ? min : next.from, to: next.to < min ? min : next.to });
    };
    /** As many days further on, fewer when the kept days or today end before. */
    const step = (way: -1 | 1, Icon: SvgIconComponent) => {
        const by = way * Math.min(count, Math.max(0, way < 0 ? daysApart(min, from) : daysApart(to, today)));
        const label = count === 1 ? (way < 0 ? 'Day before' : 'Day after') : `${plural(count, 'day')} ${way < 0 ? 'before' : 'after'}`;
        return (
            <Box
                component="button"
                type="button"
                aria-label={label}
                data-tip={by ? label : undefined}
                disabled={!by}
                onClick={() => onChange({ from: shiftDay(from, by), to: shiftDay(to, by) })}
                sx={{ ...button, width: PILL_HEIGHT, p: 0, color: dash.ink2, '&:disabled': { opacity: 0.45, pointerEvents: 'none' }, '@media (pointer: coarse)': { width: 40, height: 40 } }}
            >
                <Icon sx={{ fontSize: 20 }} />
            </Box>
        );
    };
    return (
        <Box sx={{ display: 'flex', gap: '6px', minWidth: 0 }}>
            {step(-1, ChevronLeftIcon)}
            <Box
                ref={field}
                component="button"
                type="button"
                aria-haspopup="dialog"
                data-tip={single ? 'Pick a day' : 'Pick a day, or a first and a last day'}
                onClick={() => setPicking(true)}
                sx={{ ...button, px: '12px', flex: { xs: 1, sm: '0 0 auto' }, minWidth: { sm: 148 }, whiteSpace: 'nowrap' }}
            >
                <CalendarMonthOutlinedIcon aria-hidden sx={{ fontSize: 17, color: dash.muted }} />
                {textOf(days, today)}
            </Box>
            {step(1, ChevronRightIcon)}
            <Popover
                open={picking}
                anchorEl={picking ? () => field.current : null}
                onClose={() => setPicking(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                transformOrigin={{ vertical: 'top', horizontal: 'center' }}
                slotProps={{ paper: { sx: { mt: '6px', p: 2, borderRadius: '16px', boxShadow: dash.shadowPop } } }}
            >
                <Box role="group" aria-label="Days often picked" sx={{ display: 'grid', gridTemplateColumns: `repeat(${single ? 2 : 3}, 1fr)`, gap: '6px', width: '100%', maxWidth: 296, mx: 'auto', mb: '12px', pb: '12px', borderBottom: `1px solid ${dash.line}` }}>
                    {(single ? shortcuts(today).filter(({ days: some }) => some.from === some.to) : shortcuts(today)).map((one) => {
                        const on = isSame(one.days, days);
                        return (
                            <Box
                                key={one.label}
                                component="button"
                                type="button"
                                aria-pressed={on}
                                onClick={() => pick(one.days)}
                                sx={{
                                    ...plainButton,
                                    minHeight: 32,
                                    textAlign: 'center',
                                    whiteSpace: 'nowrap',
                                    borderRadius: '8px',
                                    border: `1px solid ${on ? 'var(--mui-palette-primary-softBorder)' : dash.line}`,
                                    backgroundColor: on ? 'var(--mui-palette-primary-soft)' : dash.card,
                                    color: on ? 'var(--crm-text-blue-900)' : dash.ink2,
                                    fontSize: '0.75rem',
                                    fontWeight: 600,
                                    transition: `background-color ${HOVER}, color ${HOVER}`,
                                    '&:hover': { backgroundColor: tint(dash.accent, 9), color: 'var(--crm-text-blue-700)' },
                                    '@media (pointer: coarse)': { minHeight: 40 },
                                    ...focusRing,
                                }}
                            >
                                {one.label}
                            </Box>
                        );
                    })}
                </Box>
                {single ? (
                    <Box sx={{ width: '100%', maxWidth: 296, mx: 'auto' }}>
                        <RangeCalendar from={from} to={to} today={today} min={min} max={today} onChange={(day) => pick({ from: day, to: day })} />
                    </Box>
                ) : (
                    <CustomRange oneDay initial={days} today={today} min={min} max={today} most={MAX_DAYS} onApply={(first, last) => pick({ from: first, to: last })} />
                )}
            </Popover>
        </Box>
    );
}
