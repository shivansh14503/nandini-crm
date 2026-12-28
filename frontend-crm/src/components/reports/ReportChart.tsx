'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Box, ButtonBase, Tooltip, Typography } from '@mui/material';
import { CountUp } from '@/components/common/motion/CountUp';
import { chartMotionSx, useMotion } from '@/components/common/motion/motion';
import { fmtCount, useDisplayFormats } from '@/utils/formats';
import type { ReportChart as ReportChartType } from '@/types/report.types';
import { MAX_CHART_SERIES, OTHER_SERIES_KEY, type StackedSeries } from './reportChartRules';
import { CHART_OTHER, CHART_SERIES, compactNumber, hintSx, niceTicks } from './reportUi';

/**
 * A report's chart (RPT-02, chart types RPT-07): one value (records or the first total) per first-level group, drawn
 * as sideways bars, upright columns (stacked by a second grouping), a line or an area, a pie or a donut of the six
 * largest parts and Other, a funnel, or one figure. Marks wear chart tokens, text stays in text tokens, and every
 * mark has a tooltip; the table holds every figure, so the chart labels only what it must. With `onSelect` a mark
 * opens the records behind it. Marks carry `data-mark` (bar, column, line, area, slice): on a page that moves (the
 * dashboard, a report's page; `MotionContext`) they draw in and glide to new sizes (`chartMotionSx`) and a Number
 * counts up, and they stay still under reduced motion.
 */

export interface ChartPoint {
    key: string;
    label: string;
    value: number;
    /** The value as the table shows it (money, grouping). */
    display: string;
}

/** Opens the records behind a mark; a stacked column's part comes with its series. */
export type ChartSelect = (point: ChartPoint, series?: { key: string; label: string }) => void;

const MAX_BARS = 25;
const MAX_COLUMNS = 60;
const MAX_LINE_POINTS = 120;
const PLOT_HEIGHT = 200;
const OPEN_HINT = 'Click to see the records';
const SINGLE = 'var(--mui-palette-primary-main)';

const axisTextSx = { fontSize: '0.68rem', color: 'var(--mui-palette-text-muted)', fontVariantNumeric: 'tabular-nums', lineHeight: 1 } as const;

function CapNote({ shown, total }: { shown: number; total: number }) {
    if (total <= shown) return null;
    return <Typography sx={hintSx}>The chart shows the first {fmtCount(shown)} of {fmtCount(total)} groups; the table below has them all.</Typography>;
}

function TipBody({ title, value, share, hint }: { title: string; value: string; share?: string; hint?: boolean }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, py: 0.25 }}>
            <Box sx={{ fontWeight: 700, overflowWrap: 'anywhere' }}>{title}</Box>
            <Box>
                {value}
                {share ? ` · ${share}` : ''}
            </Box>
            {hint && <Box sx={{ opacity: 0.8 }}>{OPEN_HINT}</Box>}
        </Box>
    );
}

/** A mark's button: it opens its records when the chart can, and is only a tooltip's anchor otherwise. */
const markSx = (clickable: boolean) => ({ cursor: clickable ? 'pointer' : 'default', '&:hover, &:focus-visible': { backgroundColor: 'var(--mui-palette-background-hover)' } }) as const;

/** Sideways bars for named groups: label, bar from the zero line, value at the bar's end. */
function HorizontalBars({ points, valueLabel, onSelect }: { points: ChartPoint[]; valueLabel: string; onSelect?: ChartSelect }) {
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
                            <Tooltip placement="top" title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} hint={Boolean(onSelect)} />}>
                                <ButtonBase
                                    role="listitem"
                                    aria-label={`${p.label}: ${p.display}`}
                                    onClick={onSelect ? () => onSelect(p) : undefined}
                                    sx={{ position: 'relative', height: 22, borderRadius: '4px', justifyContent: 'flex-start', ...markSx(Boolean(onSelect)) }}
                                >
                                    <Box
                                        data-mark="bar"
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

/** The names under upright columns: as many as fit, each starting under its column. */
function ColumnLabels({ points, gap }: { points: ChartPoint[]; gap: number }) {
    const labelEvery = Math.max(1, Math.ceil(points.length / 8));
    return (
        <Box sx={{ display: 'flex', gap: `${gap}px`, pl: '48px', minWidth: 0 }}>
            {points.map((p, i) => (
                <Box key={p.key} sx={{ flex: 1, minWidth: 0, position: 'relative', height: 14 }}>
                    {i % labelEvery === 0 && (
                        <Typography
                            title={p.label}
                            sx={{
                                ...axisTextSx,
                                position: 'absolute',
                                left: 0,
                                whiteSpace: 'nowrap',
                                overflow: 'hidden',
                                textOverflow: 'ellipsis',
                                // Every column named: each name sits under its column. Otherwise a name starts under its column and runs over the unnamed ones.
                                ...(labelEvery === 1 ? { right: 0, textAlign: 'center' } : { maxWidth: `calc(${labelEvery * 100}% + ${(labelEvery - 1) * gap}px)` }),
                            }}
                        >
                            {p.label}
                        </Typography>
                    )}
                </Box>
            ))}
        </Box>
    );
}

