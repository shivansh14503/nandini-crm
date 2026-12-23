'use client';

import SpaceDashboardOutlinedIcon from '@mui/icons-material/SpaceDashboardOutlined';
import { Box } from '@mui/material';
import { useReducedMotion } from '@/components/common/motion/motionPreference';
import type { DashboardDto, DashboardFilters } from '@/types/dashboard.types';
import { shownBoard } from '../saved/widgetFace';
import { WidgetGrid } from '../saved/WidgetGrid';
import { useTvScale } from '../tv/tvScreen';
import { useTvPages } from '../tv/useTvPages';
import { EDGE, GAP } from './wallFit';
import { WallFrame, type WallFrameProps } from './WallFrame';
import { WallNote } from './WallNote';
import { useWallSize } from './wallSize';

export interface SavedWallProps extends Pick<WallFrameProps, 'name' | 'caption' | 'onExit'> {
    dashboard: DashboardDto;
    filters: DashboardFilters | null;
}

/** A saved dashboard on a wall: its widgets as they are, drawn larger the wider the screen is, a screenful at a time. */
export function SavedWall({ dashboard, filters, ...frame }: SavedWallProps) {
    const { widgets } = shownBoard(dashboard);
    const scale = useTvScale();
    const { form, zoom } = useWallSize();
    const { x, bottom } = EDGE[form];
    const { attach, count, index, step } = useTvPages(!useReducedMotion());
    return (
        <WallFrame {...frame} pages={{ count, index, step }}>
            {widgets.length === 0 ? (
                <WallNote Icon={SpaceDashboardOutlinedIcon} title="No dashlets yet" />
            ) : (
                <Box
                    ref={attach}
                    tabIndex={-1}
                    sx={{
                        flex: 1,
                        minHeight: 0,
                        overflow: 'hidden auto',
                        outline: 'none',
                        // Each screenful starts on a row of widgets.
                        scrollSnapType: 'y proximity',
                        '& [data-widget-cell]': { scrollSnapAlign: 'start', scrollMarginTop: `${GAP}px` },
                        // The pages turn by themselves: a bar at the side would only say where, as the dots do.
                        scrollbarWidth: 'none',
                        '&::-webkit-scrollbar': { display: 'none' },
                    }}
                    // In line with the head, whatever scale the widgets have.
                    style={{ paddingInline: x * zoom }}
                >
                    {/* Nobody presses anything on a wall, and no key ends up in a widget: the buttons that say nothing by themselves are left out. */}
                    <Box inert sx={{ '& [data-press]': { display: 'none' } }} style={{ zoom: scale, paddingTop: (GAP * zoom) / scale, paddingBottom: (bottom * zoom) / scale }}>
                        <WidgetGrid widgets={widgets} page={filters} />
                    </Box>
                </Box>
            )}
        </WallFrame>
    );
}
