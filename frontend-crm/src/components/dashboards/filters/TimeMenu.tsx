'use client';

import { useCallback, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import CheckIcon from '@mui/icons-material/Check';
import { Box, Drawer, MenuItem, Popover, TextField, useMediaQuery, useTheme, type PopoverActions } from '@mui/material';
import { inputSx } from '@/components/settings/form-customization/builderUi';
import type { Period, PeriodPreset } from '@/types/dashboard.types';
import { dash, ellipsis, HOVER, plainButton, pressedSx, stillSx, tint, type, type Sx } from '../kit/dash';
import { presetLabel, takesPeriod } from './dashboardFilters';
import { CustomRange } from './PeriodPill';

/** The presets by where they lie. */
const PAST: readonly PeriodPreset[] = ['yesterday', 'last_week', 'last_month', 'last_quarter', 'last_7_days', 'last_30_days', 'last_90_days'];
const NOW: readonly PeriodPreset[] = ['today', 'this_week', 'this_month', 'this_quarter', 'this_year'];
const AHEAD: readonly PeriodPreset[] = ['tomorrow', 'next_week', 'next_month', 'next_quarter', 'next_7_days', 'next_30_days', 'next_90_days'];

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
    /** The side of the anchor it is flush with. */
    align: 'left' | 'right';
    /** Whose time it is. */
    name: string;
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
    /** The most days two dates of one's own can have. */
    most?: number;
    today: string;
    /** The dates of its records the period can go by, and the one it goes by (null: some it keeps by itself); left out where there is only one. */
    dates?: { options: readonly { key: string; label: string }[]; value: string | null; onChange: (key: string) => void };
    onPick: (period: Period) => void;
    onChoose: (key: string) => void;
    onClose: () => void;
}

/** The keyboard starts on what holds now. A popover or a sheet takes the focus itself as it opens; this comes after that. */
const start = (paper: HTMLElement) => paper.querySelector<HTMLElement>('[data-start]')?.focus({ preventScroll: true });

/** The time of one dashlet: as the page, or a period of its own, also one that lies ahead. A popover; a sheet from the bottom on phones. */
export function TimeMenu({ anchor, align, onClose, ...rest }: TimeMenuProps) {
    const phone = useMediaQuery(useTheme().breakpoints.down('sm'));
    const label = `Time of ${rest.name}`;
    const popover = useRef<PopoverActions>(null);
    // The calendar is another size than the presets: it takes its own place at the anchor, all of it in sight.
    const settle = useCallback(() => popover.current?.updatePosition(), []);
    // It is made anew each time it opens, on the presets.
    const body = anchor && <TimeBody {...rest} onTurn={settle} onClose={onClose} />;
    return phone ? (
        <Drawer
            anchor="bottom"
            open={Boolean(anchor)}
            onClose={onClose}
            slotProps={{ transition: { onEntering: start }, paper: { role: 'dialog', 'aria-label': label, sx: { borderRadius: '18px 18px 0 0', px: '14px', pt: '14px', pb: 'calc(12px + env(safe-area-inset-bottom))', maxHeight: '92dvh' } } }}
        >
            {body}
        </Drawer>
    ) : (
        <Popover
            action={popover}
            open={Boolean(anchor)}
            anchorEl={anchor}
            onClose={onClose}
            anchorOrigin={{ vertical: 'bottom', horizontal: align }}
            transformOrigin={{ vertical: 'top', horizontal: align }}
            slotProps={{ transition: { onEntering: start }, paper: { role: 'dialog', 'aria-label': label, sx: { mt: '6px', p: '12px', borderRadius: '16px', boxShadow: dash.shadowPop } } }}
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
    '@media (pointer: coarse)': { minHeight: 40 },
    ...stillSx,
});

const lineSx: Sx = { pt: '10px', borderTop: `1px solid ${dash.line}` };