/** The scale on the left of upright columns and its grid lines behind them. */
function ColumnFrame({ ticks, y, children }: { ticks: number[]; y: (v: number) => number; children: React.ReactNode }) {
    return (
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
                {children}
            </Box>
        </Box>
    );
}

/** Upright columns from the zero line, in the report's order, with a scale on the left. */
function Columns({ points, valueLabel, onSelect }: { points: ChartPoint[]; valueLabel: string; onSelect?: ChartSelect }) {
    const shown = points.slice(0, MAX_COLUMNS);
    const ticks = niceTicks(Math.min(...shown.map((p) => p.value)), Math.max(...shown.map((p) => p.value)));
    const lo = ticks[0];
    const hi = ticks[ticks.length - 1];
    const span = hi - lo || 1;
    const y = (v: number) => ((v - lo) / span) * 100;
    const gap = shown.length > 40 ? 1 : 2;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <ColumnFrame ticks={ticks} y={y}>
                <Box role="list" aria-label={valueLabel} sx={{ position: 'absolute', inset: 0, display: 'flex', gap: `${gap}px` }}>
                    {shown.map((p) => {
                        const bottom = y(Math.min(0, p.value));
                        const height = y(Math.max(0, p.value)) - bottom;
                        return (
                            <Tooltip key={p.key} placement="top" title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} hint={Boolean(onSelect)} />}>
                                <ButtonBase
                                    role="listitem"
                                    aria-label={`${p.label}: ${p.display}`}
                                    onClick={onSelect ? () => onSelect(p) : undefined}
                                    sx={{ position: 'relative', flex: 1, minWidth: 0, height: '100%', borderRadius: '4px 4px 0 0', ...markSx(Boolean(onSelect)) }}
                                >
                                    <Box
                                        data-mark="column"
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
            </ColumnFrame>
            <ColumnLabels points={shown} gap={gap} />
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

const seriesColor = (series: StackedSeries['series'], i: number) => (series[i].key === OTHER_SERIES_KEY ? CHART_OTHER : CHART_SERIES[i % CHART_SERIES.length]);

/** A legend: each series' colour beside its name. */
function Legend({ series }: { series: StackedSeries['series'] }) {
    return (
        <Box role="list" aria-label="Legend" sx={{ display: 'flex', flexWrap: 'wrap', columnGap: 2, rowGap: 0.5, pl: { xs: 0, sm: '48px' }, minWidth: 0 }}>
            {series.map((s, i) => (
                <Box key={s.key} role="listitem" sx={{ display: 'flex', alignItems: 'center', gap: 0.75, minWidth: 0 }}>
                    <Box aria-hidden sx={{ width: 10, height: 10, borderRadius: '3px', backgroundColor: seriesColor(series, i), flexShrink: 0 }} />
                    <Typography title={s.label} sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-700)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 220 }}>
                        {s.label}
                    </Typography>
                </Box>
            ))}
        </Box>
    );
}

