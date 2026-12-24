'use client';

import { useState, type ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import CallOutlinedIcon from '@mui/icons-material/CallOutlined';
import MailOutlinedIcon from '@mui/icons-material/MailOutlined';
import { Box } from '@mui/material';
import { LegendItem, Swatch } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, focusRing, HOVER, plainButton, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import { plural } from '@/components/dashboards/kit/numbers';
import type { PulseMoment, PulsePersonDay } from '@/types/pulseScreens.types';
import { busyFill, HourAxis, placeAt, stripMarks } from '../kit/DayStrip';
import { PulseCard } from '../kit/PulseCard';
import { lengthText, secondsBetween, spanText } from '../kit/time';

/** The day along its hours: in the CRM, in contact with customers, and making changes. */

const HOUR_MS = 3_600_000;
const NAMES_WIDTH = 148;

type Day = Pick<PulsePersonDay, 'asOf' | 'hours' | 'stretches' | 'moments' | 'activeSeconds'>;

interface HourSlice {
    from: string;
    to: string;
    activeSeconds: number;
    /** What happened in it: `45 min meeting · 2 calls · 3 changes`. */
    text: string;
}

const COUNTS = [
    ['visit', 'visit', 'visits'],
    ['meeting', 'meeting', 'meetings'],
    ['call', 'call', 'calls'],
    ['email', 'email', 'emails'],
    ['change', 'change', 'changes'],
] as const satisfies readonly (readonly [PulseMoment['kind'], string, string])[];

/** The day hour by hour. */
function hourSlices({ hours, stretches, moments }: Day): HourSlice[] {
    const slices: HourSlice[] = [];
    for (let at = Date.parse(hours.from); at < Date.parse(hours.to); at += HOUR_MS) {
        const from = new Date(at).toISOString();
        const to = new Date(at + HOUR_MS).toISOString();
        const activeSeconds = stretches.reduce((sum, one) => (one.kind === 'active' && one.from < to && one.to > from ? sum + secondsBetween(one.from > from ? one.from : from, one.to < to ? one.to : to) : sum), 0);
        // A meeting is in every hour it goes on.
        const inHour = moments.filter((one) => one.at < to && (one.at >= from || (one.to !== null && one.to > from)));
        const text = COUNTS.flatMap(([kind, one, many]) => {
            const count = inHour.filter((moment) => moment.kind === kind).length;
            return count ? [plural(count, one, many)] : [];
        }).join(' · ');
        slices.push({ from, to, activeSeconds, text });
    }
    return slices;
}

const ICONS: Partial<Record<PulseMoment['kind'], SvgIconComponent>> = { call: CallOutlinedIcon, email: MailOutlinedIcon };
const spanSx: Sx = { position: 'absolute', top: 0, bottom: 0, minWidth: '2px', borderRadius: '5px' };

export function DayTimeline({ data, stale }: { data: Day; stale: boolean }) {
    const { hours, stretches, moments, activeSeconds, asOf } = data;
    const [shown, setShown] = useState<number | null>(null);
    const slices = hourSlices(data);
    const slice = shown === null ? undefined : slices[shown];
    const width = 100 / slices.length;
    const at = (iso: string) => placeAt(iso, hours);
    const range = (from: string, to: string) => ({ left: `${at(from)}%`, width: `calc(${at(to) - at(from)}% - 1px)` });
    const met = moments.filter((one) => one.kind === 'meeting' || one.kind === 'visit');

    return (
        <PulseCard
            title="The day"
            stale={stale}
            aside={
                <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '3px 13px' }}>
                    <LegendItem mark={<Swatch sx={stripMarks.active} />}>Active</LegendItem>
                    <LegendItem mark={<Swatch sx={stripMarks.busy} />}>Meeting or visit</LegendItem>
                    <LegendItem mark={<Swatch sx={stripMarks.idle} />}>Idle</LegendItem>
                    <LegendItem mark={<Swatch sx={{ width: 3, height: 12, borderRadius: '2px', backgroundColor: dash.ink2 }} />}>Change</LegendItem>
                </Box>
            }
        >
            <Box aria-live="polite" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'flex-end', gap: '4px 16px', px: { xs: '14px', md: '18px' }, pt: '12px' }}>
                <Box sx={{ minWidth: NAMES_WIDTH }}>
                    <Box sx={type.label}>{slice ? spanText(slice.from, slice.to) : 'Active time'}</Box>
                    <Box sx={{ ...type.value, fontSize: { xs: '1.5rem', md: '1.75rem' } }}>{slice ? (slice.from > asOf ? 'Not yet' : lengthText(slice.activeSeconds)) : lengthText(activeSeconds.value)}</Box>
                </Box>
                <Box sx={{ flex: '1 1 140px', minHeight: 20, pb: '5px', ...type.label, ...tnum }}>{slice ? slice.text : activeSeconds.usual === null ? '' : `usual ${lengthText(activeSeconds.usual)}`}</Box>
            </Box>
            <Box sx={{ px: { xs: '14px', md: '18px' }, pt: '6px', pb: '12px' }}>
                <Box onPointerLeave={() => setShown(null)} sx={{ position: 'relative' }}>
                    <Lane name="In the CRM" height={40} slices={slices.length}>
                        {stretches
                            .filter((one) => one.kind === 'idle')
                            .map(({ from, to }) => (
                                <Box key={from} data-ink sx={{ position: 'absolute', top: '50%', height: 4, mt: '-2px', borderRadius: '2px', backgroundColor: dash.lineStrong }} style={range(from, to)} />
                            ))}
                        {stretches
                            .filter((one) => one.kind === 'active')
                            .map(({ from, to }) => (
                                <Box key={from} data-ink sx={{ ...spanSx, backgroundColor: dash.accent }} style={range(from, to)} />
                            ))}
                    </Lane>
                    <Lane name="Calls, meetings, emails" height={36} slices={slices.length}>
                        {met.map(({ id, at: from, to, record }) => (
                            <Box key={id} data-ink sx={{ ...spanSx, boxSizing: 'border-box', ...busyFill, display: 'flex', alignItems: 'center', px: '5px', fontSize: '0.72rem', fontWeight: 600, color: dash.ink2 }} style={range(from, to ?? from)}>
                                <Box component="span" sx={ellipsis}>
                                    {record?.name}
                                </Box>
                            </Box>
                        ))}
                        {moments.map(({ id, kind, at: moment }) => {
                            const Icon = ICONS[kind];
                            return Icon && <Icon key={id} aria-hidden sx={{ position: 'absolute', top: '50%', fontSize: 17, m: '-8.5px 0 0 -8.5px', color: dash.ink2, borderRadius: '4px', backgroundColor: dash.card }} style={{ left: `${at(moment)}%` }} />;
                        })}
                    </Lane>
                    <Lane name="Changes" height={28} slices={slices.length}>
                        {moments
                            .filter((one) => one.kind === 'change')
                            .map(({ id, at: moment }) => (
                                <Box key={id} data-ink sx={{ position: 'absolute', top: 0, bottom: 0, width: 3, borderRadius: '2px', backgroundColor: dash.ink2 }} style={{ left: `${at(moment)}%` }} />
                            ))}
                    </Lane>
                    <Box sx={{ position: 'absolute', top: 0, bottom: 0, right: 0, left: { xs: 0, md: NAMES_WIDTH } }}>
                        {slices.map(({ from, to, activeSeconds: seconds, text }, i) => (
                            <Box
                                key={from}
                                component="button"
                                type="button"
                                aria-label={[`${spanText(from, to)}: active ${lengthText(seconds)}`, text].filter(Boolean).join(', ')}
                                onPointerEnter={() => setShown(i)}
                                onFocus={() => setShown(i)}
                                onBlur={() => setShown(null)}
                                onClick={() => setShown(i)}
                                sx={{ ...plainButton, position: 'absolute', top: 0, bottom: 0, borderRadius: '6px', transition: `background-color ${HOVER}`, backgroundColor: shown === i ? tint(dash.accent, 10) : 'transparent', ...focusRing }}
                                style={{ left: `${i * width}%`, width: `${width}%` }}
                            />
                        ))}
                    </Box>
                </Box>
                <Box sx={{ ml: { md: `${NAMES_WIDTH}px` }, mt: '4px', ...type.small, color: dash.ink2 }}>
                    <HourAxis hours={hours} />
                </Box>
            </Box>
        </PulseCard>
    );
}

/** One row of the day, with a faint line every two hours. */
function Lane({ name, height, slices, children }: { name: string; height: number; slices: number; children: ReactNode }) {
    return (
        <Box sx={{ display: { md: 'grid' }, gridTemplateColumns: `${NAMES_WIDTH}px minmax(0, 1fr)`, alignItems: 'center' }}>
            <Box component="span" sx={{ display: 'block', pt: { xs: '6px', md: 0 }, fontSize: '0.79rem', color: dash.ink2 }}>
                {name}
            </Box>
            <Box sx={{ position: 'relative', height }}>
                {Array.from({ length: Math.floor(slices / 2) + 1 }, (_, i) => (
                    <Box key={i} aria-hidden sx={{ position: 'absolute', top: 0, bottom: 0, width: '1px', backgroundColor: dash.line }} style={{ left: `${(200 * i) / slices}%` }} />
                ))}
                <Box sx={{ position: 'absolute', inset: '6px 0' }}>{children}</Box>
            </Box>
        </Box>
    );
}
