'use client';

import type { MedianDto, SupportScreenDto, TicketLoadDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { LegendItem, Swatch } from '../kit/Card';
import { dash, hatch, tint } from '../kit/dash';
import { standingOf } from '../records/standing';
import { useNow } from '../records/useNow';
import { GrowingChip } from '../screens/support/GrowingChip';
import { queueRows, urgencyOf } from '../screens/support/ticketQueue';
import { heightFor, WallBody, type WallPanel } from './WallBody';
import { historyFoot, QUIET_BAR, shareFoot, WallChange, type WallTile } from './WallNumbers';
import { ROW, RowBar, TALL_ROW, WallRows, type WallRow } from './WallRows';
import { FlowTrend, LEAST_CHART } from './WallTrends';
import { exactWait, shortWait } from './wallWords';

/** The rows of the list beside the chart. */
const TOP = 5;
/** From this many tickets on, how many were in time says something: then under half of them is a problem (the Support screen's rule). */
const ENOUGH = 5;
const isPoor = ({ count, inTime }: MedianDto) => count >= ENOUGH && inTime * 2 < count;

/** How many tickets were open at the end of each bar, back from the ones open now. Null for a period that is over. */
export function backlogOf({ open, period: { buckets }, opened, closed }: Pick<SupportScreenDto, 'open' | 'period' | 'opened' | 'closed'>): (number | null)[] | null {
    if (!buckets.some(({ state }) => state === 'running')) return null;
    let then = open;
    return buckets
        .map((_, i) => ({ came: opened.series.values[i], went: closed.series.values[i] }))
        .reverse()
        .map(({ came, went }) => {
            const count = came === null ? null : then;
            then += (went ?? 0) - (came ?? 0);
            return count;
        })
        .reverse();
}

/**
 * Support on a wall: are customers waiting too long? The late tickets first, large and red while there are any; what is
 * about to be late, who has nobody, and how long an answer and a solution take. Below, whether more comes in than goes
 * out, and the tickets with the least time left.
 */
export function SupportWall({ data, stale }: { data: SupportScreenDto; stale: boolean }) {
    const { open, late, soon, unassigned, narrowed, timed, response, resolution } = data;
    // One number at a time has a colour: the worst there is.
    const worst = late ? 'late' : soon ? 'soon' : unassigned ? 'unassigned' : timed && isPoor(response) ? 'response' : timed && isPoor(resolution) ? 'resolution' : null;
    const warnFor = (key: string) => (worst === key ? ('warn' as const) : undefined);
    /** Its part of the open tickets, striped where it is the problem. */
    const share = (key: string, part: number) => shareFoot(part, open, worst === key ? hatch(key === 'late' ? dash.bad : dash.warn) : QUIET_BAR);
    const backlog = backlogOf(data);
    const urgent = useUrgentPanel(data);
    const wait = (key: 'response' | 'resolution', label: string, { value, previous, count, inTime }: MedianDto): WallTile => ({
        key,
        label,
        value: value === null ? '—' : shortWait(value),
        tone: warnFor(key),
        // A change from a handful of tickets says nothing: then only what it was.
        note: value === null ? 'none yet' : previous !== null && (count < ENOUGH || previous <= 0 ? `was ${shortWait(previous)}` : <WallChange value={value} previous={previous} base={count} />),
        said: [count ? `${inTime} of ${count} in time` : '', previous === null ? '' : `was ${exactWait(previous)}`].filter(Boolean).join(', '),
        foot: count > 0 ? shareFoot(inTime, count, worst === key ? hatch(dash.warn) : tint(dash.accent, 60), 'In time') : null,
    });
    const tiles: WallTile[] = [
        { key: 'late', label: 'Late', value: late, tone: late ? 'bad' : undefined, big: late > 0, note: open ? `of ${fmtCount(open)} open` : 'none open', foot: share('late', late) },
        { key: 'soon', label: 'Due soon', value: soon, tone: warnFor('soon'), foot: share('soon', soon) },
        // Nobody's tickets are none of the picked people's.
        ...(narrowed ? [] : [{ key: 'unassigned', label: 'Unassigned', value: unassigned, tone: warnFor('unassigned'), foot: share('unassigned', unassigned) }]),
        { key: 'open', label: 'Open', value: open, foot: backlog && historyFoot(backlog, 'accent') },
        ...(timed ? [wait('response', 'First response', response), wait('resolution', 'Time to resolve', resolution)] : []),
    ];
    return <WallBody tiles={tiles} panels={[...flowPanels(data), ...urgent]} stale={stale} />;
}

/** The parts of a person's bar, the worst first, as on the Support screen. */
const LOAD = [
    { label: 'Late', fill: hatch(dash.bad), count: ({ late }: TicketLoadDto) => late },
    { label: 'Due soon', fill: dash.warn, count: ({ soon }: TicketLoadDto) => soon },
    { label: 'Later', fill: tint(dash.accent, 45), count: ({ open, late, soon }: TicketLoadDto) => open - late - soon },
] as const;

/** Opened and closed through the period. A single day has no way through it: then who has the open tickets. */
function flowPanels(data: SupportScreenDto): WallPanel[] {
    const { period, opened, closed, growing, load } = data;
    if (period.buckets.length > 1) {
        return [
            {
                key: 'flow',
                title: 'Opened and closed',
                legend: (
                    <>
                        {growing && <GrowingChip unit={period.unit} />}
                        <LegendItem mark={<Swatch sx={{ backgroundColor: dash.accent }} />}>{fmtCount(closed.value)} closed</LegendItem>
                        <LegendItem mark={<Swatch sx={{ backgroundColor: dash.track }} />}>{fmtCount(opened.value)} opened</LegendItem>
                    </>
                ),
                share: 60,
                least: LEAST_CHART,
                draw: (height) => <FlowTrend data={data} height={height} />,
            },
        ];
    }
    const people = load.filter(({ open }) => open > 0);
    if (people.length < 2) return [];
    const max = Math.max(...people.map(({ open }) => open));
    const rows = people.map((row): WallRow => ({ key: row.person?.username ?? '', person: row.person, title: row.person?.name ?? 'Unassigned', figure: fmtCount(row.open), bar: <RowBar max={max} parts={LOAD.map(({ fill, count }) => ({ fill, value: count(row) }))} /> }));
    return [
        {
            key: 'load',
            title: 'Open tickets by person',
            legend: LOAD.map(({ label, fill }) => (
                <LegendItem key={label} mark={<Swatch sx={{ background: fill }} />}>
                    {label}
                </LegendItem>
            )),
            share: 60,
            least: heightFor(Math.min(rows.length, 6), ROW),
            draw: (height) => <WallRows label="Open tickets by person" rows={rows} height={height} />,
        },
    ];
}

const URGENCY_TEXT = { Late: dash.badText, 'Due soon': dash.warnText, Later: dash.ink2 } as const;

/** The tickets to look at first, in the order of the Support screen's list. */
function useUrgentPanel({ queue, day }: SupportScreenDto): WallPanel[] {
    const now = useNow();
    const rows = queueRows(queue, null)
        .slice(0, TOP)
        .map((row): WallRow => ({
            key: row.key,
            person: row.owner,
            title: row.title,
            detail: row.owner?.name ?? 'Unassigned',
            figure: <span style={{ color: URGENCY_TEXT[urgencyOf(row)] }}>{standingOf(row, now, day)?.text}</span>,
        }));
    return rows.length ? [{ key: 'urgent', title: 'Most urgent', share: 40, least: heightFor(rows.length, TALL_ROW), draw: (height) => <WallRows label="Most urgent" rows={rows} height={height} /> }] : [];
}