/** Columns split by a second grouping: each part in its series' colour, a sliver of surface between the parts. */
function StackedColumns({
    points,
    stack,
    valueLabel,
    formatValue,
    onSelect,
}: {
    points: ChartPoint[];
    stack: StackedSeries;
    valueLabel: string;
    formatValue: (v: number) => string;
    onSelect?: ChartSelect;
}) {
    const shown = points.slice(0, MAX_COLUMNS);
    const totals = shown.map((_, i) => (stack.values[i] ?? []).reduce((sum, v) => sum + v, 0));
    const ticks = niceTicks(0, Math.max(...totals));
    const hi = ticks[ticks.length - 1] || 1;
    const y = (v: number) => (v / hi) * 100;
    const gap = shown.length > 40 ? 1 : 2;
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <ColumnFrame ticks={ticks} y={y}>
                <Box role="list" aria-label={valueLabel} sx={{ position: 'absolute', inset: 0, display: 'flex', gap: `${gap}px` }}>
                    {shown.map((p, i) => (
                        <Box key={p.key} role="listitem" aria-label={`${p.label}: ${p.display}`} sx={{ position: 'relative', flex: 1, minWidth: 0, height: '100%' }}>
                            <Box
                                data-mark="column"
                                sx={{
                                    position: 'absolute',
                                    left: '50%',
                                    transform: 'translateX(-50%)',
                                    width: '100%',
                                    maxWidth: 28,
                                    bottom: 0,
                                    height: `${y(totals[i])}%`,
                                    display: 'flex',
                                    flexDirection: 'column-reverse',
                                    gap: '2px',
                                    borderRadius: '4px 4px 0 0',
                                    overflow: 'hidden',
                                }}
                            >
                                {stack.series.map((s, j) => {
                                    const value = stack.values[i]?.[j] ?? 0;
                                    if (value <= 0) return null;
                                    // Other stands for several values, so it opens nothing.
                                    const open = onSelect && s.key !== OTHER_SERIES_KEY ? () => onSelect(p, s) : undefined;
                                    const share = totals[i] ? `${Math.round((value / totals[i]) * 100)}% of ${p.label}` : undefined;
                                    return (
                                        <Tooltip key={s.key} placement="top" title={<TipBody title={`${p.label} · ${s.label}`} value={`${valueLabel}: ${formatValue(value)}`} share={share} hint={Boolean(open)} />}>
                                            <ButtonBase
                                                aria-label={`${p.label}, ${s.label}: ${formatValue(value)}`}
                                                onClick={open}
                                                sx={{ flex: `${value} 1 0`, minHeight: 2, width: '100%', backgroundColor: seriesColor(stack.series, j), cursor: open ? 'pointer' : 'default', '&:hover, &:focus-visible': { filter: 'brightness(1.12)' } }}
                                            />
                                        </Tooltip>
                                    );
                                })}
                            </Box>
                        </Box>
                    ))}
                </Box>
            </ColumnFrame>
            <ColumnLabels points={shown} gap={gap} />
            <Legend series={stack.series} />
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

/** A funnel: one centred band per group, in the report's order, as wide as its value against the largest; each names its share of the first. */
function Funnel({ points, valueLabel, onSelect }: { points: ChartPoint[]; valueLabel: string; onSelect?: ChartSelect }) {
    const shown = points.slice(0, MAX_BARS);
    const max = Math.max(...shown.map((p) => p.value), 0) || 1;
    const first = shown[0]?.value ?? 0;
    const share = (v: number) => (first > 0 ? `${Math.round((v / first) * 100)}%` : '');
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1, minWidth: 0 }}>
            <Box role="list" aria-label={valueLabel} sx={{ display: 'grid', gridTemplateColumns: { xs: 'minmax(0, 34%) minmax(0, 1fr) auto', sm: 'minmax(0, 26%) minmax(0, 1fr) auto' }, columnGap: 1.5, rowGap: 0.5, alignItems: 'center' }}>
                {shown.map((p) => (
                    <React.Fragment key={p.key}>
                        <Typography title={p.label} sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-700)', textAlign: 'right', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            {p.label}
                        </Typography>
                        <Tooltip placement="top" title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} share={share(p.value) ? `${share(p.value)} of ${shown[0].label}` : undefined} hint={Boolean(onSelect)} />}>
                            <ButtonBase
                                role="listitem"
                                aria-label={`${p.label}: ${p.display}`}
                                onClick={onSelect ? () => onSelect(p) : undefined}
                                sx={{ height: 28, borderRadius: '4px', justifyContent: 'center', ...markSx(Boolean(onSelect)) }}
                            >
                                <Box data-mark="bar" sx={{ height: 22, width: `max(${(Math.max(0, p.value) / max) * 100}%, ${p.value > 0 ? 2 : 0}px)`, backgroundColor: SINGLE, borderRadius: '4px' }} />
                            </ButtonBase>
                        </Tooltip>
                        <Typography sx={{ fontSize: '0.76rem', color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                            <Box component="span" sx={{ fontWeight: 700 }}>
                                {p.display}
                            </Box>
                            {share(p.value) && (
                                <Box component="span" sx={{ color: 'var(--mui-palette-text-muted)' }}>
                                    {' '}
                                    {share(p.value)}
                                </Box>
                            )}
                        </Typography>
                    </React.Fragment>
                ))}
            </Box>
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

