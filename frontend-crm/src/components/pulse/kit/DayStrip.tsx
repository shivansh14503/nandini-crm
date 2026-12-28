'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import { LegendItem, Swatch } from '@/components/dashboards/kit/Card';
import { dash, tint, tnum, wash, type Sx } from '@/components/dashboards/kit/dash';
import type { PulseHours, PulseStretch } from '@/types/pulseScreens.types';
import { gapsOf, type DayGap } from './dayLine';
import { clockOf, hourLabels, lengthText, secondsBetween, spanText } from './time';

/** A person's day as a strip: when they were active, idle, in a call, a meeting or on a visit, and not in the CRM. */

/** Where a moment is along the hours shown, in %. */
export function placeAt(iso: string, { from, to }: PulseHours): number {
    const [start, end] = [Date.parse(from), Date.parse(to)];
    return end > start ? Math.max(0, Math.min(100, (100 * (Date.parse(iso) - start)) / (end - start))) : 0;
}

export const activeFill = dash.accent;
/** Paler than active: the CRM was open, but nobody used it. */
export const idleFill = wash(dash.ink2, 26);
export const busyFill: Sx = { backgroundColor: `color-mix(in srgb, ${dash.accent} 20%, ${dash.card})`, border: `1px solid ${tint(dash.accent, 55)}` };

const ALL: Sx = { position: 'absolute', top: 0, bottom: 0 };
const KIND: Record<PulseStretch['kind'], Sx> = {
    active: { ...ALL, borderRadius: '3px', backgroundColor: activeFill },
    busy: { ...ALL, borderRadius: '3px', boxSizing: 'border-box', ...busyFill },
    idle: { ...ALL, borderRadius: '3px', backgroundColor: idleFill },
};
/** What each state means, in a few words. */
export const STATE_WORDS = { active: 'Active: using the CRM', idle: 'Idle: the CRM was open but not used', busy: 'In a call, a meeting or on a visit', out: 'Not in the CRM: closed, or the computer was asleep' } as const;

/** Why there is nothing on a stretch of the day. */
export function gapText({ after, before }: DayGap, running: boolean): string {
    if (!after) return before ? `Not in the CRM yet: came at ${clockOf(before)}` : 'Not in the CRM';
    if (!before) return running ? `Not in the CRM since ${clockOf(after)}` : `Not in the CRM any more: left at ${clockOf(after)}`;
    return STATE_WORDS.out;
}
/** A gap is no hole in the graph: a dotted line runs through it. */
export const gapSx: Sx = { ...ALL, '&::before': { content: '""', position: 'absolute', left: 0, right: 0, top: 'calc(50% - 1px)', borderTop: `2px dotted ${dash.lineStrong}` } };
/** What lies over what: a call over the clicks made during it. */
const LAYERS: readonly PulseStretch['kind'][] = ['idle', 'active', 'busy'];

export interface DayStripProps {
    day: readonly PulseStretch[];
    hours: PulseHours;
    activeSeconds: number;
    /** The moment drawn as a line; null for a day that is over. */
    now: string | null;
    /** Idle since, when that needs attention. */
    idleSince?: string | null;
    /** They were expected and never came. */
    missing?: boolean;
    /** Nobody expects them: nothing is said about the time they weren't there. */
    away?: boolean;
    height?: number;
    /** How far the line of now runs out of the strip, so the rows' lines meet. */
    bleed?: number;
}

export function DayStrip({ day, hours, activeSeconds, now, idleSince = null, missing = false, away = false, height = 14, bleed = 0 }: DayStripProps) {
    const at = (iso: string) => placeAt(iso, hours);
    const first = day.reduce<string | null>((min, one) => (min === null || one.from < min ? one.from : min), null);
    return (
        <Box role="img" aria-label={first ? `Active ${lengthText(activeSeconds)}, since ${clockOf(first)}` : 'Nothing recorded'} sx={{ position: 'relative', height }}>
            {now && <Box data-ink sx={{ position: 'absolute', top: -bleed, bottom: -bleed, width: '1px', backgroundColor: dash.lineStrong }} style={{ left: `${at(now)}%` }} />}
            {missing && now && <Box data-tip="Not signed in today" sx={{ ...ALL, left: 0, boxSizing: 'border-box', border: `1px dashed ${dash.warn}`, borderRadius: '4px' }} style={{ width: `${at(now)}%` }} />}
            {!missing &&
                !away &&
                gapsOf(day, hours, now).map((gap) => (
                    <Box
                        key={`gap${gap.from}`}
                        data-ink
                        data-tip={`${spanText(gap.from, gap.to)}\n${gapText(gap, now !== null)}`}
                        sx={gapSx}
                        style={{ left: `${at(gap.from)}%`, width: `${at(gap.to) - at(gap.from)}%` }}
                    />
                ))}
            {LAYERS.flatMap((kind) =>
                day
                    .filter((one) => one.kind === kind)
                    .map(({ from, to, label }, i) => {
                        const flagged = kind === 'idle' && idleSince !== null && from >= idleSince;
                        const left = at(from);
                        return (
                            <Box
                                key={`${kind}${i}`}
                                data-ink
                                data-tip={`${spanText(from, to)}, ${lengthText(secondsBetween(from, to))}\n${label ?? STATE_WORDS[kind]}`}
                                sx={{ ...KIND[kind], minWidth: '2px', ...(flagged ? { backgroundColor: dash.warn } : {}) }}
                                style={{ left: `${left}%`, width: `calc(${at(to) - left}% - 1px)` }}
                            />
                        );
                    }),
            )}
        </Box>
    );
}

/** The hours over a column of strips. */
export function HourAxis({ hours, step = 2, sx }: { hours: PulseHours; step?: number; sx?: Sx }) {
    const [start, end] = [Date.parse(hours.from), Date.parse(hours.to)];
    const marks: string[] = [];
    for (let at = start; at <= end; at += step * 3_600_000) marks.push(new Date(at).toISOString());
    const labels = hourLabels(marks);
    return (
        <Box aria-hidden sx={{ position: 'relative', height: 18, lineHeight: '18px', whiteSpace: 'nowrap', ...tnum, ...sx }}>
            {marks.map((mark, i) => {
                const left = placeAt(mark, hours);
                return (
                    <Box key={mark} component="span" sx={{ position: 'absolute', transform: left === 0 ? 'none' : left > 97 ? 'translateX(-100%)' : 'translateX(-50%)' }} style={{ left: `${left}%` }}>
                        {labels[i]}
                    </Box>
                );
            })}
        </Box>
    );
}

/** What the colours of a strip stand for. */
export const StripLegend = ({ children }: { children?: ReactNode }) => (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '3px 13px' }}>
        <LegendItem mark={<Swatch sx={{ width: 14, backgroundColor: activeFill }} />}>Active</LegendItem>
        <LegendItem mark={<Swatch sx={{ width: 14, backgroundColor: idleFill }} />}>Idle</LegendItem>
        <LegendItem mark={<Swatch sx={{ width: 14, boxSizing: 'border-box', ...busyFill }} />}>Call, meeting or visit</LegendItem>
        <LegendItem mark={<Box component="span" aria-hidden data-ink sx={{ width: 16, borderTop: `2px dotted ${dash.lineStrong}` }} />}>Not in the CRM</LegendItem>
        {children}
    </Box>
);
