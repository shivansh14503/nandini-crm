'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import type { ReportChart as ReportChartType } from '@/types/report.types';
import { CHART_OTHER, CHART_SERIES, compactNumber, hintSx, niceTicks } from './reportUi';

/**
 * A summary report's chart (RPT-02): one value (records or the first total) per first-level group. Bars run sideways
 * for named groups and stand up as columns for periods; a line follows periods; a pie splits a whole into its six
 * largest parts and Other. Marks wear chart tokens, text stays in text tokens, and every mark has a tooltip; the table
 * below the chart holds every figure, so the chart labels only what it must.
 */

export interface ChartPoint {
    key: string;
    label: string;
    value: number;
    /** The value as the table shows it (money, grouping). */
    display: string;
}

const MAX_BARS = 25;
const MAX_COLUMNS = 60;
const MAX_LINE_POINTS = 120;
const PIE_SLICES = 6;
const PLOT_HEIGHT = 200;
const SINGLE = 'var(--mui-palette-primary-main)';

const axisTextSx = { fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 } as const;

function CapNote({ shown, total }: { shown: number; total: number }) {
    if (total <= shown) return null;
    return <Typography sx={hintSx}>The chart shows the first {fmtCount(shown)} of {fmtCount(total)} groups; the table below has them all.</Typography>;
}

function TipBody({ title, value, share }: { title: string; value: string; share?: string }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, py: 0.25 }}>
            <Box sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{title}</Box>
            <Box>
                {value}
                {share ? ` · ${share}` : ''}
            </Box>
        </Box>
    );
}

/** Sideways bars for named groups: label, bar from the zero line, value at the bar's end. */
function HorizontalBars({ points, valueLabel }: { points: ChartPoint[]; valueLabel: string }) {
    const shown = points.slice(0, MAX_BARS);
    const min = Math.min(0, ...shown.map((p) => p.value));
    const max = Math.max(0, ...shown.map((p) => p.value));
    const span = max - min || 1;
    const zero = ((0 - min) / span) * 100;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Box role="list" aria-label={valueLabel} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 38%) minmax(0, 1fr)', sm: 'minmax(0, 30%) minmax(0, 1fr)' }, columnGap: 1.5, rowGap: 0.75 }}>
                {shown.map((p) => {
                    const left = p.value >= 0 ? zero : ((p.value - min) / span) * 100;
                    const width = (Math.abs(p.value) / span) * 100;
                    return (
                        <React.Fragment key={p.key}>
                            <Typography
                                title={p.label}
                                sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-700)', textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', alignSelf: 'center' }}
                            >
                                {p.label}
                            </Typography>
                            <Tooltip placement="top" title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} />}>
                                <ButtonBase
                                    role="listitem"
                                    aria-label={`${p.label}: ${p.display}`}
                                    sx={{ position: 'relative', height: 22, borderRadius: '4px', justifyContent: 'flex-start', '&:hover, &:focus-visible': { backgroundColor: 'var(--mui-palette-background-hover)' } }}
                                >
                                    <Box
                                        sx={{
                                            position: 'absolute',
                                            top: 3,
                                            bottom: 3,
                                            left: `${left}%`,
                                            width: `max(${width}%, ${p.value === 0 ? 0 : 2}px)`,
                                            maxWidth: '100%',
                                            backgroundColor: SINGLE,
                                            borderRadius: p.value >= 0 ? '0 4px 4px 0' : '4px 0 0 4px',
                                        }}
                                    />
                                </ButtonBase>
                            </Tooltip>
                        </React.Fragment>
                    );
                })}
            </Box>
            <Box sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 38%) minmax(0, 1fr)', sm: 'minmax(0, 30%) minmax(0, 1fr)' }, columnGap: 1.5 }}>
                <span />
                <Box sx={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--mui-palette-border-strong)', pt: 0.5 }}>
                    <Typography sx={axisTextSx}>{compactNumber(min)}</Typography>
                    <Typography sx={axisTextSx}>{compactNumber(max)}</Typography>
                </Box>
            </Box>
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

