'use client';

import { useRef, useState } from 'react';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import { InputAdornment, MenuItem, Popover, TextField } from '@mui/material';
import { presetLabel } from '@/components/dashboards/filters/dashboardFilters';
import { CustomRange } from '@/components/dashboards/filters/PeriodPill';
import { pillFieldSx } from '@/components/dashboards/filters/pill';
import { dash } from '@/components/dashboards/kit/dash';
import { daysText } from '@/components/dashboards/kit/numbers';
import { TEAM_PERIODS, type TeamPeriod, type TeamPeriodPick } from '../tabs';

/** The days the Team tab is about: a week, a month, or two days picked in a calendar. */
export function PeriodPill({ value, today, onChange }: { value: TeamPeriodPick; today: string; onChange: (pick: TeamPeriodPick) => void }) {
    const field = useRef<HTMLDivElement>(null);
    const [picking, setPicking] = useState(false);
    const custom = value.period === 'custom' && value.from && value.to ? { from: value.from, to: value.to } : null;
    return (
        <>
            <TextField
                ref={field}
                select
                size="small"
                value={value.period}
                onChange={(event) => {
                    const period = event.target.value as TeamPeriod;
                    if (period !== 'custom') onChange({ period });
                }}
                sx={{ ...pillFieldSx, flex: { xs: '1 1 0', sm: '0 0 auto' }, minWidth: 0 }}
                slotProps={{
                    input: {
                        startAdornment: (
                            <InputAdornment position="start">
                                <CalendarMonthOutlinedIcon sx={{ fontSize: 17 }} />
                            </InputAdornment>
                        ),
                    },
                    select: { renderValue: () => (custom ? daysText(custom, today) : presetLabel(value.period)), MenuProps: { slotProps: { paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } } } } },
                    htmlInput: { 'aria-label': 'Days' },
                }}
            >
                {TEAM_PERIODS.map((period) => (
                    // Picking the viewer's own dates again has to open the calendar too, and that is no change.
                    <MenuItem key={period} value={period} onClick={period === 'custom' ? () => setPicking(true) : undefined} sx={{ fontSize: '0.8125rem', minHeight: 36 }}>
                        {period === 'custom' ? 'Custom range…' : presetLabel(period)}
                    </MenuItem>
                ))}
            </TextField>
            <Popover
                open={picking}
                anchorEl={picking ? () => field.current : null}
                onClose={() => setPicking(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
                transformOrigin={{ vertical: 'top', horizontal: 'right' }}
                slotProps={{ paper: { sx: { mt: '6px', p: 2, borderRadius: '16px', boxShadow: dash.shadowPop } } }}
            >
                {picking && (
                    <CustomRange
                        initial={custom}
                        today={today}
                        max={today}
                        onApply={(from, to) => {
                            setPicking(false);
                            onChange({ period: 'custom', from, to });
                        }}
                    />
                )}
            </Popover>
        </>
    );
}
