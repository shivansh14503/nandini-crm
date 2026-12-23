'use client';

import { useState } from 'react';
import FormatListBulletedIcon from '@mui/icons-material/FormatListBulleted';
import { Box } from '@mui/material';
import type { BucketUnit, DaysDto, SalesMetricKey, SalesScreenDto } from '@/types/dashboardScreens.types';
import { BarChart } from '../../kit/BarChart';
import { LegendItem, MoreButton, Segmented, Swatch } from '../../kit/Card';
import { barColumns, columnName, totalColumns } from '../../kit/columns';
import { dash, hueMark, staleSx, surface, type Hue } from '../../kit/dash';
import { MetricStrip, MetricTile, type MetricTileProps } from '../../kit/MetricStrip';
import { bucketText, daysText } from '../../kit/numbers';
import { TotalChart } from '../../kit/TotalChart';
import { useStoredPick } from '../../kit/useStoredPick';
import { useDesk } from '../../records/desk';
import { SALES_METRICS } from './salesMetrics';

export interface SalesTrendPanelProps {
    data: Pick<SalesScreenDto, 'metrics' | 'period' | 'goal' | 'day'>;
    stale: boolean;
    metric: SalesMetricKey;
    onMetric: (key: SalesMetricKey) => void;
}

const DRAWN = ['each', 'total'] as const;
const EACH: Readonly<Record<BucketUnit, string>> = { day: 'Each day', week: 'Each week', month: 'Each month', year: 'Each year' };

/**
 * How sales go: the headline figures, and the picked one through the period against the period before. A bar that is
 * pointed at lends its figure to the headline; a press lists its records.
 */
export function SalesTrendPanel({ data, stale, metric, onMetric }: SalesTrendPanelProps) {
    const desk = useDesk();
    const [drawn, setDrawn] = useStoredPick('sales-drawn', DRAWN);
    const [point, setPoint] = useState<number | null>(null);
    const { metrics, period, day } = data;
    const { buckets, unit } = period;
    const shown = metrics.find(({ key }) => key === metric) ?? metrics[0];
    const { money, series } = shown;
    const face = SALES_METRICS[shown.key];
    const hue: Hue = money ? 'money' : 'accent';
    const each = drawn === 'each';
    const of = { period, today: day, series, money };
    const bars = barColumns(of);
    const totals = totalColumns(of);

    // Another period can have fewer bars than the one pointed at.
    const at = point !== null && point < buckets.length ? point : null;
    const looked = at === null ? null : (each ? bars : totals)[at];
    /** From the first day up to the end of a bar, or up to today inside the running one. */
    const upTo = (end: string): DaysDto => ({ from: period.from, to: end < day ? end : day });
    const headline: MetricTileProps['point'] =
        at === null || !looked || looked.value === null ? null : { label: each ? bucketText(buckets[at], unit, day) : `to ${daysText({ ...upTo(buckets[at].to), from: upTo(buckets[at].to).to }, day)}`, value: looked.value, previous: looked.behind ?? null };

    const soFar = upTo(period.to);
    const before = buckets.flatMap((bucket) => bucket.before ?? []);
    const against = period.previous ? daysText(period.previous, day) : undefined;
    // The goal counts only the people who hold one: its pace says something about this line only when that is everyone.
    const goal = shown.key === 'won' && data.goal && data.goal.actual === shown.value ? data.goal : null;
    const open = (index: number) => {
        const days = each ? { from: buckets[index].from, to: buckets[index].to } : upTo(buckets[index].to);
        desk.show({ title: face.label, set: face.set, days: { ...days, label: each ? columnName(days, unit, day) : daysText(days, day) } });
    };
    const chart = { label: `${face.label}, ${EACH[unit].toLowerCase()}`, money, hue, point: at, onPoint: setPoint, onPick: open };

    return (
        <Box component="section" aria-label="Sales over time" sx={{ ...surface, overflow: 'hidden' }}>
            <Box sx={staleSx(stale)}>
                <MetricStrip label="Figures" columns={metrics.length}>
                    {metrics.map(({ key, value, previous, money: isMoney, series: history }) => (
                        <MetricTile
                            key={key}
                            label={SALES_METRICS[key].label}
                            value={value}
                            previous={previous}
                            money={isMoney}
                            hue={isMoney ? 'money' : 'accent'}
                            against={against}
                            history={history.values}
                            goal={key === 'won' ? data.goal : null}
                            tip={SALES_METRICS[key].tip}
                            selected={key === shown.key}
                            onSelect={() => onMetric(key)}
                            point={key === shown.key ? headline : null}
                        />
                    ))}
                </MetricStrip>
                <Box sx={{ borderTop: `1px solid ${dash.line}`, px: { xs: '14px', md: '20px' }, pt: '14px', pb: { xs: '14px', md: '16px' } }}>
                    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '14px', rowGap: '8px' }}>
                        {buckets.length > 1 && (
                            <Segmented
                                label="Draw"
                                items={[
                                    { key: 'each', label: EACH[unit] },
                                    { key: 'total', label: 'Running total' },
                                ]}
                                value={drawn}
                                onChange={setDrawn}
                            />
                        )}
                        <Box sx={{ display: 'flex', flexWrap: 'wrap', columnGap: '14px', order: { xs: 1, sm: 0 }, width: { xs: '100%', sm: 'auto' }, ml: { sm: 'auto' } }}>
                            <LegendItem mark={<Swatch sx={{ backgroundColor: hueMark(hue) }} />}>{daysText(soFar, day)}</LegendItem>
                            {before.length > 0 && (
                                <LegendItem mark={<Swatch sx={each ? { backgroundColor: dash.track } : { width: 14, height: 0, borderRadius: 0, borderTop: `2px dashed ${dash.prev}` }} />}>
                                    {bucketText({ from: before[0].from, to: before[before.length - 1].to }, 'month', day)}
                                </LegendItem>
                            )}
                            {!each && goal && <LegendItem mark={<Swatch sx={{ width: 14, height: 0, borderRadius: 0, borderTop: `2px dotted ${dash.ink2}` }} />}>Goal pace</LegendItem>}
                        </Box>
                        <MoreButton press onClick={() => desk.show({ title: face.label, set: face.set, span: daysText(soFar, day) })} sx={{ mt: 0, ml: { xs: 'auto', sm: 0 }, alignSelf: 'center', display: 'inline-flex', alignItems: 'center', gap: '6px' }}>
                            <FormatListBulletedIcon aria-hidden sx={{ fontSize: 16 }} />
                            Records
                        </MoreButton>
                    </Box>
                    {/* A single bar would only repeat the tile above. */}
                    {buckets.length > 1 && (each ? <BarChart {...chart} columns={bars} /> : <TotalChart {...chart} columns={totals} goal={goal} />)}
                </Box>
            </Box>
        </Box>
    );
}