/** Upright columns for periods, in time order, with a scale on the left. */
function Columns({ points, valueLabel }: { points: ChartPoint[]; valueLabel: string }) {
    const shown = points.slice(0, MAX_COLUMNS);
    const ticks = niceTicks(Math.min(...shown.map((p) => p.value)), Math.max(...shown.map((p) => p.value)));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const span = hi - lo || 1;
    const y = (v: number) => ((v - lo) / span) * 100;
    const gap = shown.length > 40 ? 1 : 2;
    const labelEvery = Math.max(1, Math.ceil(shown.length / 8));
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Box sx={{ display: 'flex', gap: 1, minWidth: 0 }}>
                <Box sx={{ position: 'relative', width: 40, flexShrink: 0, height: PLOT_HEIGHT }}>
                    {ticks.map((t) => (
                        <Typography key={t} sx={{ ...axisTextSx, position: 'absolute', right: 0, bottom: `calc(${y(t)}% - 5px)` }}>
                            {compactNumber(t)}
                        </Typography>
                    ))}
                </Box>
                <Box sx={{ position: 'relative', flex: 1, minWidth: 0, height: PLOT_HEIGHT }}>
                    {ticks.map((t) => (
                        <Box
                            key={t}
                            sx={{ position: 'absolute', left: 0, right: 0, bottom: `${y(t)}%`, borderTop: `1px solid ${t === 0 ? 'var(--mui-palette-border-strong)' : 'var(--mui-palette-border-light)'}` }}
                        />
                    ))}
                    <Box role="list" aria-label={valueLabel} sx={{ position: 'absolute', inset: 0, display: 'flex', gap: `${gap}px` }}>
                        {shown.map((p) => {
                            const bottom = y(Math.min(0, p.value));
                            const height = y(Math.max(0, p.value)) - bottom;
                            return (
                                <Tooltip key={p.key} placement="top" title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} />}>
                                    <ButtonBase
                                        role="listitem"
                                        aria-label={`${p.label}: ${p.display}`}
                                        sx={{ position: 'relative', flex: 1, minWidth: 0, height: '100%', borderRadius: '4px 4px 0 0', '&:hover, &:focus-visible': { backgroundColor: 'var(--mui-palette-background-hover)' } }}
                                    >
                                        <Box
                                            sx={{
                                                position: 'absolute',
                                                left: '50%',
                                                transform: 'translateX(-50%)',
                                                width: '100%',
                                                maxWidth: 24,
                                                bottom: `${bottom}%`,
                                                height: `${height}%`,
                                                minHeight: p.value === 0 ? 0 : 2,
                                                backgroundColor: SINGLE,
                                                borderRadius: p.value >= 0 ? '4px 4px 0 0' : '0 0 4px 4px',
                                            }}
                                        />
                                    </ButtonBase>
                                </Tooltip>
                            );
                        })}
                    </Box>
                </Box>
            </Box>
            <Box sx={{ display: 'flex', gap: `${gap}px`, pl: '48px', minWidth: 0 }}>
                {shown.map((p, i) => (
                    <Box key={p.key} sx={{ flex: 1, minWidth: 0, position: 'relative', height: 14 }}>
                        {i % labelEvery === 0 && <Typography sx={{ ...axisTextSx, position: 'absolute', left: 0, whiteSpace: 'nowrap' }}>{p.label}</Typography>}
                    </Box>
                ))}
            </Box>
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

function useWidth<T extends HTMLElement>(): [React.RefObject<T | null>, number] {
    const ref = useRef<T>(null);
    const [width, setWidth] = useState(0);
    useEffect(() => {
        const el = ref.current;
        if (!el || typeof ResizeObserver === 'undefined') return;
        const observer = new ResizeObserver(([entry]) => setWidth(Math.round(entry.contentRect.width)));
        observer.observe(el);
        return () => observer.disconnect();
    }, []);
    return [ref, width];
}