/** One figure: the total of every matching record. */
/** One figure; it counts up when the value reads the same as its steps would (not a blank total shown as a dash). */
function BigNumber({ point, valueLabel, formatValue }: { point: ChartPoint; valueLabel: string; formatValue: (value: number) => string }) {
    return (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.25, minWidth: 0, py: 1 }}>
            <Typography sx={{ fontSize: { xs: '1.9rem', sm: '2.4rem' }, fontWeight: 700, lineHeight: 1.1, color: 'var(--crm-slate-900)', fontVariantNumeric: 'tabular-nums', overflowWrap: 'anywhere' }}>
                {point.display === formatValue(point.value) ? <CountUp value={point.value} format={formatValue} decimals={Number.isInteger(point.value) ? 0 : 2} /> : point.display}
            </Typography>
            <Typography sx={{ fontSize: '0.8rem', color: 'var(--mui-palette-text-secondary)' }}>{valueLabel}</Typography>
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

/** A 2px line (an area fills down to the zero line), markers on hover, a crosshair tooltip and a marker on the last value. */
function LineChart({ points, valueLabel, fill, onSelect }: { points: ChartPoint[]; valueLabel: string; fill: boolean; onSelect?: ChartSelect }) {
    const shown = points.slice(0, MAX_LINE_POINTS);
    const [ref, width] = useWidth<HTMLDivElement>();
    const [hover, setHover] = useState<number | null>(null);
    // A touch first shows a point's value; a second touch on the same point opens its records.
    const press = useRef<{ touch: boolean; before: number | null }>({ touch: false, before: null });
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
    const indexAt = (clientX: number, el: Element) => {
        const rel = clientX - el.getBoundingClientRect().left - left;
        const i = shown.length === 1 ? 0 : Math.round((rel / plotW) * (shown.length - 1));
        return Math.max(0, Math.min(last, i));
    };
    const pick = (clientX: number, el: Element) => setHover(indexAt(clientX, el));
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
                        onPointerDown={(e) => {
                            press.current = { touch: e.pointerType !== 'mouse', before: hover };
                            pick(e.clientX, e.currentTarget);
                        }}
                        onPointerLeave={() => setHover(null)}
                        onClick={(e) => {
                            const i = indexAt(e.clientX, e.currentTarget);
                            if (onSelect && (!press.current.touch || press.current.before === i)) onSelect(shown[i]);
                        }}
                        style={{ display: 'block', touchAction: 'pan-y', cursor: onSelect ? 'pointer' : 'default' }}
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
                        {fill && area && <path data-mark="area" d={area} fill={SINGLE} fillOpacity={0.18} />}
                        <path data-mark="line" d={path} fill="none" stroke={SINGLE} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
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
                        <TipBody title={active.label} value={`${valueLabel}: ${active.display}`} hint={Boolean(onSelect)} />
                    </Box>
                )}
            </Box>
            <CapNote shown={shown.length} total={points.length} />
        </Box>
    );
}

