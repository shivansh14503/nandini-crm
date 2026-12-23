'use client';

import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import { Box } from '@mui/material';
import type { DashboardFilters, WidgetDto } from '@/types/dashboard.types';
import { EmptyNote } from '../kit/States';
import { cellSx, gridSx } from './board/grid';
import { WidgetCard } from './WidgetCard';

export interface WidgetGridProps {
    widgets: readonly WidgetDto[];
    filters: DashboardFilters | null;
}

/** The widgets of a saved dashboard in their places, only to look at: what the TV wall shows. The page has the board, which can be arranged too. */
export function WidgetGrid({ widgets, filters }: WidgetGridProps) {
    if (!widgets.length) return <EmptyNote Icon={SpaceDashboardOutlinedIcon} title="No widgets yet" />;
    return (
        <Box sx={gridSx}>
            {widgets.map((widget) => (
                <Box key={widget.id} data-widget-cell sx={cellSx(widget.size)}>
                    <WidgetCard widget={widget} filters={filters} />
                </Box>
            ))}
        </Box>
    );
}