/** A 2px line with a soft wash, markers on hover, a crosshair tooltip and the last value at the end. */
function LineChart({ points, valueLabel }: { points: ChartPoint[]; valueLabel: string }) {
    const shown = points.slice(0, MAX_LINE_POINTS);
    const [ref, width] = useWidth<HTMLDivElement>();
    const [hover, setHover] = useState<number | null>(null);
    const ticks = niceTicks(Math.min(...shown.map((p) => p.value)), Math.max(...shown.map((p) => p.value)));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const left = 44;
    const right = 12;
    const top = 8;
    const bottom = 22;
    const plotW = Math.max(1, width - left - right);
    const plotH = PLOT_HEIGHT - top - bottom;
    const x = (i: number) => left + (shown.length === 1 ? plotW / 2 : (i / (shown.length - 1)) * plotW);
    const y = (v: number) => top + plotH - ((v - lo) / (hi - lo || 1)) * plotH;
    const path = shown.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.value).toFixed(1)}`).join(' ');
    const area = shown.length > 1 ? `${path} L${x(shown.length - 1).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)} L${x(0).toFixed(1)},${y(Math.max(lo, 0)).toFixed(1)} Z` : '';
    const labelEvery = Math.max(1, Math.ceil(shown.length / Math.max(2, Math.floor(plotW / 90))));
    const last = shown.length - 1;
    const pick = (clientX: number, el: Element) => {
        const box = el.getBoundingClientRect();
        const rel = clientX - box.left - left;
        const i = shown.length === 1 ? 0 : Math.round((rel / plotW) * (shown.length - 1));
        setHover(Math.max(0, Math.min(last, i)));
    };
    const active = hover !== null ? shown[hover] : null;

    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Box ref={ref} sx={{ position: 'relative', width: '100%', height: PLOT_HEIGHT }}>
                {width > 0 && (
                    <svg
                        width={width}
                        height={PLOT_HEIGHT}
                        role="img"
                        aria-label={`${valueLabel}, ${shown.length} points`}
                        onPointerMove={(e) => pick(e.clientX, e.currentTarget)}
                        onPointerDown={(e) => pick(e.clientX, e.currentTarget)}
                        onPointerLeave={() => setHover(null)}
                        style={{ display: 'block', touchAction: 'pan-y' }}
                    >
                        {ticks.map((t) => (
                            <g key={t}>
                                <line x1={left} x2={width - right} y1={y(t)} y2={y(t)} stroke={t === 0 ? 'var(--mui-palette-border-strong)' : 'var(--mui-palette-border-light)'} strokeWidth={1} />
                                <text x={left - 6} y={y(t) + 3} textAnchor="end" fontSize={10.5} fill="var(--mui-palette-text-muted)" style={{ fontVariantNumeric: 'tabular-nums' }}>
                                    {compactNumber(t)}
                                </text>
                            </g>
                        ))}
                        {shown.map((p, i) =>
                            // Every few points, and the last one when it isn't crowding the previous label.
                            i % labelEvery === 0 || (i === last && last % labelEvery >= labelEvery / 2) ? (
                                <text key={p.key} x={x(i)} y={PLOT_HEIGHT - 6} textAnchor={i === 0 ? 'start' : i === last ? 'end' : 'middle'} fontSize={10.5} fill="var(--mui-palette-text-muted)">
                                    {p.label}
                                </text>
                            ) : null
                        )}
                        {area && <path d={area} fill={SINGLE} fillOpacity={0.1} />}
                        <path d={path} fill="none" stroke={SINGLE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
                        {active && hover !== null && (
                            <>
                                <line x1={x(hover)} x2={x(hover)} y1={top} y2={top + plotH} stroke="var(--mui-palette-border-strong)" strokeWidth={1} />
                                <circle cx={x(hover)} cy={y(active.value)} r={5} fill={SINGLE} stroke="var(--mui-palette-background-paper)" strokeWidth={2} />
                            </>
                        )}
                        {hover === null && shown.length > 0 && <circle cx={x(last)} cy={y(shown[last].value)} r={4} fill={SINGLE} stroke="var(--mui-palette-background-paper)" strokeWidth={2} />}
                    </svg>
                )}
                {active && hover !== null && (
                    <Box
                        role="status"
                        sx={{
                            position: 'absolute',
                            top: 0,
                            left: Math.min(Math.max(0, x(hover) - 80), Math.max(0, width - 160)),
                            width: 160,
                            pointerEvents: 'none',
                            px: 1,
                            py: 0.75,
                            borderRadius: '8px',
                            fontSize: '0.74rem',
                            color: 'var(--crm-slate-900)',
                            backgroundColor: 'var(--mui-palette-background-paper)',
                            border: '1px solid var(--mui-palette-border-main)',
                            boxShadow: '0 4px 14px -4px rgb(15 23 42 / 0.18)',
                        }}
                    >
                        <TipBody title={active.label} value={`${valueLabel}: ${active.display}`} />
                    </Box>
                )}
            </Box>
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

/** A donut of the six largest parts and Other, with a legend that names each part, its value and share. */
function Donut({ points, valueLabel, formatValue }: { points: ChartPoint[]; valueLabel: string; formatValue: (v: number) => string }) {
    const sorted = [...points].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
    const parts: (ChartPoint & { color: string })[] = sorted.slice(0, PIE_SLICES).map((p, i) => ({ ...p, color: CHART_SERIES[i] }));
    const rest = sorted.slice(PIE_SLICES);
    if (rest.length) {
        const value = rest.reduce((s, p) => s + p.value, 0);
        parts.push({ key: '__other', label: `Other (${fmtCount(rest.length)})`, value, display: formatValue(value), color: CHART_OTHER });
    }
    const total = parts.reduce((s, p) => s + p.value, 0);
    const size = 180;
    const r = 80;
    const inner = 50;
    const c = size / 2;
    // Each part's start angle, clockwise from 12 o'clock.
    const starts = parts.map((_, i) => -Math.PI / 2 + (parts.slice(0, i).reduce((sum, q) => sum + q.value, 0) / (total || 1)) * Math.PI * 2);
    const share = (v: number) => `${((v / total) * 100).toFixed(v / total < 0.1 ? 1 : 0)}%`;
    const arc = (start: number, end: number) => {
        // A small surface gap between slices: each slice gives up a sliver at both ends.
        const pad = parts.length > 1 ? Math.min(0.012, (end - start) / 4) : 0;
        const a0 = start + pad;
        const a1 = end - pad;
        const large = a1 - a0 > Math.PI ? 1 : 0;
        const p = (rad: number, radius: number) => `${(c + radius * Math.cos(rad)).toFixed(2)},${(c + radius * Math.sin(rad)).toFixed(2)}`;
        if (parts.length === 1) return `M${c - r},${c} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0 M${c - inner},${c} a${inner},${inner} 0 1,1 ${2 * inner},0 a${inner},${inner} 0 1,1 ${-2 * inner},0`;
        return `M${p(a0, r)} A${r},${r} 0 ${large},1 ${p(a1, r)} L${p(a1, inner)} A${inner},${inner} 0 ${large},0 ${p(a0, inner)} Z`;
    };
    if (!total) return <Typography sx={hintSx}>Nothing to draw: every group is zero.</Typography>;
    return (
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', gap: { xs: 2, sm: 3 }, minWidth: 0 }}>
            <Box component="svg" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${valueLabel} by share`} sx={{ width: size, height: size, flexShrink: 0 }}>
                {parts.map((p, i) => {
                    const d = arc(starts[i], starts[i] + (p.value / total) * Math.PI * 2);
                    return (
                        <Tooltip key={p.key} title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} share={share(p.value)} />}>
                            <path d={d} fill={p.color} fillRule="evenodd" tabIndex={0} aria-label={`${p.label}: ${p.display}, ${share(p.value)}`} style={{ outline: 'none', cursor: 'default' }} />
                        </Tooltip>
                    );
                })}
            </Box>
            <Box role="list" sx={{ display: 'flex', flexDirection: 'column', gap: 0.75, minWidth: 0, flex: 1, width: { xs: '100%', sm: 'auto' } }}>
                {parts.map((p) => (
                    <Box key={p.key} role="listitem" sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
                        <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: '3px', backgroundColor: p.color, flexShrink: 0 }} />
                        <Typography title={p.label} sx={{ flex: 1, minWidth: 0, fontSize: '0.78rem', color: 'var(--crm-slate-700)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {p.label}
                        </Typography>
                        <Typography sx={{ fontSize: '0.78rem', fontWeight: 700, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>{p.display}</Typography>
                        <Typography sx={{ ...axisTextSx, fontSize: '0.74rem', width: 44, textAlign: 'right' }}>{share(p.value)}</Typography>
                    </Box>
                ))}
            </Box>
        </Box>
    );
}

