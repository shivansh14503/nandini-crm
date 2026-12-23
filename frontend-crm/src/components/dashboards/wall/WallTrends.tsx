'use client';

import type { ReactNode } from 'react';
import { Box } from '@mui/material';
import type { PeriodDto, SalesMetricDto, SupportScreenDto } from '@/types/dashboardScreens.types';
import { BarChart, type BarColumn } from '../kit/BarChart';
import { columnName, totalColumns } from '../kit/columns';
import type { Hue } from '../kit/dash';
import { axisText, exactFigure, plural } from '../kit/numbers';
import { TotalChart, type TotalChartProps } from '../kit/TotalChart';
import { KIT } from './Enlarged';

/** Above and under the plot of a kit chart, for its labels. */
const LABELS = 18 + 24;
const plotIn = (height: number) => Math.max(80, Math.floor(height / KIT) - LABELS);
const nobody = () => undefined;
/** The least height of a panel with a chart in it. */
export const LEAST_CHART = 340;

/** A chart of the kit as a picture: nobody points at a wall. */
const Picture = ({ said, children }: { said: string; children: ReactNode }) => (
    <Box role="img" aria-label={said}>
        <Box inert style={{ zoom: KIT }}>
            {children}
        </Box>
    </Box>
);

export interface TotalTrendProps {
    label: string;
    metric: Pick<SalesMetricDto, 'series' | 'money' | 'value' | 'previous'>;
    period: PeriodDto;
    day: string;
    goal: TotalChartProps['goal'];
    height: number;
}

/** A figure's running total up to today, against the period before and the goal's pace. */
export function TotalTrend({ label, metric: { series, money, value, previous }, period, day, goal, height }: TotalTrendProps) {
    const columns = totalColumns({ period, today: day, series, money });
    // The dot at the end of the line: this is where we are.
    const now = columns.findIndex((column) => column.now);
    const hue: Hue = money ? 'money' : 'accent';
    return (
        <Picture said={`${label}, running total: ${exactFigure(value, money)}${previous === null ? '' : `, ${exactFigure(previous, money)} in the same days of the period before`}`}>
            <TotalChart label={label} columns={columns} money={money} hue={hue} goal={goal} point={now < 0 ? null : now} onPoint={nobody} height={plotIn(height)} />
        </Picture>
    );
}

/** The tickets closed bar by bar, in front of the ones opened: where the pale bar stands out above, more came in than went out. */
export function FlowTrend({ data: { opened, closed, period, day }, height }: { data: Pick<SupportScreenDto, 'opened' | 'closed' | 'period' | 'day'>; height: number }) {
    const columns = period.buckets.map((bucket, i): BarColumn => {
        const running = bucket.state === 'running';
        const name = columnName(bucket, period.unit, day);
        return { key: bucket.from, axis: axisText(bucket, period.unit, day), now: running, running, value: closed.series.values[i], behind: opened.series.values[i], tip: name, say: name };
    });
    return (
        <Picture said={`${plural(opened.value, 'ticket')} opened, ${closed.value} closed`}>
            <BarChart label="Closed in front of opened" columns={columns} point={null} onPoint={nobody} height={plotIn(height)} />
        </Picture>
    );
}
