'use client';

import type { Key } from 'react';
import { Autocomplete, Box, InputAdornment, TextField } from '@mui/material';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import type { DashboardPeople, PeopleChoice } from '@/types/dashboard.types';
import { dash } from '../kit/dash';
import { pillFieldSx } from './pill';

export interface PeopleOption {
    key: string;
    choice: PeopleChoice;
    label: string;
    group: '' | 'One person';
}

export const peopleKey = (choice: PeopleChoice) => (choice.kind === 'user' ? `user:${choice.username.toLowerCase()}` : choice.kind);

/** Whom a page or a dashlet can be narrowed to. */
export const peopleOptions = (people: DashboardPeople): PeopleOption[] => [
    { key: 'everyone', choice: { kind: 'everyone' }, label: 'Everyone', group: '' },
    { key: 'me', choice: { kind: 'me' }, label: 'Me', group: '' },
    ...(people.team > 0 ? [{ key: 'team', choice: { kind: 'team' }, label: `My team (${people.team + 1})`, group: '' } satisfies PeopleOption] : []),
    ...people.users.map((user): PeopleOption => ({ key: peopleKey({ kind: 'user', username: user.username }), choice: { kind: 'user', username: user.username }, label: user.name, group: 'One person' })),
];

/** Picking people changes nothing for someone who only sees their own records. */
export const canPickPeople = (people: DashboardPeople | undefined): people is DashboardPeople => Boolean(people && (people.seesOthers || people.users.length > 0));

/** What a pick is called: `Everyone`, `Me`, `My team (6)`, a name. An admin can set a dashlet of a role to people its viewer couldn't pick. */
export const peopleLabel = (people: DashboardPeople, choice: PeopleChoice) => peopleOptions(people).find((option) => option.key === peopleKey(choice))?.label ?? (choice.kind === 'user' ? 'One person' : 'My team');

/** Whether the viewer may look at somebody's numbers: at their own, and at those of everybody they can pick. */
export const mayLookAt = (username: string, viewer: string | undefined, { users }: DashboardPeople): boolean => [viewer, ...users.map((user) => user.username)].some((open) => open?.toLowerCase() === username.toLowerCase());

/** Whose records a dashboard counts. */
export function PeoplePill({ people, value, onChange }: { people: DashboardPeople; value: PeopleChoice; onChange: (choice: PeopleChoice) => void }) {
    const options = peopleOptions(people);
    return (
        <Autocomplete
            size="small"
            disableClearable
            options={options}
            value={options.find((option) => option.key === peopleKey(value)) ?? options[0]}
            groupBy={(option) => option.group}
            getOptionLabel={(option) => option.label}
            isOptionEqualToValue={(a, b) => a.key === b.key}
            onChange={(_event, option) => onChange(option.choice)}
            renderOption={(props, option) => {
                const { key, ...rest } = props as typeof props & { key: Key };
                return (
                    <li key={key} {...rest}>
                        <Box sx={{ fontSize: '0.8125rem', overflowWrap: 'anywhere' }}>{option.label}</Box>
                    </li>
                );
            }}
            slotProps={{
                popper: { placement: 'bottom-end', style: { width: 'max-content', minWidth: 220, maxWidth: 'calc(100vw - 16px)' } },
                paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } },
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    sx={pillFieldSx}
                    slotProps={{
                        ...params.slotProps,
                        input: {
                            ...params.slotProps.input,
                            startAdornment: (
                                <InputAdornment position="start" sx={{ ml: '6px' }}>
                                    <PeopleAltOutlinedIcon sx={{ fontSize: 17 }} />
                                </InputAdornment>
                            ),
                        },
                        htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'People' },
                    }}
                />
            )}
            sx={{ flex: { xs: '1 1 0', sm: '0 0 auto' }, width: { sm: 186 }, minWidth: 0 }}
        />
    );
}
