'use client';

import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import { Box } from '@mui/material';
import type { DashboardFilters, WidgetDto } from '@/types/dashboard.types';
import { DashletHeadProvider } from '../kit/CardHeading';
import { EmptyNote } from '../kit/States';
import { cellsOf } from './board/arrange';
import { cardSx, cellSx, gridSx, placesOf } from './board/grid';
import { DashletNotes } from './dashlet/DashletNotes';
import { PicksProvider } from './dashlet/picks';
import { WidgetCard } from './WidgetCard';
import { widgetName } from './widgetFace';

export interface WidgetGridProps {
    widgets: readonly WidgetDto[];
    page: DashboardFilters | null;
}

/** The widgets of a board in their places, only to look at: what the TV wall shows. The page has the board, which can be changed too. */
export function WidgetGrid({ widgets, page }: WidgetGridProps) {
    if (!widgets.length) return <EmptyNote Icon={SpaceDashboardOutlinedIcon} title="No dashlets yet" />;
    const cells = cellsOf(widgets);
    const places = placesOf(cells, { tab: false });
    return (
        <PicksProvider>
            <Box sx={gridSx}>
                {cells.map((cell) => {
                    const place = places.get(cell.id)!;
                    return (
                        <Box key={cell.id} sx={cellSx(place)}>
                            {cell.widgets.map((widget) => (
                                <Box key={widget.id} data-widget-cell sx={{ ...cardSx(place, widget.id), containerType: 'inline-size', containerName: 'dashlet' }}>
                                    <DashletHeadProvider head={{ name: widgetName(widget), notes: <DashletNotes widget={widget} page={page} timed onSet={null} onEdit={null} /> }}>
                                        <WidgetCard widget={widget} page={page} tab={false} />
                                    </DashletHeadProvider>
                                </Box>
                            ))}
                        </Box>
                    );
                })}
            </Box>
        </PicksProvider>
    );
}
