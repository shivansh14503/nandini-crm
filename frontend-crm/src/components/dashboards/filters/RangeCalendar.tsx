'use client';

import { useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Box, IconButton } from '@mui/material';
import ChevronLeftIcon from '@mui/icons-material/ChevronLeft';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import { fmtLongDay } from '@/utils/formats';
import { dash, HOVER, tint, tnum, type } from '../kit/dash';
import { monthTitle, shiftDay } from '../kit/numbers';

const monthOf = (day: string) => `${day.slice(0, 7)}-01`;
const moveMonth = (first: string, by: number) => new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5, 7)) - 1 + by, 1)).toISOString().slice(0, 10);
/** Monday = 0. */
const weekday = (day: string) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

export interface RangeCalendarProps {
    /** '' = not picked yet. */
    from: string;
    to: string;
    today: string;
    /** The first and the last day that can be picked; null = any. */
    min?: string | null;
    max: string | null;
    onChange: (from: string, to: string) => void;
}

/**
 * One month to pick a first and a last day from. A day before the first moves the first; until the last is picked, the
 * band follows the pointer or the focus. Arrow keys move by a day or a week, Page Up / Down by a month.
 */
export function RangeCalendar({ from, to, today, min = null, max, onChange }: RangeCalendarProps) {
    const grid = useRef<HTMLDivElement>(null);
    const [month, setMonth] = useState(() => monthOf([to || from || today, max ?? ''].filter(Boolean).sort()[0]));
    const [over, setOver] = useState('');
    const lead = weekday(month);
    // Always six weeks, so the footer under it doesn't jump from month to month.
    const days = Array.from({ length: 42 }, (_, i) => shiftDay(month, i - lead));
    const end = to || (from && over > from ? over : '');
    const inMonth = (day: string) => day.slice(0, 7) === month.slice(0, 7);
    const off = (day: string) => (max !== null && day > max) || (min !== null && day < min);
    /** The day the Tab key lands on: one that can be picked. */
    const first = [to, from, today].find((day) => inMonth(day) && !off(day)) ?? (min !== null && inMonth(min) ? min : month);

    const pick = (day: string) => (!from || to || day < from ? onChange(day, '') : onChange(from, day));
    const move = (event: KeyboardEvent<HTMLElement>) => {
        const day = (event.target as HTMLElement).dataset.day;
        const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7, Home: day ? -weekday(day) : 0, End: day ? 6 - weekday(day) : 0 }[event.key];
        const months = { PageUp: -1, PageDown: 1 }[event.key];
        if (!day || (by === undefined && months === undefined)) return;
        event.preventDefault();
        const next = by !== undefined ? shiftDay(day, by) : moveMonth(monthOf(day), months!).slice(0, 8) + (Number(day.slice(8)) > 28 ? '28' : day.slice(8));
        const to = max && next > max ? max : min && next < min ? min : next;
        flushSync(() => setMonth(monthOf(to)));
        grid.current?.querySelector<HTMLElement>(`[data-day="${to}"]`)?.focus();
    };

    const arrow = { width: 36, height: 36, color: dash.ink2, '&:hover': { backgroundColor: tint(dash.accent, 9), color: dash.accentText } };
    return (
        <Box sx={{ userSelect: 'none', width: '100%', maxWidth: 296 }} onPointerLeave={() => setOver('')}>
            <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', mb: '6px' }}>
                <IconButton aria-label="Previous month" disabled={min !== null && month <= min} onClick={() => setMonth(moveMonth(month, -1))} sx={arrow}>
                    <ChevronLeftIcon sx={{ fontSize: 20 }} />
                </IconButton>
                <Box aria-live="polite" sx={{ ...type.body, fontWeight: 600 }}>
                    {monthTitle(month)}
                </Box>
                <IconButton aria-label="Next month" disabled={max !== null && moveMonth(month, 1) > max} onClick={() => setMonth(moveMonth(month, 1))} sx={arrow}>
                    <ChevronRightIcon sx={{ fontSize: 20 }} />
                </IconButton>
            </Box>
            <Box aria-hidden sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', textAlign: 'center', pb: '4px', fontSize: '0.6875rem', fontWeight: 500, color: dash.muted }}>
                {WEEKDAYS.map((name) => (
                    <span key={name}>{name}</span>
                ))}
            </Box>
            <Box ref={grid} role="group" aria-label={monthTitle(month)} onKeyDown={move} sx={{ display: 'grid', gridTemplateColumns: 'repeat(7, 1fr)', rowGap: '2px' }}>
                {days.map((day, i) => {
                    const start = day === from;
                    const last = !!end && day === end;
                    const inside = !!from && !!end && day > from && day < end;
                    const solid = start || last;
                    const left = inside || (last && !start);
                    const right = inside || (start && !!end && end !== from);
                    return (
                        <Box
                            key={day}
                            sx={{
                                position: 'relative',
                                height: 36,
                                display: 'grid',
                                placeItems: 'center',
                                // The band between the two ends, in halves so it starts and stops under the circles.
                                '&::before, &::after': { content: '""', position: 'absolute', inset: '0 50% 0 0', backgroundColor: tint(dash.accent, 14), display: left ? 'block' : 'none' },
                                '&::after': { inset: '0 0 0 50%', display: right ? 'block' : 'none' },
                                ...(i % 7 === 0 ? { '&::before': { borderRadius: '18px 0 0 18px', display: left ? 'block' : 'none' } } : {}),
                                ...(i % 7 === 6 ? { '&::after': { inset: '0 0 0 50%', borderRadius: '0 18px 18px 0', display: right ? 'block' : 'none' } } : {}),
                            }}
                        >
                            <Box
                                component="button"
                                type="button"
                                data-day={day}
                                disabled={off(day)}
                                tabIndex={day === first ? 0 : -1}
                                aria-pressed={start || day === to}
                                aria-label={fmtLongDay(day)}
                                onClick={() => pick(day)}
                                onPointerEnter={() => setOver(day)}
                                onFocus={() => setOver(day)}
                                sx={{
                                    appearance: 'none',
                                    position: 'relative',
                                    zIndex: 1,
                                    width: 36,
                                    height: 36,
                                    p: 0,
                                    border: 0,
                                    borderRadius: '50%',
                                    font: 'inherit',
                                    fontSize: '0.8125rem',
                                    ...tnum,
                                    fontWeight: solid ? 600 : 400,
                                    cursor: 'pointer',
                                    color: solid ? '#ffffff' : inside || inMonth(day) ? dash.ink : dash.muted,
                                    backgroundColor: solid ? 'var(--crm-fill-blue-600)' : 'transparent',
                                    transition: `background-color ${HOVER}`,
                                    '&:hover': { backgroundColor: solid ? 'var(--crm-fill-blue-700)' : tint(dash.accent, 14) },
                                    '&:disabled': { color: dash.lineStrong, cursor: 'default', backgroundColor: 'transparent' },
                                    '&:focus-visible': { outline: `2px solid ${dash.accent}`, outlineOffset: '1px' },
                                    ...(day === today ? { '&::after': { content: '""', position: 'absolute', bottom: 5, left: 'calc(50% - 2px)', width: 4, height: 4, borderRadius: '50%', backgroundColor: solid ? '#ffffff' : dash.accent } } : {}),
                                }}
                            >
                                {Number(day.slice(8))}
                            </Box>
                        </Box>
                    );
                })}
            </Box>
        </Box>
    );
}
