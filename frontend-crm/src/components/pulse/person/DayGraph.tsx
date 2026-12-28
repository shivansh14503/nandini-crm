'use client';

import { useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { Box, useMediaQuery, useTheme } from '@mui/material';
import { LegendItem, Swatch } from '@/components/dashboards/kit/Card';
import { dash, ellipsis, focusRing, tint, tnum, type, type Sx } from '@/components/dashboards/kit/dash';
import type { PulseHours, PulseMoment, PulsePersonDay } from '@/types/pulseScreens.types';
import { gapsOf, idleSecondsOf, pointAt, seenOf, type DayAs, type DayLine, type DayPoint } from '../kit/dayLine';
import { activeFill, busyFill, gapSx, gapText, HourAxis, idleFill, placeAt, STATE_WORDS, StripLegend } from '../kit/DayStrip';
import { StateMark } from '../kit/marks';
import { PulseCard } from '../kit/PulseCard';
import { RecordName } from '../kit/RecordName';
import { clockOf, lengthText, secondsBetween, spanText } from '../kit/time';
import { placeName } from '../places';
import { didText, MOMENT_LOOK, recordOf } from './momentLook';

/**
 * One day along its hours (CRM-726): in the CRM, in contact with customers, and making changes. Pointing at any spot of it
 * says what was going on then; left alone, today says what is going on now.
 */

const HOUR_MS = 3_600_000;
const NAMES_WIDTH = 148;
const READOUT = { width: 340, height: 78 };
/** How far off a change a pointer may be and still mean it, in pixels. */
const REACH_PX = 5;
/** The arrow keys go this far, Page Up and Down an hour. */
const KEY_MS = 5 * 60_000;

/** The day as a line; who is there now goes on until now, though the last sign of it is up to a minute old. */
function lineOf({ person, rows: [row], open, moments, signedInAs: times, now, asOf }: PulsePersonDay): DayLine {
    const signedInAs = times
        .filter(({ by }) => by.username === person.username)
        // Without a known end it goes on until the last thing they did there.
        .map(({ from, to, active, as, moments: [last] }) => ({ from, to: to ?? (active ? asOf : (last?.at ?? from)), name: as.name }));
    if (!now || (now.state !== 'active' && now.state !== 'idle')) return { stretches: row.stretches, open, moments, signedInAs, hours: row.hours, now: now && asOf };
    const goesOn = <One extends { to: string }>(all: readonly One[], isIt: (one: One) => boolean): One[] => {
        const last = all.reduce((found, one, i) => (isIt(one) && (found < 0 || one.to > all[found].to) ? i : found), -1);
        return all.map((one, i) => (i === last ? { ...one, to: asOf } : one));
    };
    return { stretches: goesOn(row.stretches, ({ kind }) => kind !== 'busy'), open: goesOn(open, () => true), moments, signedInAs, hours: row.hours, now: asOf };
}

export function DayGraph({ data, stale }: { data: PulsePersonDay; stale: boolean }) {
    const phone = useMediaQuery(useTheme().breakpoints.down('md'));
    const [pointed, setPointed] = useState<{ at: number; reach: number } | null>(null);
    const track = useRef<HTMLDivElement>(null);
    const line = lineOf(data);
    const { hours, stretches, moments, signedInAs, now } = line;
    const [start, end] = [Date.parse(hours.from), Date.parse(hours.to)];
    const count = Math.round((end - start) / HOUR_MS);
    const step = phone ? (count <= 14 ? 2 : count <= 18 ? 3 : 4) : count <= 15 ? 1 : 2;

    const point = pointed ? pointAt(line, pointed.at, pointed.reach) : now !== null ? pointAt(line, Date.parse(now), 0) : null;
    const spot = point && placeAt(point.at, hours);
    const range = (from: string, to: string) => ({ left: `${placeAt(from, hours)}%`, width: `calc(${placeAt(to, hours) - placeAt(from, hours)}% - 1px)` });

    const follow = (event: PointerEvent) => {
        const box = track.current?.getBoundingClientRect();
        if (!box?.width) return;
        const scale = (end - start) / box.width;
        setPointed({ at: start + (event.clientX - box.left) * scale, reach: REACH_PX * scale });
    };
    const onKeyDown = (event: KeyboardEvent) => {
        const at = pointed?.at ?? (now === null ? start : Date.parse(now));
        const to = { ArrowLeft: at - KEY_MS, ArrowDown: at - KEY_MS, ArrowRight: at + KEY_MS, ArrowUp: at + KEY_MS, PageUp: at + HOUR_MS, PageDown: at - HOUR_MS, Home: start, End: now === null ? end : Date.parse(now) }[event.key];
        if (event.key === 'Escape') setPointed(null);
        if (to === undefined) return;
        event.preventDefault();
        setPointed({ at: Math.min(end, Math.max(start, to)), reach: KEY_MS / 2 });
    };

    return (
        <PulseCard
            title="The day, hour by hour"
            hint={phone ? 'Tap the graph to see what was going on at that moment.' : 'Point anywhere on the graph to see what was going on at that moment.'}
            stale={stale}
            aside={
                <StripLegend>
                    <LegendItem mark={<Swatch sx={{ width: 3, height: 12, borderRadius: '2px', backgroundColor: dash.ink2 }} />}>A change</LegendItem>
                </StripLegend>
            }
        >
            <DayFigures data={data} line={line} />
            <Box sx={{ position: 'relative', px: { xs: '14px', md: '18px' }, pt: '10px', pb: '12px' }}>
                <Box sx={{ position: 'relative', height: READOUT.height, ml: { md: `${NAMES_WIDTH}px` } }}>
                    {point && spot !== null ? (
                        <Readout
                            point={point}
                            isNow={!pointed}
                            line={line}
                            onLeave={data.now?.state === 'leave'}
                            sx={{ position: 'absolute', top: 0, width: '100%', maxWidth: { sm: READOUT.width }, left: { xs: 0, sm: `clamp(0px, calc(${spot}% - ${READOUT.width / 2}px), calc(100% - ${READOUT.width}px))` } }}
                        />
                    ) : (
                        <Box sx={{ height: '100%', display: 'grid', placeItems: 'center', boxSizing: 'border-box', borderRadius: '12px', border: `1px dashed ${dash.line}`, ...type.label, color: dash.muted, textAlign: 'center' }}>{phone ? 'Tap the graph below' : 'Move the pointer over the graph below'}</Box>
                    )}
                </Box>
                <Box sx={{ position: 'relative', pt: '8px' }}>
                    <Lane name="In the CRM" height={44} hours={hours} step={step}>
                        {gapsOf(stretches, hours, now).map((gap) => (
                            <Box key={gap.from} data-ink sx={gapSx} style={range(gap.from, gap.to)}>
                                <InGap>Not in the CRM</InGap>
                            </Box>
                        ))}
                        {now !== null && now < hours.to && (
                            <Box sx={{ position: 'absolute', top: 0, bottom: 0 }} style={range(now, hours.to)}>
                                <InGap>Still to come</InGap>
                            </Box>
                        )}
                        {signedInAs.map(({ from, to, name }) => (
                            <Box key={from} data-ink sx={namedSpanSx} style={range(from, to)}>
                                <Box component="span" sx={ellipsis}>
                                    As {name}
                                </Box>
                            </Box>
                        ))}
                        {stretches
                            .filter((one) => one.kind !== 'busy')
                            .map(({ from, to, kind }) => (
                                <Box key={from} data-ink sx={{ ...spanSx, backgroundColor: kind === 'idle' ? idleFill : activeFill }} style={range(from, to)} />
                            ))}
                    </Lane>
                    <Lane name="Calls, meetings, emails" height={36} hours={hours} step={step}>
                        {moments
                            .filter((one) => one.kind === 'meeting' || one.kind === 'visit')
                            .map(({ id, at: from, to, record }) => (
                                <Box key={id} data-ink sx={namedSpanSx} style={range(from, to ?? from)}>
                                    <Box component="span" sx={ellipsis}>
                                        {record?.name}
                                    </Box>
                                </Box>
                            ))}
                        {moments
                            .filter((one) => one.kind === 'call' || one.kind === 'email')
                            .map(({ id, kind, at }) => {
                                const { Icon } = MOMENT_LOOK[kind];
                                return <Icon key={id} aria-hidden sx={{ position: 'absolute', top: '50%', fontSize: 17, m: '-8.5px 0 0 -8.5px', color: dash.ink2, borderRadius: '4px', backgroundColor: dash.card }} style={{ left: `${placeAt(at, hours)}%` }} />;
                            })}
                    </Lane>
                    <Lane name="Changes made" height={28} hours={hours} step={step}>
                        {moments
                            .filter((one) => one.kind === 'change')
                            .map(({ id, at }) => (
                                <Box key={id} data-ink sx={{ position: 'absolute', top: 0, bottom: 0, width: 3, ml: '-1.5px', borderRadius: '2px', backgroundColor: dash.ink2 }} style={{ left: `${placeAt(at, hours)}%` }} />
                            ))}
                    </Lane>
                    <Box
                        ref={track}
                        role="slider"
                        tabIndex={0}
                        aria-label="The day: move along it to hear what was going on"
                        aria-valuemin={0}
                        aria-valuemax={count * 60}
                        aria-valuenow={point ? Math.round((Date.parse(point.at) - start) / 60_000) : 0}
                        aria-valuetext={point ? `${clockOf(point.at)}: ${spokenOf(point, line)}` : clockOf(hours.from)}
                        onPointerDown={follow}
                        onPointerMove={follow}
                        // A finger that is lifted leaves too: what it tapped stays until something else is tapped.
                        onPointerLeave={({ pointerType }) => pointerType === 'mouse' && setPointed(null)}
                        onBlur={() => setPointed(null)}
                        onKeyDown={onKeyDown}
                        sx={{ position: 'absolute', top: 0, bottom: 0, right: 0, left: { xs: 0, md: NAMES_WIDTH }, cursor: 'crosshair', touchAction: 'pan-y', borderRadius: '6px', ...focusRing }}
                    >
                        {now !== null && pointed && <Box aria-hidden data-ink sx={{ ...lineSx, borderLeft: `1px dashed ${dash.muted}` }} style={{ left: `${placeAt(now, hours)}%` }} />}
                        {spot !== null && (
                            <Box aria-hidden data-ink sx={{ ...lineSx, borderLeft: `2px solid ${pointed ? dash.ink : dash.accent}` }} style={{ left: `calc(${spot}% - 1px)` }} />
                        )}
                    </Box>
                </Box>
                <Box sx={{ ml: { md: `${NAMES_WIDTH}px` }, mt: '4px', ...type.small, color: dash.ink2 }}>
                    <HourAxis hours={hours} step={step} />
                </Box>
            </Box>
        </PulseCard>
    );
}

const spanSx: Sx = { position: 'absolute', top: 0, bottom: 0, minWidth: '2px', borderRadius: '5px' };
/** One with a name in it, where there is room. */
const namedSpanSx: Sx = { ...spanSx, boxSizing: 'border-box', ...busyFill, display: 'flex', alignItems: 'center', px: '5px', fontSize: '0.72rem', fontWeight: 600, color: dash.ink2 };
const lineSx: Sx = { position: 'absolute', top: 0, bottom: 0, pointerEvents: 'none' };

/** What a stretch without anything is, where there is room to say it. */
const InGap = ({ children }: { children: ReactNode }) => (
    <Box aria-hidden sx={{ position: 'absolute', inset: 0, containerType: 'inline-size', display: 'grid', placeItems: 'center' }}>
        <Box component="span" sx={{ display: 'none', position: 'relative', px: '7px', fontSize: '0.72rem', whiteSpace: 'nowrap', color: dash.muted, backgroundColor: dash.card, '@container (min-width: 112px)': { display: 'block' } }}>
            {children}
        </Box>
    </Box>
);

/** One row of the day, with a faint line at each hour that is named under it. */
function Lane({ name, height, hours, step, children }: { name: string; height: number; hours: PulseHours; step: number; children: ReactNode }) {
    const count = Math.round((Date.parse(hours.to) - Date.parse(hours.from)) / HOUR_MS);
    return (
        <Box sx={{ display: { md: 'grid' }, gridTemplateColumns: `${NAMES_WIDTH}px minmax(0, 1fr)`, alignItems: 'center' }}>
            <Box component="span" sx={{ display: 'block', pt: { xs: '6px', md: 0 }, fontSize: '0.79rem', color: dash.ink2 }}>
                {name}
            </Box>
            <Box sx={{ position: 'relative', height }}>
                {Array.from({ length: Math.floor(count / step) + 1 }, (_, i) => (
                    <Box key={i} aria-hidden sx={{ position: 'absolute', top: 0, bottom: 0, width: '1px', backgroundColor: dash.line }} style={{ left: `${(100 * i * step) / count}%` }} />
                ))}
                <Box sx={{ position: 'absolute', inset: '6px 0' }}>{children}</Box>
            </Box>
        </Box>
    );
}

// ── In words ─────────────────────────────────────────────────────────────────

const HEADS: Record<DayPoint['state'], string> = { active: 'Active', idle: 'Idle', out: 'Not in the CRM', ahead: 'Still to come' };
const BUSY_WORDS: Partial<Record<PulseMoment['kind'], string>> = { call: 'Call', meeting: 'Meeting', visit: 'Visit' };
const placeOf = ({ open }: DayPoint) => (open ? (open.record?.name ? `${open.record.name}, ${placeName(open.module)}` : placeName(open.module)) : null);

/** Since when and for how long: of a record that was open its own time, else the stretch's. */
function whenOf({ state, open, signedInAs, from, to, gap }: DayPoint, { now }: DayLine): string {
    if (state === 'ahead') return '';
    if (state === 'out' && !signedInAs) return gap?.after && gap.before ? `${spanText(from, to)}, ${lengthText(secondsBetween(from, to))}` : '';
    const span = (state === 'out' ? signedInAs : state === 'active' ? open : null) ?? { from, to };
    const length = lengthText(secondsBetween(span.from, span.to));
    return span.to === now ? `since ${clockOf(span.from)}, ${length}` : `${spanText(span.from, span.to)}, ${length}`;
}

const asText = ({ name }: DayAs) => `Signed in as ${name}`;
const outText = ({ gap, signedInAs }: DayPoint, { now }: DayLine) => (signedInAs ? asText(signedInAs) : gap ? gapText(gap, now !== null) : STATE_WORDS.out);

/** All of it in one line, for a screen reader. */
function spokenOf(point: DayPoint, line: DayLine): string {
    const { state, busy, did } = point;
    return [
        state === 'out' ? outText(point, line) : HEADS[state],
        state === 'active' || state === 'idle' ? placeOf(point) : null,
        whenOf(point, line),
        busy && `${BUSY_WORDS[busy.kind]}${busy.record?.name ? `: ${busy.record.name}` : ''}`,
        ...did.map((one) => [didText(one), recordOf(one)?.name].filter(Boolean).join(' ')),
    ]
        .filter(Boolean)
        .join(', ');
}

/** What was going on at the moment pointed at: when, whether they were there, what they had open and what they did. */
function Readout({ point, isNow, line, onLeave, sx }: { point: DayPoint; isNow: boolean; line: DayLine; onLeave: boolean; sx: Sx }) {
    const { state, open, signedInAs, busy, did } = point;
    const there = state === 'active' || state === 'idle';
    const elsewhere = state === 'out' ? signedInAs : null;
    const when = whenOf(point, line);
    const first = busy ?? did[0];
    const about = first && recordOf(first);
    const Icon = first && MOMENT_LOOK[first.kind].Icon;
    const more = did.length - (busy ? 0 : 1);
    return (
        <Box sx={{ boxSizing: 'border-box', height: READOUT.height, px: '12px', py: '8px', borderRadius: '12px', border: `1px solid ${isNow ? tint(dash.accent, 45) : dash.lineStrong}`, backgroundColor: dash.card, boxShadow: dash.shadowCard, fontSize: '0.79rem', lineHeight: 1.45, color: dash.ink2, ...sx }}>
            <Box sx={{ display: 'flex', alignItems: 'center', gap: '8px', minWidth: 0 }}>
                <Box component="span" sx={{ fontSize: '0.9375rem', fontWeight: 700, color: dash.ink, whiteSpace: 'nowrap', ...tnum }}>
                    {isNow ? `Now, ${clockOf(point.at)}` : clockOf(point.at)}
                </Box>
                <StateMark mark={onLeave && isNow ? 'leave' : there ? state : elsewhere ? 'active' : 'offline'} size={11} />
                <Box component="span" sx={{ fontWeight: 600, color: dash.ink, ...ellipsis }}>
                    {elsewhere ? asText(elsewhere) : onLeave && isNow ? 'On leave' : HEADS[state]}
                </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: '5px', minWidth: 0, whiteSpace: 'nowrap', ...tnum }}>
                {there && open?.record?.name && <RecordName record={open.record} />}
                <Box component="span" sx={ellipsis}>
                    {there ? [open && placeName(open.module), when].filter(Boolean).join(' · ') : state === 'out' ? when || outText(point, line) : 'This part of the day is not over yet'}
                </Box>
            </Box>
            {first && Icon ? (
                <Box sx={{ display: 'flex', alignItems: 'center', gap: '5px', minWidth: 0, whiteSpace: 'nowrap' }}>
                    <Icon aria-hidden sx={{ fontSize: 15, flexShrink: 0 }} />
                    <span>{busy ? BUSY_WORDS[busy.kind] : didText(first)}</span>
                    {about && <RecordName record={about} />}
                    {more > 0 && <span>and {more} more</span>}
                </Box>
            ) : (
                <Box sx={{ color: dash.muted, ...ellipsis }}>{state === 'idle' ? 'The CRM was open, but not used' : state === 'out' && when && !elsewhere ? 'Closed, or the computer was asleep' : ''}</Box>
            )}
        </Box>
    );
}