function TimeBody({ name, value, choices, chosen, ahead, short = false, most, today, dates, onPick, onChoose, onTurn, onClose }: Omit<TimeMenuProps, 'anchor' | 'align'> & { onTurn: () => void }) {
    const id = useId();
    /** The calendar for two dates of one's own; `closed`: it was open, and the keyboard goes on from the row that opened it. */
    const [calendar, setCalendar] = useState<'open' | 'closed' | null>(null);
    useLayoutEffect(() => {
        if (calendar) onTurn();
    }, [calendar, onTurn]);
    const custom = value?.preset === 'custom' && value.from && value.to ? { from: value.from, to: value.to } : null;
    const take = (run: () => void) => {
        run();
        onClose();
    };
    const heading = <Box sx={{ ...type.small, ...ellipsis, fontWeight: 600, px: '10px' }}>{name}</Box>;
    if (calendar === 'open') {
        return (
            <Box sx={{ width: { xs: '100%', sm: 296 }, mx: 'auto' }}>
                {heading}
                <Box component="button" type="button" autoFocus onClick={() => setCalendar('closed')} sx={{ ...rowSx(false), width: 'auto', my: '4px' }}>
                    <ArrowBackIcon sx={{ fontSize: 16, color: dash.muted }} />
                    Periods
                </Box>
                <CustomRange initial={custom} today={today} max={ahead ? null : today} most={most} onApply={(from, to) => take(() => onPick({ preset: 'custom', from, to }))} />
            </Box>
        );
    }
    const periods = (presets: readonly PeriodPreset[]): Row[] =>
        presets
            .filter((preset) => takesPeriod({ short }, { preset }) && !choices.some(({ like }) => like === preset))
            .map((preset) => ({ key: preset, label: presetLabel(preset), on: value?.preset === preset, run: () => take(() => onPick({ preset })) }));
    const without = choices.map(({ key, label, note, like }): Row => ({ key, label, note, on: value ? value.preset === like : key === chosen, run: () => take(() => onChoose(key)) }));
    const [past, now, coming] = [periods(PAST), periods(NOW), ahead ? periods(AHEAD) : []];
    const holds = custom !== null || [...without, ...past, ...now, ...coming].some(({ on }) => on);
    return (
        <Box sx={{ width: { xs: '100%', sm: ahead ? 470 : 330 }, maxWidth: '100%', display: 'grid', gap: '8px' }}>
            {heading}
            <Rows label="Without a time of its own" starts={!holds} rows={without} />
            {/* On a phone what is now and ahead stands beside what is past: Tomorrow is in sight at once. */}
            <Box sx={{ ...lineSx, display: 'grid', gridTemplateColumns: { xs: 'repeat(2, minmax(0, 1fr))', sm: `repeat(${ahead ? 3 : 2}, minmax(0, 1fr))` }, gridTemplateRows: { xs: 'auto 1fr', sm: 'auto' }, gap: '8px' }}>
                <Rows label="Past" headed rows={past} sx={{ gridRow: { xs: '1 / span 2', sm: 'auto' } }} />
                <Rows label="Now" headed rows={now} />
                {ahead && <Rows label="Ahead" headed rows={coming} />}
            </Box>
            <Box sx={{ ...lineSx, display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: '8px' }}>
                <Box component="button" type="button" autoFocus={calendar === 'closed'} data-start={custom !== null || undefined} aria-pressed={custom !== null} onClick={() => setCalendar('open')} sx={{ ...rowSx(custom !== null), width: 'auto', flex: '1 1 130px' }}>
                    Custom range…
                </Box>
                {dates && dates.options.length > 1 && (
                    <TextField
                        select
                        size="small"
                        value={dates.options.some((option) => option.key === dates.value) ? dates.value : ''}
                        onChange={(event) => dates.onChange(event.target.value)}
                        sx={{ ...inputSx, flex: '1 1 190px', minWidth: 0 }}
                        slotProps={{ htmlInput: { 'aria-label': 'The date it goes by', id: `${id}-date` }, select: { displayEmpty: true, renderValue: (key) => `By ${dates.options.find((option) => option.key === key)?.label ?? (dates.value ? 'a date it doesn’t have' : 'dates of its own')}` } }}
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

interface Row {
    key: string;
    label: string;
    note?: string;
    /** It is the one that holds. */
    on: boolean;
    run: () => void;
}

interface RowsProps {
    label: string;
    /** The label stands over them, too. */
    headed?: boolean;
    rows: readonly Row[];
    /** Nothing in the menu holds: the keyboard starts on the first of these. */
    starts?: boolean;
    sx?: Sx;
}

/** A few times of which one can hold, under each other. They are one stop for the Tab key, and the arrow keys move from row to row; a press picks. */
function Rows({ label, headed = false, rows, starts = false, sx }: RowsProps) {
    const held = rows.findIndex(({ on }) => on);
    /** The row the Tab key goes to: the one last in use, to begin with the one that holds. */
    const [stop, setStop] = useState(Math.max(0, held));
    const step = (event: KeyboardEvent<HTMLElement>) => {
        const radios = Array.from(event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]'));
        const at = radios.findIndex((radio) => radio === document.activeElement);
        const to = { ArrowUp: at - 1, ArrowLeft: at - 1, ArrowDown: at + 1, ArrowRight: at + 1, Home: 0, End: radios.length - 1 }[event.key];
        if (at < 0 || to === undefined) return;
        event.preventDefault();
        radios[(to + radios.length) % radios.length].focus();
    };
    return (
        <Box role="radiogroup" aria-label={label} onKeyDown={step} sx={{ display: 'grid', alignContent: 'start', gap: '2px', minWidth: 0, ...sx }}>
            {headed && (
                <Box aria-hidden sx={{ ...type.small, px: '10px', pb: '2px' }}>
                    {label}
                </Box>
            )}
            {rows.map(({ key, label: text, note, on, run }, i) => (
                <Box key={key} component="button" type="button" role="radio" aria-checked={on} data-start={on || (starts && i === 0) || undefined} tabIndex={i === Math.min(stop, rows.length - 1) ? 0 : -1} onFocus={() => setStop(i)} onClick={run} sx={rowSx(on)}>
                    <Box component="span" sx={{ flex: 1 }}>
                        {text}
                    </Box>
                    {note && <Box component="span" sx={{ ...type.small, fontWeight: 400 }}>{note}</Box>}
                    {on && !headed && <CheckIcon aria-hidden sx={{ fontSize: 16 }} />}
                </Box>
            ))}
        </Box>
    );
}
