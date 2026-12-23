'use client';

import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { Box } from '@mui/material';
import { isReportSource, type DashboardFilters, type WidgetDto } from '@/types/dashboard.types';
import { BUILT_INS } from './builtins';
import { widgetName } from './widgetFace';
import { GoneCard, ReportWidget } from './widgets/ReportWidget';
import { QuietCard } from './widgets/WidgetFrame';

export interface WidgetCardProps {
    widget: WidgetDto;
    /** The people and period of the page; null while it isn't known yet whom the viewer may pick. */
    filters: DashboardFilters | null;
}

/** One widget of a saved dashboard, as wide as its place in the grid and as tall as the row. */
export function WidgetCard(props: WidgetCardProps) {
    return (
        // The card in it takes the whole height, so that the cards of a row end together.
        <Box sx={{ height: '100%', minWidth: 0, display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)' }}>
            <WidgetBody {...props} />
        </Box>
    );
}

function WidgetBody({ widget, filters }: WidgetCardProps) {
    const title = widgetName(widget);
    const { source, report } = widget;
    if (isReportSource(source)) return report ? <ReportWidget widget={{ ...widget, source, report }} filters={filters} /> : <GoneCard title={title} />;
    const Panel = BUILT_INS[source.widgetKey];
    if (!widget.builtin || !Panel) {
        return (
            <QuietCard title={title} Icon={LockOutlinedIcon}>
                This widget isn’t open to your role
            </QuietCard>
        );
    }
    return <Panel title={title} filters={filters} />;
}