/** A pie (a donut with `ring`) of the six largest parts and Other, with a legend that names each part, its value and share. */
function Pie({ points, valueLabel, formatValue, ring, onSelect }: { points: ChartPoint[]; valueLabel: string; formatValue: (v: number) => string; ring: boolean; onSelect?: ChartSelect }) {
    const sorted = [...points].filter((p) => p.value > 0).sort((a, b) => b.value - a.value);
    const parts: (ChartPoint & { color: string })[] = sorted.slice(0, MAX_CHART_SERIES).map((p, i) => ({ ...p, color: CHART_SERIES[i] }));
    const rest = sorted.slice(MAX_CHART_SERIES);
    if (rest.length) {
        const value = rest.reduce((s, p) => s + p.value, 0);
        parts.push({ key: OTHER_SERIES_KEY, label: `Other (${fmtCount(rest.length)})`, value, display: formatValue(value), color: CHART_OTHER });
    }
    const total = parts.reduce((s, p) => s + p.value, 0);
    const size = 180;
    const r = 80;
    const inner = ring ? 50 : 0;
    const c = size / 2;
    // Other stands for several groups, so it opens nothing.
    const opens = (p: ChartPoint) => (onSelect && p.key !== OTHER_SERIES_KEY ? () => onSelect(p) : undefined);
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
        const hole = inner ? ` M${c - inner},${c} a${inner},${inner} 0 1,1 ${2 * inner},0 a${inner},${inner} 0 1,1 ${-2 * inner},0` : '';
        if (parts.length === 1) return `M${c - r},${c} a${r},${r} 0 1,0 ${2 * r},0 a${r},${r} 0 1,0 ${-2 * r},0${hole}`;
        if (!inner) return `M${c},${c} L${p(a0, r)} A${r},${r} 0 ${large},1 ${p(a1, r)} Z`;
        return `M${p(a0, r)} A${r},${r} 0 ${large},1 ${p(a1, r)} L${p(a1, inner)} A${inner},${inner} 0 ${large},0 ${p(a0, inner)} Z`;
    };
    if (!total) return <Typography sx={hintSx}>Nothing to draw: every group is zero.</Typography>;
    return (
        <Box sx={{ display: 'flex', flexDirection: { xs: 'column', sm: 'row' }, alignItems: 'center', gap: { xs: 2, sm: 3 }, minWidth: 0 }}>
            <Box component="svg" viewBox={`0 0 ${size} ${size}`} role="img" aria-label={`${valueLabel} by share`} sx={{ width: size, height: size, flexShrink: 0 }}>
                {parts.map((p, i) => {
                    const d = arc(starts[i], starts[i] + (p.value / total) * Math.PI * 2);
                    const open = opens(p);
                    return (
                        <Tooltip key={p.key} title={<TipBody title={p.label} value={`${valueLabel}: ${p.display}`} share={share(p.value)} hint={Boolean(open)} />}>
                            <path
                                data-mark="slice"
                                d={d}
                                fill={p.color}
                                fillRule="evenodd"
                                // A pie's slices meet at the centre: a line of surface keeps them apart.
                                stroke={inner ? undefined : 'var(--mui-palette-background-paper)'}
                                strokeWidth={inner ? undefined : 2}
                                strokeLinejoin="round"
                                tabIndex={0}
                                role={open ? 'button' : undefined}
                                aria-label={`${p.label}: ${p.display}, ${share(p.value)}`}
                                onClick={open}
                                onKeyDown={(e) => {
                                    if (open && (e.key === 'Enter' || e.key === ' ')) {
                                        e.preventDefault();
                                        open();
                                    }
                                }}
                                style={{ outline: 'none', cursor: open ? 'pointer' : 'default' }}
                            />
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
    /** The type to draw: one the data fits (reportChartRules.ts `chartDrawn`). */
    chart: ReportChartType;
    /** One per first-level group; for a Number, the one figure. */
    points: ChartPoint[];
    /** What the value is ("Records", "Sum of Grand Total"). */
    valueLabel: string;
    formatValue: (value: number) => string;
    /** Stacked column: each point's parts by the second grouping. */
    stack?: StackedSeries | null;
    /** Opens the records behind a mark. Marks that stand for several groups (Other) open nothing. */
    onSelect?: ChartSelect;
}

/** Shares of a whole (and a funnel's bands) can't show a value below zero. */
const WHOLE_NAMES: Partial<Record<ReportChartType, string>> = { pie: 'A pie', donut: 'A donut', funnel: 'A funnel', stacked: 'A stacked column' };

export function ReportChart(props: ReportChartProps) {
    const motion = useMotion();
    return (
        <Box sx={{ minWidth: 0, ...chartMotionSx(motion) }}>
            <ChartMarks {...props} />
        </Box>
    );
}

function ChartMarks({ chart, points, valueLabel, formatValue, stack, onSelect }: ReportChartProps) {
    useDisplayFormats(); // values follow an admin's number format change
    if (points.length === 0) return <Typography sx={hintSx}>No records match, so there is nothing to chart.</Typography>;
    if (chart === 'number') return <BigNumber point={points[0]} valueLabel={valueLabel} formatValue={formatValue} />;
    const whole = WHOLE_NAMES[chart];
    if (whole && points.some((p) => p.value < 0)) return <Typography sx={hintSx}>{whole} can&apos;t show negative values. Pick a bar chart instead.</Typography>;
    switch (chart) {
        case 'pie':
        case 'donut':
            return <Pie points={points} valueLabel={valueLabel} formatValue={formatValue} ring={chart === 'donut'} onSelect={onSelect} />;
        case 'line':
        case 'area':
            return <LineChart points={points} valueLabel={valueLabel} fill={chart === 'area'} onSelect={onSelect} />;
        case 'funnel':
            return <Funnel points={points} valueLabel={valueLabel} onSelect={onSelect} />;
        case 'stacked':
            return stack && stack.series.length > 0 ? (
                <StackedColumns points={points} stack={stack} valueLabel={valueLabel} formatValue={formatValue} onSelect={onSelect} />
            ) : (
                <Columns points={points} valueLabel={valueLabel} onSelect={onSelect} />
            );
        case 'column':
            return <Columns points={points} valueLabel={valueLabel} onSelect={onSelect} />;
        default:
            return <HorizontalBars points={points} valueLabel={valueLabel} onSelect={onSelect} />;
    }
}
