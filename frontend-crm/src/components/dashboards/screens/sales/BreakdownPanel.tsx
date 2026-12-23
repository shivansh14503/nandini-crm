'use client';

import type { RecordField, SalesMetricDto, SalesScreenDto } from '@/types/dashboardScreens.types';
import { Card } from '../../kit/Card';
import { daysText } from '../../kit/numbers';
import { RankList } from '../../kit/RankList';
import { useDesk } from '../../records/desk';
import { SALES_METRICS } from './salesMetrics';

const PARTS = {
    sources: { title: 'Sources', field: 'source', unset: 'No source' },
    people: { title: 'People', field: 'owner', unset: 'Unassigned' },
    categories: { title: 'Categories', field: 'category', unset: 'No category' },
} as const satisfies Record<string, { title: string; field: RecordField; unset: string }>;

export interface BreakdownPanelProps {
    by: keyof typeof PARTS;
    metric: SalesMetricDto;
    data: Pick<SalesScreenDto, 'period' | 'day'>;
    stale: boolean;
}

/** Where a figure of the strip comes from: its sources, its people or its product categories. A row lists its records. */
export function BreakdownPanel({ by, metric, data: { period, day }, stale }: BreakdownPanelProps) {
    const desk = useDesk();
    const { title, field, unset } = PARTS[by];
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
                empty={`No ${face.noun} in this period`}
                onPick={({ key, label }) => desk.show({ title: face.label, set: face.set, span: daysText({ from: period.from, to: period.to < day ? period.to : day }, day), where: [{ field, value: key, label: key ? label : unset }] })}
            />
        </Card>
    );
}
