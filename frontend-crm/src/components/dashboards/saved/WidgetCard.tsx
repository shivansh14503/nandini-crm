'use client';

import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Box } from '@mui/material';
import { runsDefinition, toWidget, type DashboardFilters, type WidgetDto } from '@/types/dashboard.types';
import { QuietCard } from '../kit/Card';
import { BUILT_INS } from './builtins';
import { deskOf, filtersOf, screenOf } from './dashlet/asks';
import { DashletBoundary } from './DashletBoundary';
import { widgetName } from './widgetFace';
import { PinnedDesk } from './widgets/PinnedDesk';
import { GoneCard, ReportWidget } from './widgets/ReportWidget';

export interface WidgetCardProps {
    widget: WidgetDto;
    /** The people and period of the page; null while it isn't known yet whom the viewer may pick. */
    page: DashboardFilters | null;
}

/** One widget of a board, as wide as its place in the grid and as tall as the row. */
export function WidgetCard(props: WidgetCardProps) {
    return (
        // The card in it takes the whole height, so that the cards of a row end together.
        <Box sx={{ height: '100%', minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }}>
            <DashletBoundary name={widgetName(props.widget)} of={JSON.stringify([toWidget(props.widget), props.page])}>
                <WidgetBody {...props} />
            </DashletBoundary>
        </Box>
    );
}

function WidgetBody({ widget, page }: WidgetCardProps) {
    const name = widgetName(widget);
    const { source, report, builtin } = widget;
    if (runsDefinition(source)) return report ? <ReportWidget widget={{ ...widget, source, report }} page={page} /> : <GoneCard title={name} own={source.kind === 'own'} />;
    const Panel = BUILT_INS[source.widgetKey];
    if (!builtin || !Panel) {
        return (
            <QuietCard title={name} Icon={LockOutlinedIcon}>
                This dashlet isn’t open to your role
            </QuietCard>
        );
    }
    return (
        <PinnedDesk input={page && deskOf(widget, page)}>
            <Panel widget={widget} name={name} filters={page && filtersOf(widget, page)} input={screenOf(widget, page)?.input ?? null} />
        </PinnedDesk>
    );
}