// ── The day in figures ───────────────────────────────────────────────────────

/** How long they were active and idle, and when they came and left. */
function DayFigures({ data: { activeSeconds, now }, line }: { data: PulsePersonDay; line: DayLine }) {
    const seen = seenOf(line.stretches);
    const here = now?.state === 'active' || now?.state === 'idle';
    const { value, usual } = activeSeconds;
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: '10px 32px', px: { xs: '14px', md: '18px' }, pt: '12px' }}>
            <Figure label="Active" value={lengthText(value)} note={usual === null ? '' : `usual ${lengthText(usual)}`} tip={`Time spent using the CRM: clicking, typing or scrolling${usual === null ? '' : `\nUsual: the average of the working days before${now ? ', up to this time of day' : ''}`}`} />
            <Figure label="Idle" value={lengthText(idleSecondsOf(line.stretches))} tip="The CRM was open, but there was no click, typing or scrolling" />
            <Figure label="First seen" value={seen ? clockOf(seen.first) : '–'} tip="The first time the CRM was open on this day" />
            <Figure label="Last seen" value={here ? 'Now' : seen ? clockOf(seen.last) : '–'} tip={here ? 'The CRM is open right now' : 'The last time the CRM was open on this day'} />
        </Box>
    );
}

const Figure = ({ label, value, note = '', tip }: { label: string; value: string; note?: string; tip: string }) => (
    <Box data-tip={tip} sx={{ minWidth: 0 }}>
        <Box sx={type.label}>{label}</Box>
        <Box sx={{ display: 'flex', alignItems: 'baseline', gap: '7px' }}>
            <Box component="span" sx={{ ...type.value, fontSize: { xs: '1.125rem', md: '1.375rem' }, whiteSpace: 'nowrap' }}>
                {value}
            </Box>
            {note && <Box component="span" sx={{ fontSize: '0.75rem', color: dash.ink2, whiteSpace: 'nowrap', ...tnum }}>{note}</Box>}
        </Box>
    </Box>
);
