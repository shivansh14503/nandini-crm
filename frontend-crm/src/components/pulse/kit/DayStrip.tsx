'use client';

import { Box } from '@mui/material';
import { dash, tint, tnum, type Sx } from '@/components/dashboards/kit/dash';
import type { PulseHours, PulseStretch } from '@/types/pulseScreens.types';
import { clockOf, hourLabels, lengthText, spanText } from './time';

/** A person's day as a strip: when they were active, idle, and in a call, a meeting or on a visit. */

/** Where a moment is along the hours shown, in %. */
export function placeAt(iso: string, { from, to }: PulseHours): number {
    const [start, end] = [Date.parse(from), Date.parse(to)];
    return end > start ? Math.max(0, Math.min(100, (100 * (Date.parse(iso) - start)) / (end - start))) : 0;
}

export const activeFill = dash.accent;
export const busyFill: Sx = { backgroundColor: `color-mix(in srgb, ${dash.accent} 20%, ${dash.card})`, border: `1px solid ${tint(dash.accent, 55)}` };

const ALL: Sx = { position: 'absolute', top: 0, bottom: 0 };
const KIND: Record<PulseStretch['kind'], Sx> = {
    active: { ...ALL, borderRadius: '3px', backgroundColor: activeFill },
    busy: { ...ALL, borderRadius: '3px', boxSizing: 'border-box', ...busyFill },
    idle: { position: 'absolute', top: '50%', height: 3, mt: '-1.5px', borderRadius: '2px', backgroundColor: dash.lineStrong },
};
const NAMES: Record<PulseStretch['kind'], string> = { active: 'Active', busy: 'In a call, a meeting or on a visit', idle: 'Idle' };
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
    height?: number;
    /** How far the line of now runs out of the strip, so the rows' lines meet. */
    bleed?: number;
}

export function DayStrip({ day, hours, activeSeconds, now, idleSince = null, missing = false, height = 14, bleed = 0 }: DayStripProps) {
    const at = (iso: string) => placeAt(iso, hours);
    const first = day.reduce<string | null>((min, one) => (min === null || one.from < min ? one.from : min), null);
    return (
        <Box role="img" aria-label={first ? `Active ${lengthText(activeSeconds)}, since ${clockOf(first)}` : 'Nothing recorded'} sx={{ position: 'relative', height }}>
            {now && <Box data-ink sx={{ position: 'absolute', top: -bleed, bottom: -bleed, width: '1px', backgroundColor: dash.lineStrong }} style={{ left: `${at(now)}%` }} />}
            {missing && now && <Box data-tip="Not signed in today" sx={{ ...ALL, left: 0, boxSizing: 'border-box', border: `1px dashed ${dash.warn}`, borderRadius: '4px' }} style={{ width: `${at(now)}%` }} />}
            {LAYERS.flatMap((kind) =>
                day
                    .filter((one) => one.kind === kind)
                    .map(({ from, to, label }) => {
                        const flagged = kind === 'idle' && idleSince !== null && from >= idleSince;
                        const left = at(from);
                        return (
                            <Box
                                key={`${kind}${from}${label ?? ''}`}
                                data-ink
                                data-tip={`${spanText(from, to)}\n${label ?? NAMES[kind]}`}
                                sx={{ ...KIND[kind], minWidth: '2px', ...(flagged ? { height: 6, mt: '-3px', borderRadius: '3px', backgroundColor: dash.warn } : {}) }}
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

/** What the strips are drawn with. */
export const stripMarks = {
    active: { width: 14, backgroundColor: activeFill },
    busy: { width: 14, boxSizing: 'border-box', ...busyFill },
    idle: { width: 14, height: 3, borderRadius: '2px', backgroundColor: dash.lineStrong },
} as const satisfies Record<PulseStretch['kind'], Sx>;
