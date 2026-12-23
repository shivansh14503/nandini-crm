'use client';

import { useState } from 'react';
import EventBusyOutlinedIcon from '@mui/icons-material/EventBusyOutlined';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import { Box } from '@mui/material';
import type { WidgetFilters } from '@/types/dashboard.types';
import { useDisplayFormats } from '@/utils/formats';
import { BarChart, type BarColumn } from '../../kit/BarChart';
import { MoreButton } from '../../kit/Card';
import { type as text } from '../../kit/dash';
import { plural } from '../../kit/numbers';
import { EmptyNote } from '../../kit/States';
import { LineChart } from './LineChart';
import { NumberForm } from './NumberForm';
import { askFor, Grow, Headline, totalOf, type ReportFormProps } from './reportForm';
import { exactText, marksOf, plottedOf, pointsOf, undrawable } from './reportPoints';
import { cutText, slotAxis, slotName, timelineOf, type TimeBucket, type Timeline } from './timeline';
import { WidgetFrame } from './WidgetFrame';

/** From this many bars on they are too thin to be told apart: a line says it better. */
const MOST_BARS = 45;

/** A mark for every day (week, month…) of a report, the ones it doesn't name included. */
export function timeOf({ result, period, today }: Pick<ReportFormProps, 'result' | 'today'> & { period: WidgetFilters['period'] }) {
    const [group] = result.groups;
    const bucket = group.bucket as TimeBucket;
    const plotted = plottedOf(result);
    const byKey = new Map(pointsOf(result).map((point) => [point.key, point]));
    const time = timelineOf([...byKey.keys()], bucket, period?.field === group.fieldKey ? period : null, today);
    const columns = time.slots.map((slot): BarColumn => {
        const point = byKey.get(slot.key);
        // Without records there is nothing to add up, and nothing to work an average out from.
        const value = point ? point.value : plotted.adds ? 0 : null;
        const now = slot.from <= today && today <= slot.to;
        const name = `${slotName(slot, bucket, today)}${now && !time.planned ? ' so far' : ''}`;
        const head = value === null ? '—' : exactText(value, plotted);
        return {
            key: slot.key,
            axis: slotAxis(slot, bucket, today),
            now,
            running: now && !time.planned,
            blank: !point,
            value,
            tip: [head, name, plotted.whole || !point ? '' : plural(point.count, 'record')].join('\n'),
            say: `${name}: ${head}`,
        };
    });
    return { group, bucket, plotted, time, columns, undated: byKey.get('') ?? null };
}

/** A report grouped by a date: bars over time, or a line where the report asks for one or there are too many bars. `label`: what is counted. */
export function TimeForm({ frame, result, period, line, label, today, onOpen }: ReportFormProps & { period: WidgetFilters['period']; line: boolean; label: string }) {
    useDisplayFormats();
    const [point, setPoint] = useState<number | null>(null);
    const { group, bucket, plotted, time, columns, undated } = timeOf({ result, period, today });
    const total = totalOf(result);
    // One bar has nothing to be compared with: its figure says it all.
    if (columns.length === 1 && !undated) return <NumberForm frame={frame} total={total} label={label} today={today} onOpen={onOpen} />;

    const problem = undrawable(columns.map(({ value }) => value));
    // Another period can have fewer bars than the one pointed at.
    const at = point === null ? undefined : columns[point];
    const chart = {
        label: `${plotted.label} by ${group.label}`,
        columns,
        money: plotted.money,
        hue: plotted.money ? ('money' as const) : ('accent' as const),
        point: at ? point : null,
        onPoint: setPoint,
        onPick: (index: number) => {
            const { key, value } = columns[index];
            onOpen(askFor([{ mark: marksOf([group], [key])[0], label: slotName(time.slots[index], bucket, today) }], value, plotted));
        },
    };
    return (
        <WidgetFrame {...frame} figure={at ? <Headline name={slotName(time.slots[point!], bucket, today)} value={at.value} plotted={plotted} /> : <Headline value={total.value} plotted={plotted} />}>
            {!columns.length ? (
                <EmptyNote Icon={EventBusyOutlinedIcon} title="No dates set" />
            ) : problem ? (
                <EmptyNote Icon={QueryStatsIcon} title={problem} />
            ) : (
                <Grow>{line || columns.length > MOST_BARS ? <LineChart {...chart} /> : <BarChart {...chart} />}</Grow>
            )}
            <TimeNotes time={time} bucket={bucket} undated={undated?.count ?? 0} onUndated={() => onOpen(askFor([{ mark: marksOf([group], [''])[0], label: `${group.label}: none` }], undated?.value ?? null, plotted))} />
        </WidgetFrame>
    );
}

/** What a chart over time leaves out: the bars before its first one, and records without a date. */
export function TimeNotes({ time: { cut, slots }, bucket, undated, onUndated }: { time: Timeline; bucket: TimeBucket; undated: number; onUndated: () => void }) {
    if (!cut && !undated) return null;
    return (
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: '8px', mt: '8px', mb: '-10px', ...text.small }}>
            {cut && cutText(slots.length, bucket)}
            {undated > 0 && (
                <MoreButton onClick={onUndated} sx={{ ml: cut ? 0 : '-10px', mt: 0, fontSize: '0.75rem' }}>
                    {undated} undated
                </MoreButton>
            )}
        </Box>
    );
}