export interface ReportChartProps {
    chart: ReportChartType;
    points: ChartPoint[];
    /** What the value is ("Records", "Sum of Grand Total"). */
    valueLabel: string;
    /** The first group is a period (columns and lines read along time). */
    byPeriod: boolean;
    /** The value adds up across groups (a count or a sum): a pie needs one. */
    additive: boolean;
    formatValue: (value: number) => string;
}

export function ReportChart({ chart, points, valueLabel, byPeriod, additive, formatValue }: ReportChartProps) {
    useDisplayFormats(); // values follow an admin's number format change
    if (chart === 'none') return null;
    if (points.length === 0) return <Typography sx={hintSx}>No records match, so there is nothing to chart.</Typography>;
    if (chart === 'pie') {
        if (!additive) return <Typography sx={hintSx}>A pie shows parts of a whole, so it needs a record count or a sum. Make a sum the first total, or pick a bar chart.</Typography>;
        if (points.some((p) => p.value < 0)) return <Typography sx={hintSx}>A pie can&apos;t show negative values. Pick a bar chart instead.</Typography>;
        return <Donut points={points} valueLabel={valueLabel} formatValue={formatValue} />;
    }
    if (chart === 'line') return <LineChart points={points} valueLabel={valueLabel} />;
    return byPeriod ? <Columns points={points} valueLabel={valueLabel} /> : <HorizontalBars points={points} valueLabel={valueLabel} />;
}
