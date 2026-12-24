'use client';

import type { SalesMetricKey, SalesScreenDto } from '@/types/dashboardScreens.types';
import { Card } from '../../kit/Card';
import { daysText, untilToday } from '../../kit/numbers';
import { RankList } from '../../kit/RankList';
import { useStoredPick } from '../../kit/useStoredPick';
import { useDesk } from '../../records/desk';
import { useAsked, useNothing } from '../asked';
import { BREAKDOWNS, SALES_METRICS, type BreakdownKey } from './salesMetrics';
import { useFigureBeside } from './trendFigure';

export interface BreakdownPanelProps {
    data: Pick<SalesScreenDto, 'metrics' | 'period' | 'day'>;
    stale: boolean;
    title: string;
    by: BreakdownKey;
    /** The figure it breaks down; null = the one "Sales over time" shows beside it. */
    measure: SalesMetricKey | null;
    /** Rows before "Show all". */
    limit: number;
}

/** Where a sales figure comes from: its sources, its people or its product categories. A row lists its records. */
export function BreakdownPanel({ data: { metrics, period, day }, stale, title, by, measure, limit }: BreakdownPanelProps) {
    const desk = useDesk();
    const [picked] = useStoredPick(
        'sales-metric',
        metrics.map(({ key }) => key),
    );
    const beside = useFigureBeside(picked);
    const nothing = useNothing();
    const days = useAsked()?.period;
    const metric = metrics.find(({ key }) => key === (measure ?? beside));
    if (!metric) return null;
    const { field, unset } = BREAKDOWNS[by];
    const face = SALES_METRICS[metric.key];
    const rows = metric[by];
    // A record several people share, or of several categories, counts in each: then the rows aren't parts of a whole.
    const overlap = rows.reduce((sum, row) => sum + row.value, 0) > metric.value * 1.0001;
    return (
        <Card title={title} figure={face.label} stale={stale}>
            <RankList
                rows={rows}
                total={overlap ? null : metric.value}
                money={metric.money}
                hue={metric.money ? 'money' : 'accent'}
                unset={unset}
                empty={nothing([face.module], { days }) ?? `No ${face.noun} in this period`}
                limit={limit}
                onPick={({ key, label }) => desk.show({ title: face.label, set: face.set, span: daysText(untilToday(period, day), day), where: [{ field, value: key, label: key ? label : unset }] })}
            />
        </Card>
    );
}
