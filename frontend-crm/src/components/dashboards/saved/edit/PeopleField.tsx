'use client';

import { useId } from 'react';
import { Autocomplete, Box, TextField } from '@mui/material';
import { keyedOption } from '@/components/common/keyedOption';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { DashboardPeople, PeopleChoice } from '@/types/dashboard.types';
import { peopleKey, peopleLabel, peopleOptions } from '../../filters/PeoplePill';
import { type } from '../../kit/dash';
import { Field } from './fields';

interface Option {
    key: string;
    label: string;
    group: string;
    /** Null: whoever the page shows. */
    choice: PeopleChoice | null;
}

export interface PeopleFieldProps {
    people: DashboardPeople;
    value: PeopleChoice | null;
    /** Whom the page shows; null = not known yet. */
    page: PeopleChoice | null;
    /** The page has a picker for its people. */
    picked: boolean;
    /** The dashlet is set up for everybody in a role: they don't all see the records of any one person. */
    forRole: boolean;
    onChange: (people: PeopleChoice | null) => void;
}

/** Whose records a dashlet shows: the page's people, or people of its own. */
export function PeopleField({ people, value, page, picked, forRole, onChange }: PeopleFieldProps) {
    const id = useId();
    const everybody: readonly Option[] = peopleOptions(people);
    const asPage: Option = { key: 'page', label: 'Same as the page', group: '', choice: null };
    // A page that is always about the same people says no more than their name.
    const options = picked || !page ? [asPage, ...everybody] : everybody.map((option) => (option.key === peopleKey(page) ? { ...option, choice: null } : option));
    const held = options.find((option) => (value ? option.key === peopleKey(value) : option.choice === null));
    return (
        <Field label="People" id={id}>
            <Autocomplete
                id={id}
                size="small"
                disableClearable
                options={options}
                // Somebody the viewer can't pick (any more) stays, by their username.
                value={held ?? { key: 'gone', label: value?.kind === 'user' ? value.username : 'My team', group: '', choice: value }}
                groupBy={(option) => option.group}
                getOptionLabel={(option) => option.label}
                isOptionEqualToValue={(a, b) => a.key === b.key}
                onChange={(_event, option) => onChange(option.choice)}
                renderOption={(props, option) =>
                    keyedOption(
                        props,
                        option.key,
                        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', alignItems: 'baseline', gap: '8px', fontSize: '0.8125rem' }}>
                            <Box component="span" sx={{ flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
                                {option.label}
                            </Box>
                            {option.key === asPage.key && page && (
                                <Box component="span" sx={type.small}>
                                    {peopleLabel(people, page)}
                                </Box>
                            )}
                        </Box>,
                    )
                }
                renderInput={(params) => <TextField {...params} sx={inputSx} />}
            />
            {forRole && value?.kind === 'user' && (
                <Box role="status" sx={{ ...type.small, mt: '6px' }}>
                    Only they and their managers see it
                </Box>
            )}
        </Field>
    );
}
