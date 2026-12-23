'use client';

import { useState } from 'react';
import FormatListBulletedIcon from '@mui/icons-material/FormatListBulleted';
import { Box } from '@mui/material';
import type { SupportScreenDto } from '@/types/dashboardScreens.types';
import { fmtCount } from '@/utils/formats';
import { BarChart, type BarColumn } from '../../kit/BarChart';
import { LegendItem, MoreButton, Swatch } from '../../kit/Card';
import { columnName } from '../../kit/columns';
import { dash, staleSx, surface, type Sx } from '../../kit/dash';
import type { DeltaProps } from '../../kit/Delta';
import { MetricStrip, MetricTile } from '../../kit/MetricStrip';
import { axisText, bucketText, daysText } from '../../kit/numbers';
import { useStoredPick } from '../../kit/useStoredPick';
import { useDesk } from '../../records/desk';
import { GrowingChip } from './GrowingChip';

export interface TicketTrendPanelProps {
    data: SupportScreenDto;
    stale: boolean;
    sx?: Sx;
}

/** The plot while no bar counts more than two: a single ticket drawn over the full height would shout. */
const LOW = { xs: 110, md: 130 };

/** Closed is the answer to "are we keeping up?": it is picked until something else is. */
const FLOWS = ['closed', 'opened'] as const;
type Flow = (typeof FLOWS)[number];
const FACES = {
    opened: { label: 'Opened', title: 'Opened tickets', set: 'opened-tickets', more: 'neutral', tip: 'Tickets, by the day they were created' },
    closed: { label: 'Closed', title: 'Closed tickets', set: 'closed-tickets', more: 'good', tip: 'Tickets that are Resolved or Closed now, by the day they became so' },
} as const satisfies Record<Flow, { label: string; title: string; set: string; more: DeltaProps['more']; tip: string }>;

/**
 * Are we keeping up? The tickets closed bar by bar in front of the ones opened, or the other way round: where the pale
 * bar stands out above, more came in than went out. A bar lends its figures to the headline; a press lists its tickets.
 */
export function TicketTrendPanel({ data, stale, sx }: TicketTrendPanelProps) {
    const desk = useDesk();
    const [picked, setPicked] = useStoredPick('support-metric', FLOWS);
    const [point, setPoint] = useState<number | null>(null);
    const { period, day, growing } = data;
    const { buckets, unit } = period;
    const other: Flow = picked === 'closed' ? 'opened' : 'closed';
    const face = FACES[picked];
    const count = (flow: Flow, i: number) => data[flow].series.values[i] ?? null;

    const columns = buckets.map((bucket, i): BarColumn => {
        const [value, behind] = [count(picked, i), count(other, i)];
        const running = bucket.state === 'running';
        const name = `${columnName(bucket, unit, day)}${running && value !== null ? ' so far' : ''}`;
        const both = value === null ? null : [`${fmtCount(value)} ${picked}`, `${fmtCount(behind ?? 0)} ${other}`];
        return { key: bucket.from, axis: axisText(bucket, unit, day), now: running, running, blank: !value, value, behind, tip: [...(both ?? ['—']), name].join('\n'), say: `${name}: ${both?.join(', ') ?? 'not begun'}` };
    });

    // Another period can have fewer bars than the one pointed at.
    const at = point !== null && point < columns.length ? point : null;
    const looked = at !== null && columns[at].value !== null ? at : null;
    const against = period.previous ? daysText(period.previous, day) : undefined;
    const span = daysText({ from: period.from, to: period.to < day ? period.to : day }, day);
    // A single bar would only repeat the tiles above it.
    const drawn = buckets.length > 1;
    const low = columns.every(({ value, behind }) => (value ?? 0) <= 2 && (behind ?? 0) <= 2);

    return (
        <Box component="section" aria-label="Opened and closed tickets" sx={{ ...surface, overflow: 'hidden', ...sx }}>
            <Box sx={staleSx(stale)}>
                <MetricStrip label="Figures" columns={2}>
                    {(['opened', 'closed'] as const).map((flow) => (
                        <MetricTile
                            key={flow}
                            label={FACES[flow].label}
                            value={data[flow].value}
                            previous={data[flow].previous}
                            more={FACES[flow].more}
                            against={against}
                            history={data[flow].series.values}
                            tip={FACES[flow].tip}
                            selected={flow === picked}
                            onSelect={() => setPicked(flow)}
                            // Both follow the bar that is pointed at: it stands for both.
                            point={looked === null ? null : { label: bucketText(buckets[looked], unit, day), value: count(flow, looked) ?? 0, previous: null }}
                        />
                    ))}
                </MetricStrip>
                <Box sx={{ borderTop: `1px solid ${dash.line}`, px: { xs: '14px', md: '20px' }, pt: '14px', pb: { xs: '14px', md: '16px' } }}>
                    <Box sx={{ display: 'flex', alignItems: 'center', columnGap: '14px' }}>
                        <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '14px', rowGap: '8px' }}>
                            {drawn ? (
                                <>
                                    <LegendItem mark={<Swatch sx={{ backgroundColor: dash.accent }} />}>{face.label}</LegendItem>
                                    <LegendItem mark={<Swatch sx={{ backgroundColor: dash.track }} />}>{FACES[other].label}</LegendItem>
                                </>
                            ) : (
                                <LegendItem mark={null}>{span}</LegendItem>
                            )}
                            {growing && <GrowingChip unit={unit} />}
                        </Box>
                        <MoreButton press onClick={() => desk.show({ title: face.title, set: face.set, span })} sx={{ mt: 0, alignSelf: 'center', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <FormatListBulletedIcon aria-hidden sx={{ fontSize: 16 }} />
                            Records
                        </MoreButton>
                    </Box>
                    {drawn && (
                        <BarChart
                            label={`${face.label} in front of ${FACES[other].label.toLowerCase()}`}
                            columns={columns}
                            point={at}
                            onPoint={setPoint}
                            height={low ? LOW : undefined}
                            onPick={(i) => desk.show({ title: face.title, set: face.set, days: { from: buckets[i].from, to: buckets[i].to, label: columnName(buckets[i], unit, day) } })}
                        />
                    )}
                </Box>
            </Box>
        </Box>
    );
}
