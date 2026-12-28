'use client';

import { useRef, useState } from 'react';
import { Box, Popover } from '@mui/material';
import { CustomRange } from '@/components/dashboards/filters/PeriodPill';
import { dash } from '@/components/dashboards/kit/dash';
import { shiftDay } from '@/components/dashboards/kit/numbers';
import { ChoicePills } from '@/components/pulse/kit/ChoicePills';
import type { DaysAway } from '@/types/employee360.types';
import { OUT_OF_OFFICE_MAX_DAYS } from '@/utils/notificationPreferences';
import { awayText } from '../words';

export interface DayChoiceProps {
    days: DaysAway;
    today: string;
    onChange: (days: DaysAway) => void;
}

/** The days to plan for: today, tomorrow, or others picked in a calendar. */
export function DayChoice({ days, today, onChange }: DayChoiceProps) {
    const field = useRef<HTMLDivElement>(null);
    const [picking, setPicking] = useState(false);
    const tomorrow = shiftDay(today, 1);
    const only = days.from === days.to ? days.from : null;
    const value = only === today ? 'today' : only === tomorrow ? 'tomorrow' : 'pick';
    const choices = [
        { key: 'today', label: 'Today' },
        { key: 'tomorrow', label: 'Tomorrow' },
        { key: 'pick', label: value === 'pick' ? awayText(days) : 'Pick days' },
    ] as const;
    return (
        <Box ref={field}>
            <ChoicePills
                label="Days away"
                choices={choices}
                value={value}
                onChange={(key) => {
                    if (key === 'pick') return setPicking(true);
                    const day = key === 'today' ? today : tomorrow;
                    onChange({ from: day, to: day });
                }}
            />
            <Popover
                open={picking}
                anchorEl={picking ? () => field.current : null}
                onClose={() => setPicking(false)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                slotProps={{ paper: { sx: { mt: '6px', p: 2, borderRadius: '16px', boxShadow: dash.shadowPop } } }}
            >
                <CustomRange
                    initial={value === 'pick' ? days : null}
                    today={today}
                    min={today}
                    max={shiftDay(today, OUT_OF_OFFICE_MAX_DAYS - 1)}
                    oneDay
                    onApply={(from, to) => {
                        setPicking(false);
                        onChange({ from, to });
                    }}
                />
            </Popover>
        </Box>
    );
}
