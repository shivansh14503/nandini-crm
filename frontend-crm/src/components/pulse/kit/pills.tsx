'use client';

import type { Key } from 'react';
import PeopleAltOutlinedIcon from '@mui/icons-material/PeopleAltOutlined';
import { Autocomplete, Box, InputAdornment, TextField } from '@mui/material';
import { pillFieldSx, pillSx } from '@/components/dashboards/filters/pill';
import { dash, focusRing, HOVER, stillSx, tint, tnum } from '@/components/dashboards/kit/dash';
import type { PulseTeam } from '@/types/pulseScreens.types';
import { clockOf } from './time';

/** The controls in the header of the Pulse screens. */

const EVERYONE = { username: '', label: 'Everyone' };

/** Whose people a screen shows. Nothing to pick without a manager among them. */
export function TeamPill({ teams, value, onChange }: { teams: readonly PulseTeam[]; value: string | null; onChange: (team: string | null) => void }) {
    if (!teams.length) return null;
    const options = [EVERYONE, ...teams.map(({ username, name, people }) => ({ username, label: `${name}’s team (${people})` }))];
    return (
        <Autocomplete
            size="small"
            disableClearable
            options={options}
            value={options.find((option) => option.username === (value ?? '')) ?? EVERYONE}
            getOptionKey={(option) => option.username}
            isOptionEqualToValue={(a, b) => a.username === b.username}
            onChange={(_event, option) => onChange(option.username || null)}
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
                        htmlInput: { ...params.slotProps.htmlInput, 'aria-label': 'Team' },
                    }}
                />
            )}
            sx={{ flex: { xs: '1 1 0', sm: '0 0 auto' }, width: { sm: 220 }, minWidth: 0 }}
        />
    );
}

export interface PersonChoice {
    username: string;
    name: string;
}

/** One person out of a list, or anybody. */
export function PersonPill({ label, people, value, onChange }: { label: string; people: readonly PersonChoice[]; value: string | null; onChange: (username: string | null) => void }) {
    return (
        <Autocomplete
            size="small"
            options={people}
            value={people.find(({ username }) => username === value) ?? null}
            getOptionLabel={({ name }) => name}
            getOptionKey={({ username }) => username}
            isOptionEqualToValue={(a, b) => a.username === b.username}
            onChange={(_event, person) => onChange(person?.username ?? null)}
            slotProps={{
                popper: { placement: 'bottom-end', style: { width: 'max-content', minWidth: 220, maxWidth: 'calc(100vw - 16px)' } },
                paper: { sx: { mt: '6px', borderRadius: '12px', boxShadow: dash.shadowPop, fontSize: '0.8125rem' } },
            }}
            renderInput={(params) => <TextField {...params} placeholder={label} sx={{ ...pillFieldSx, '& input::placeholder': { color: dash.ink2, opacity: 1 } }} slotProps={{ ...params.slotProps, htmlInput: { ...params.slotProps.htmlInput, 'aria-label': label } }} />}
            sx={{ flex: { xs: '1 1 0', sm: '0 0 auto' }, width: { sm: 200 }, minWidth: 0 }}
        />
    );
}

export interface LivePillProps {
    /** When the numbers were read. */
    asOf: string | undefined;
    failed: boolean;
    reading: boolean;
    everySeconds: number;
    onRefresh: () => void;
}

/** When the numbers were read; a press reads them again. */
export function LivePill({ asOf, failed, reading, everySeconds, onRefresh }: LivePillProps) {
    const text = failed ? 'Not updated' : asOf ? `Updated ${clockOf(asOf)}` : 'Updating…';
    const color = failed ? dash.warn : 'var(--mui-palette-success-main)';
    return (
        <Box
            component="button"
            type="button"
            onClick={onRefresh}
            aria-label={`${text}. Refresh now`}
            data-tip={`${failed && asOf ? `From ${clockOf(asOf)}` : 'Refresh now'}\nReads itself again every ${everySeconds} seconds`}
            sx={{ appearance: 'none', font: 'inherit', cursor: 'pointer', ...pillSx, display: 'inline-flex', alignItems: 'center', gap: '8px', px: '12px', fontWeight: 500, color: failed ? dash.warnText : dash.ink2, whiteSpace: 'nowrap', ...tnum, ...focusRing, ...stillSx }}
        >
            <Box component="span" aria-hidden sx={{ width: 8, height: 8, borderRadius: '50%', flexShrink: 0, backgroundColor: color, boxShadow: `0 0 0 3px ${tint(color, 20)}`, opacity: reading ? 0.35 : 1, transition: `opacity ${HOVER}`, ...stillSx }} />
            {text}
        </Box>
    );
}
