'use client';

import Link from 'next/link';
import InsightsOutlinedIcon from '@mui/icons-material/InsightsOutlined';
import { Button } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { SalesScreenDto } from '@/types/dashboardScreens.types';
import { Columns } from '../../kit/Layout';
import { EmptyNote, GhostCard } from '../../kit/States';
import { useStoredPick } from '../../kit/useStoredPick';
import { ScreenGate, type ScreenProps } from '../ScreenGate';
import { BreakdownPanel } from './BreakdownPanel';
import { PipelinePanel } from './PipelinePanel';
import { PushPanel } from './PushPanel';
import { SALES_METRIC_KEYS } from './salesMetrics';
import { SalesTrendPanel } from './SalesTrendPanel';

/**
 * Sales: are we on track, and what is driving it?
 *
 * Layout: classic strip. One card of headline figures whose picked one drives the chart and the breakdowns; below it the
 * open pipeline beside what is about to slip away.
 */
export function SalesScreen({ filters }: ScreenProps) {
    return (
        <ScreenGate screen="sales" input={filters} ghost={<SalesGhost />} empty={<NoSales />}>
            {(data, stale) => <Sales data={data} stale={stale} />}
        </ScreenGate>
    );
}

/** Rows of the push list that stand as tall as the stages beside them (44 px a stage; 61 px a row, and the button under them). */
const rowsBeside = (stages: number) => Math.min(8, Math.max(4, Math.round((stages * 44 - 38) / 61)));

function Sales({ data, stale }: { data: SalesScreenDto; stale: boolean }) {
    const [metric, setMetric] = useStoredPick('sales-metric', SALES_METRIC_KEYS);
    const shown = data.metrics.find(({ key }) => key === metric) ?? data.metrics[0];
    const { pipeline } = data;
    const push = Boolean(data.quiet || data.expiring);
    // Narrowed to one person, that person is all there is to rank.
    const parts = (['sources', 'people', 'categories'] as const).filter((by) => by !== 'people' || !data.narrowed || shown.people.length > 1);
    return (
        <>
            <SalesTrendPanel data={data} stale={stale} metric={shown.key} onMetric={setMetric} />
            {(pipeline || push) && (
                <Columns parts={pipeline && push ? [7, 5] : [1]}>
                    {pipeline && <PipelinePanel pipeline={pipeline} stale={stale} />}
                    {push && <PushPanel data={data} stale={stale} limit={pipeline ? rowsBeside(pipeline.stages.length) : undefined} />}
                </Columns>
            )}
            <Columns parts={parts.map(() => 1)} from="md">
                {parts.map((by) => (
                    <BreakdownPanel key={by} by={by} metric={shown} data={data} stale={stale} />
                ))}
            </Columns>
        </>
    );
}

const SalesGhost = () => (
    <>
        <GhostCard height={{ xs: 640, md: 492 }} />
        <Columns parts={[7, 5]}>
            <GhostCard height={420} rows={6} />
            <GhostCard height={420} rows={6} />
        </Columns>
        <Columns parts={[1, 1, 1]} from="md">
            {[0, 1, 2].map((i) => (
                <GhostCard key={i} height={340} rows={5} />
            ))}
        </Columns>
    </>
);

function NoSales() {
    const { can } = usePermissions();
    const start = can('leads', 'create') ? { label: 'New lead', href: ROUTES.LEAD_NEW } : can('opportunities', 'create') ? { label: 'New opportunity', href: ROUTES.OPPORTUNITY_NEW } : null;
    return (
        <EmptyNote Icon={InsightsOutlinedIcon} title="Deals won, new leads and quotations over time, and the deals that need a push">
            {start && (
                <Button component={Link} href={start.href} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    {start.label}
                </Button>
            )}
        </EmptyNote>
    );
}
