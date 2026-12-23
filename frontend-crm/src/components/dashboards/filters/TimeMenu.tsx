'use client';

import { useId, useState } from 'react';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckIcon from '@mui/icons-material/Check';
import { Box, Drawer, MenuItem, Popover, TextField, useMediaQuery, useTheme } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { Period, PeriodPreset } from '@/types/dashboard.types';
import { dash, HOVER, plainButton, pressedSx, stillSx, tint, type, type Sx } from '../kit/dash';
import { presetLabel } from './dashboardFilters';
import { CustomRange } from './PeriodPill';

/** The presets by where they lie: behind, now and ahead. */
const BEHIND: readonly PeriodPreset[] = ['yesterday', 'last_week', 'last_month', 'last_quarter', 'last_7_days', 'last_30_days', 'last_90_days'];
const NOW: readonly PeriodPreset[] = ['today', 'this_week', 'this_month', 'this_quarter', 'this_year'];
const AHEAD: readonly PeriodPreset[] = ['tomorrow', 'next_week', 'next_month', 'next_quarter', 'next_7_days', 'next_30_days', 'next_90_days'];
/** What a list of days doesn't stretch over. */
const LONG: ReadonlySet<PeriodPreset> = new Set(['last_quarter', 'last_90_days', 'this_quarter', 'this_year', 'next_quarter', 'next_90_days']);

/** What can be picked for a dashlet besides a period of its own. */
export interface TimeChoice {
    key: string;
    label: string;
    /** What it stands for right now, at the end of its row. */
    note?: string;
    /** The period it is another word for: that one isn't offered a second time. */
    like?: PeriodPreset;
}

export interface TimeMenuProps {
    /** Where it opens; null = closed. */
    anchor: HTMLElement | null;
    /** The dashlet's own period; null = one of `choices`. */
    value: Period | null;
    /** What it goes by without one: the page's period, every date… */
    choices: readonly TimeChoice[];
    /** The one of them that holds while it has no period of its own. */
    chosen: string;
    /** Days ahead can be picked: what is planned. Figures of what happened have none. */
    ahead: boolean;
    /** It lists the days themselves: quarters and years are left out. */
    short?: boolean;
    today: string;
    /** The dates of its records the period can go by, and the one it goes by; left out where there is only one. */
    dates?: { options: readonly { key: string; label: string }[]; value: string | null; onChange: (key: string) => void };
    onPick: (period: Period) => void;
    onChoose: (key: string) => void;
    onClose: () => void;
}

/** The time of one dashlet: as the page, or a period of its own, also one that lies ahead. A popover; a sheet from the bottom on phones. */
export function TimeMenu({ anchor, onClose, ...rest }: TimeMenuProps) {
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    // It is made anew each time it opens, on the presets.
    const body = anchor && <TimeBody {...rest} onClose={onClose} />;
    return phone ? (
        <Drawer anchor="bottom" open={Boolean(anchor)} onClose={onClose} slotProps={{ paper: { role: 'dialog', 'aria-label': 'Time', sx: { borderRadius: '18px 18px 0 0', px: '14px', pt: '16px', pb: 'calc(14px + env(safe-area-inset-bottom))', maxHeight: '90dvh' } } }}>
            {body}
        </Drawer>
    ) : (
        <Popover
            open={Boolean(anchor)}
            anchorEl={anchor}
            onClose={onClose}
            anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            transformOrigin={{ vertical: 'top', horizontal: 'left' }}
            slotProps={{ paper: { role: 'dialog', 'aria-label': 'Time', sx: { mt: '6px', p: '12px', borderRadius: '16px', boxShadow: dash.shadowPop } } }}
        >
            {body}
        </Popover>
    );
}

const rowSx = (on: boolean): Sx => ({
    ...plainButton,
    display: 'flex',
    alignItems: 'center',
    gap: '8px',
    width: '100%',
    minHeight: 34,
    px: '10px',
    borderRadius: '9px',
    ...type.label,
    fontWeight: on ? 600 : 500,
    color: on ? dash.accentText : dash.ink,
    transition: `background-color ${HOVER}`,
    ...(on ? pressedSx() : { '&:hover': { backgroundColor: tint(dash.accent, 7) } }),
    '@media (pointer: coarse)': { minHeight: 42 },
    ...stillSx,
});

