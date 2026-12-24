'use client';

import { useRef, useState } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { Box, Popover } from '@mui/material';
import { PILL_HEIGHT, pillSx } from '@/components/dashboards/filters/pill';
import { RangeCalendar } from '@/components/dashboards/filters/RangeCalendar';
import { dash, focusRing, type Sx } from '@/components/dashboards/kit/dash';
import { daysText, shiftDay } from '@/components/dashboards/kit/numbers';
import { fmtShortDay } from '@/utils/formats';

export interface DatePillProps {
    day: string;
    today: string;
    /** The first day there can be anything of. */
    min: string;
    onChange: (day: string) => void;
}

const button: Sx = { appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: '8px', flexShrink: 0, ...focusRing };

/** One day, with the days before and after it a press away. */
export function DatePill({ day, today, min, onChange }: DatePillProps) {
    const field = useRef<HTMLButtonElement>(null);
    const [picking, setPicking] = useState(false);
    const step = (label: string, Icon: SvgIconComponent, to: string) => {
        const off = to > today || to < min;
        return (
            <Box
                component="button"
                type="button"
                aria-label={label}
                data-tip={off ? undefined : label}
                disabled={off}
                onClick={() => onChange(to)}
                sx={{ ...button, width: PILL_HEIGHT, p: 0, color: dash.ink2, '&:disabled': { opacity: 0.45, pointerEvents: 'none' }, '@media (pointer: coarse)': { width: 40, height: 40 } }}
            >
                <Icon sx={{ fontSize: 20 }} />
            </Box>
        );
    };
    return (
        <Box sx={{ display: 'flex', gap: '6px', minWidth: 0 }}>
            {step('Day before', ChevronLeftIcon, shiftDay(day, -1))}
            <Box ref={field} component="button" type="button" aria-haspopup="dialog" onClick={() => setPicking(true)} sx={{ ...button, px: '12px', flex: { xs: 1, sm: '0 0 auto' }, minWidth: { sm: 148 }, whiteSpace: 'nowrap' }}>
                <CalendarMonthOutlinedIcon aria-hidden sx={{ fontSize: 17, color: dash.muted }} />
                {day === today ? `Today, ${fmtShortDay(day)}` : day.slice(0, 4) === today.slice(0, 4) ? fmtShortDay(day, { weekday: true }) : daysText({ from: day, to: day }, today)}
            </Box>
            {step('Day after', ChevronRightIcon, shiftDay(day, 1))}
            <Popover
                open={picking}
                anchorEl={picking ? () => field.current : null}
                onClose={() => setPicking(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
                transformOrigin={{ vertical: 'top', horizontal: 'center' }}
                slotProps={{ paper: { role: 'dialog', 'aria-label': 'Pick a day', sx: { mt: '6px', p: 2, borderRadius: '16px', boxShadow: dash.shadowPop } } }}
            >
                <RangeCalendar
                    from={day}
                    to={day}
                    today={today}
                    max={today}
                    onChange={(picked) => {
                        setPicking(false);
                        onChange(picked < min ? min : picked);
                    }}
                />
            </Popover>
        </Box>
    );
}
