'use client';

import React, { useMemo } from 'react';
import { Autocomplete, Box, InputAdornment, MenuItem, TextField, Typography } from '@mui/material';
import CalendarMonthOutlinedIcon from '@mui/icons-material/CalendarMonthOutlined';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import { hintSx } from '@/components/reports/reportUi';
import type { DashboardFilterPick, DashboardPeople, DefaultPeriodPreset, PeopleChoice, Period, PeriodPreset } from '@/types/dashboard.types';
import { businessWallClock } from '@/utils/formats';
import { PERIOD_OPTIONS, presetLabel } from './dashboardFilters';

/**
 * The Dashboard page's filters (CRM-595): whose records the widgets show (everyone the user can see, the user, their
 * team or one person) and for which period. The people picker is shown only to someone it can change anything for: a
 * role that sees other people's records, a manager, or an admin. A dashboard with a default period (CRM-596) opens on
 * it, and its picker offers the way back to it.
 */

interface PeopleOption {
    key: string;
    choice: PeopleChoice;
    label: string;
    group: 'Show' | 'One person';
}

const choiceKey = (choice: PeopleChoice) => (choice.kind === 'user' ? `user:${choice.username.toLowerCase()}` : choice.kind);

function peopleOptions(people: DashboardPeople): PeopleOption[] {
    const fixed: PeopleOption[] = [
        { key: 'everyone', choice: { kind: 'everyone' }, label: 'Everyone', group: 'Show' },
        { key: 'me', choice: { kind: 'me' }, label: 'Me', group: 'Show' },
        ...(people.team > 0 ? [{ key: 'team', choice: { kind: 'team' }, label: `My team (${people.team + 1})`, group: 'Show' } satisfies PeopleOption] : []),
    ];
    return [...fixed, ...people.users.map((u): PeopleOption => ({ key: `user:${u.username.toLowerCase()}`, choice: { kind: 'user', username: u.username }, label: u.name, group: 'One person' }))];
}

const adornmentIconSx = { fontSize: 18, color: 'var(--mui-palette-text-muted)' } as const;
const dayInputSx = { ...inputSx, flex: { xs: '1 1 130px', sm: '0 0 auto' }, width: { sm: 150 }, minWidth: 0 } as const;

/** The day `days` before `day` (`YYYY-MM-DD`). */
const daysBefore = (day: string, days: number) => new Date(Date.parse(`${day}T00:00:00Z`) - days * 86_400_000).toISOString().slice(0, 10);

function PeoplePicker({ people, value, onChange }: { people: DashboardPeople; value: PeopleChoice; onChange: (choice: PeopleChoice) => void }) {
    const options = useMemo(() => peopleOptions(people), [people]);
    const picked = options.find((o) => o.key === choiceKey(value)) ?? options[0];
    return (
        <Autocomplete
            size="small"
            disableClearable
            options={options}
            value={picked}
            groupBy={(o) => o.group}
            getOptionLabel={(o) => o.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            onChange={(_e, option) => onChange(option.choice)}
            renderOption={(props, option) => {
                const { key, ...rest } = props as typeof props & { key: React.Key };
                return (
                    <li key={key} {...rest}>
                        <Box sx={{ fontSize: '0.84rem', overflowWrap: 'anywhere' }}>{option.label}</Box>
                    </li>
                );
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    sx={inputSx}
                    slotProps={{
                        ...params.slotProps,
                        input: { ...params.slotProps.input, startAdornment: <PeopleAltOutlinedIcon sx={{ ...adornmentIconSx, ml: 0.5 }} /> },
                        htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Whose records the dashboard shows' },
                    }}
                />
            )}
            sx={{ flex: { xs: '1 1 100%', sm: '0 0 auto' }, width: { sm: 220 }, minWidth: 0 }}
        />
    );
}

/** The picker's entry for "no pick of my own": the open dashboard's default period. */
const DEFAULT = 'default';

function PeriodPicker({ value, defaultPeriod, onChange }: { value: Period | null; defaultPeriod: DefaultPeriodPreset | null; onChange: (period: Period | null) => void }) {
    const pick = (preset: PeriodPreset | typeof DEFAULT) => {
        // All time is what a dashboard without a default period opens on, so picking it there is no pick either.
        if (preset === DEFAULT || (preset === 'all' && !defaultPeriod)) return onChange(null);
        if (preset !== 'custom') return onChange({ preset });
        // Custom dates start on the last 7 days, on the business calendar.
        const today = businessWallClock(new Date())?.slice(0, 10) ?? new Date().toISOString().slice(0, 10);
        onChange({ preset, from: daysBefore(today, 6), to: today });
    };
    // An emptied date input keeps the date it had: a period always has both ends.
    const setDay = (end: 'from' | 'to', day: string) => day && value && onChange({ ...value, [end]: day });
    return (
        <>
            <TextField
                select
                size="small"
                value={value?.preset ?? (defaultPeriod ? DEFAULT : 'all')}
                onChange={(e) => pick(e.target.value as PeriodPreset | typeof DEFAULT)}
                sx={{ ...inputSx, flex: { xs: '1 1 100%', sm: '0 0 auto' }, width: { sm: 220 }, minWidth: 0 }}
                slotProps={{
                    input: {
                        startAdornment: (
                            <InputAdornment position="start" sx={{ mr: 0.5 }}>
                                <CalendarMonthOutlinedIcon sx={adornmentIconSx} />
                            </InputAdornment>
                        ),
                    },
                    htmlInput: { 'aria-label': 'Period the dashboard shows' },
                }}
            >
                {defaultPeriod && (
                    <MenuItem value={DEFAULT} sx={{ fontSize: '0.84rem' }}>
                        Default: {presetLabel(defaultPeriod)}
                    </MenuItem>
                )}
                {PERIOD_OPTIONS.map((option) => (
                    <MenuItem key={option.value} value={option.value} sx={{ fontSize: '0.84rem' }}>
                        {option.label}
                    </MenuItem>
                ))}
            </TextField>
            {value?.preset === 'custom' && (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.75, flex: { xs: '1 1 100%', sm: '0 0 auto' }, minWidth: 0 }}>
                    <TextField type="date" size="small" value={value.from ?? ''} onChange={(e) => setDay('from', e.target.value)} sx={dayInputSx} slotProps={{ htmlInput: { 'aria-label': 'From date' } }} />
                    <Typography sx={hintSx}>to</Typography>
                    <TextField type="date" size="small" value={value.to ?? ''} onChange={(e) => setDay('to', e.target.value)} sx={dayInputSx} slotProps={{ htmlInput: { 'aria-label': 'To date' } }} />
                </Box>
            )}
        </>
    );
}

export function DashboardFilterBar({
    pick,
    people,
    defaultPeriod,
    onChange,
}: {
    /** What the pickers show: the user's pick. */
    pick: DashboardFilterPick;
    /** Who can be picked; undefined while it loads. */
    people: DashboardPeople | undefined;
    /** The period the open dashboard shows while the user picked none; null = all time. */
    defaultPeriod: DefaultPeriodPreset | null;
    onChange: (next: Partial<DashboardFilterPick>) => void;
}) {
    const showPeople = Boolean(people && (people.seesOthers || people.users.length > 0));
    return (
        <Box role="group" aria-label="Dashboard filters" sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap', minWidth: 0, flex: { xs: '1 1 100%', md: '0 1 auto' } }}>
            {showPeople && people && <PeoplePicker people={people} value={pick.people} onChange={(choice) => onChange({ people: choice })} />}
            <PeriodPicker value={pick.period} defaultPeriod={defaultPeriod} onChange={(period) => onChange({ period })} />
        </Box>
    );
}