function TimeBody({ value, choices, chosen, ahead, short = false, today, dates, onPick, onChoose, onClose }: Omit<TimeMenuProps, 'anchor'>) {
    const id = useId();
    const [picking, setPicking] = useState(false);
    const custom = value?.preset === 'custom' && value.from && value.to ? { from: value.from, to: value.to } : null;
    const take = (run: () => void) => {
        run();
        onClose();
    };
    if (picking) {
        return (
            <Box sx={{ width: { xs: '100%', sm: 296 }, mx: 'auto' }}>
                <Box component="button" type="button" autoFocus onClick={() => setPicking(false)} sx={{ ...rowSx(false), width: 'auto', mb: '6px' }}>
                    <ArrowBackIcon sx={{ fontSize: 16, color: dash.muted }} />
                    Periods
                </Box>
                <CustomRange initial={custom} today={today} max={ahead ? null : today} onApply={(from, to) => take(() => onPick({ preset: 'custom', from, to }))} />
            </Box>
        );
    }
    const groups = [
        { label: 'Behind', presets: BEHIND },
        { label: 'Now', presets: NOW },
        ...(ahead ? [{ label: 'Ahead', presets: AHEAD }] : []),
    ].map((group) => ({ ...group, presets: group.presets.filter((preset) => !(short && LONG.has(preset)) && !choices.some(({ like }) => like === preset)) }));
    return (
        <Box sx={{ width: { xs: '100%', sm: ahead ? 470 : 330 }, maxWidth: '100%', display: 'grid', gap: '10px' }}>
            <Box role="radiogroup" aria-label="Without a time of its own" sx={{ display: 'grid', gap: '2px' }}>
                {choices.map(({ key, label, note }) => {
                    const on = !value && key === chosen;
                    return (
                        <Box key={key} component="button" type="button" role="radio" aria-checked={on} onClick={() => take(() => onChoose(key))} sx={rowSx(on)}>
                            <Box component="span" sx={{ flex: 1 }}>
                                {label}
                            </Box>
                            {note && <Box component="span" sx={{ ...type.small, fontWeight: 400 }}>{note}</Box>}
                            {on && <CheckIcon aria-hidden sx={{ fontSize: 16 }} />}
                        </Box>
                    );
                })}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))`, gap: '8px', pt: '10px', borderTop: `1px solid ${dash.line}`, '@media (max-width: 419px)': { gridTemplateColumns: 'repeat(2, minmax(0, 1fr))' } }}>
                {groups.map(({ label, presets }) => (
                    <Box key={label} role="radiogroup" aria-label={label} sx={{ display: 'grid', alignContent: 'start', gap: '2px', minWidth: 0 }}>
                        <Box aria-hidden sx={{ ...type.small, px: '10px', pb: '2px' }}>
                            {label}
                        </Box>
                        {presets.map((preset) => {
                            const on = value?.preset === preset;
                            return (
                                <Box key={preset} component="button" type="button" role="radio" aria-checked={on} onClick={() => take(() => onPick({ preset }))} sx={rowSx(on)}>
                                    {presetLabel(preset)}
                                </Box>
                            );
                        })}
                    </Box>
                ))}
            </Box>
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px', pt: '10px', borderTop: `1px solid ${dash.line}` }}>
                <Box component="button" type="button" onClick={() => setPicking(true)} sx={{ ...rowSx(Boolean(custom)), width: 'auto', flex: '1 1 130px' }}>
                    Custom range…
                </Box>
                {dates && dates.options.length > 1 && (
                    <TextField
                        select
                        size="small"
                        value={dates.options.some((option) => option.key === dates.value) ? dates.value : ''}
                        onChange={(event) => dates.onChange(event.target.value)}
                        sx={{ ...inputSx, flex: '1 1 190px', minWidth: 0 }}
                        slotProps={{ htmlInput: { 'aria-label': 'The date it goes by', id: `${id}-date` }, select: { displayEmpty: true, renderValue: (key) => `By ${dates.options.find((option) => option.key === key)?.label ?? 'its usual date'}` } }}
                    >
                        {dates.options.map((option) => (
                            <MenuItem key={option.key} value={option.key} sx={{ fontSize: '0.8125rem' }}>
                                {option.label}
                            </MenuItem>
                        ))}
                    </TextField>
                )}
            </Box>
        </Box>
    );
}
