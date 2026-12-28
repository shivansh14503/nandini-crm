'use client';

import type { Key } from 'react';
import { Autocomplete, Box, TextField } from '@mui/material';
import { UserAvatar } from '@/components/common/UserAvatar';
import { dash, ellipsis, HOVER, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import type { AwayItem, Deputy } from '@/types/employee360.types';
import { fmtCount } from '@/utils/formats';
import { awayText } from '../words';

/** Whether somebody is there to do a thing on the day it has to be done: today for what is late. */
export const isThere = ({ onLeave, away }: Deputy, { day }: Pick<AwayItem, 'day'>, today: string): boolean => {
    const on = day !== null && day > today ? day : today;
    return !onLeave && !(away && away.from <= on && on <= away.to);
};

/** A person in the shape of a pill, as wide as its column. */
const pillSx: Sx = {
    '& .MuiOutlinedInput-root': { minHeight: 32, borderRadius: '99px', backgroundColor: dash.card, fontSize: '0.8125rem', py: '0 !important', pl: '12px !important', '&:has(.MuiAvatar-root)': { pl: '5px !important' }, pr: '46px !important', gap: '7px', '@media (pointer: coarse)': { minHeight: 44 } },
    '& .MuiOutlinedInput-notchedOutline': { borderColor: dash.lineStrong, transition: `border-color ${HOVER}` },
    '& .MuiOutlinedInput-root:hover .MuiOutlinedInput-notchedOutline': { borderColor: 'var(--crm-blue-300)' },
    '& .MuiOutlinedInput-root.Mui-focused .MuiOutlinedInput-notchedOutline': { borderWidth: 1, borderColor: dash.accent, boxShadow: `0 0 0 3px ${tint(dash.accent, 20)}` },
    '& .MuiAutocomplete-input': { p: '0 !important', minWidth: '0 !important', fontWeight: 500, textOverflow: 'ellipsis' },
    '& .MuiAutocomplete-input::placeholder': { color: dash.ink2, opacity: 1 },
    '& .MuiAutocomplete-endAdornment': { right: '6px !important' },
    '& .MuiAutocomplete-popupIndicator, & .MuiAutocomplete-clearIndicator': { p: 0, width: 20, height: 20, mr: 0, color: dash.muted, '& svg': { fontSize: 18 } },
};

export interface DeputyPickerProps {
    /** What it is for, for screen readers. */
    label: string;
    item: AwayItem;
    /** Those of the team first. */
    deputies: readonly Deputy[];
    today: string;
    value: Deputy | null;
    disabled: boolean;
    onChange: (deputy: Deputy | null) => void;
}

/** Who does one thing meanwhile. Emptied, it stays with its owner. */
export function DeputyPicker({ label, item, deputies, today, value, disabled, onChange }: DeputyPickerProps) {
    const options = deputies.filter(({ modules }) => modules.includes(item.module));
    const grouped = options.some(({ team }) => team) && options.some(({ team }) => !team);
    return (
        <Autocomplete
            size="small"
            disabled={disabled}
            options={options}
            value={value}
            getOptionLabel={({ name }) => name}
            getOptionKey={({ username }) => username}
            isOptionEqualToValue={(a, b) => a.username === b.username}
            getOptionDisabled={(deputy) => !isThere(deputy, item, today)}
            groupBy={grouped ? ({ team }) => (team ? 'Same team' : 'Others') : undefined}
            onChange={(_event, deputy) => onChange(deputy)}
            renderOption={(props, deputy) => {
                const { key, ...rest } = props as typeof props & { key: Key };
                const { name, photoUrl, open, onLeave, away } = deputy;
                return (
                    <Box component="li" key={key} {...rest} sx={{ gap: '10px', minHeight: 40, fontSize: '0.8125rem' }}>
                        <UserAvatar name={name} photoUrl={photoUrl} size={24} />
                        <Box component="span" sx={{ flex: 1, ...ellipsis }}>
                            {name}
                        </Box>
                        <Box component="span" sx={{ ...type.small, color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>
                            {isThere(deputy, item, today) ? `${fmtCount(open)} open` : onLeave || !away ? 'On leave' : `Away ${awayText(away)}`}
                        </Box>
                    </Box>
                );
            }}
            slotProps={{
                popper: { placement: 'bottom-end', style: { width: 300, maxWidth: 'calc(100vw - 16px)' } },
                paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop } },
            }}
            renderInput={(params) => (
                <TextField
                    {...params}
                    placeholder="Choose a person"
                    sx={pillSx}
                    slotProps={{
                        ...params.slotProps,
                        input: { ...params.slotProps.input, startAdornment: value && <UserAvatar name={value.name} photoUrl={value.photoUrl} size={22} /> },
                        htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label },
                    }}
                />
            )}
        />
    );
}
