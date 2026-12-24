'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import { useScreen } from '@/hooks/queries/useDashboardScreens';
import type { ScreenInput } from '@/types/dashboard.types';
import type { ScreenDtos, ScreenKey } from '@/types/dashboardScreens.types';
import { Card, QuietCard } from '../../kit/Card';
import { failureText } from '../../kit/failureText';
import { TileRow } from '../../kit/Layout';
import { FailNote, Ghost, GhostCard, GhostRows } from '../../kit/States';

/** The shape of a dashlet while it is read for the first time, as tall as what is coming. */
export type Shape =
    /** A list: how many rows, how tall each is, and what stands over and under them. */
    | { rows: number; height: number; over: number; under: number }
    /** One block: a chart, a figure. */
    | { height: number | { xs: number; md: number } }
    /** A row of tiles. */
    | { tiles: number; height: number };

function Coming({ title, shape }: { title: string; shape: Shape }) {
    if ('tiles' in shape) {
        return (
            <TileRow title={title}>
                {Array.from({ length: shape.tiles }, (_, i) => (
                    <GhostCard key={i} height={shape.height} />
                ))}
            </TileRow>
        );
    }
    return <Card title={title}>{'rows' in shape ? <GhostRows rows={shape.rows} height={shape.height} sx={{ pt: `${shape.over}px`, pb: `${shape.under}px` }} /> : <Ghost sx={{ height: shape.height }} />}</Card>;
}

export interface ScreenWidgetProps<K extends ScreenKey> {
    /** The built-in tab the panel is a part of. */
    screen: K;
    /** What the tab is asked for; null = not yet. */
    input: ScreenInput | null;
    title: string;
    shape: Shape;
    Icon: SvgIconComponent;
    /** What will show here once there is something to count. */
    none: string;
    /** Whether the answer holds what the panel draws; without it the note is shown. */
    has?: (data: ScreenDtos[K]) => boolean;
    /** The panel. `stale`: its numbers are still those of what was picked before. */
    children: (data: ScreenDtos[K], stale: boolean) => ReactNode;
}

/** A panel drawn from the answer of a built-in tab. All panels that ask the same share the one request: they can't disagree. */
export function ScreenWidget<K extends ScreenKey>({ screen, input, title, shape, Icon, none, has, children }: ScreenWidgetProps<K>) {
    const { data, error, isPlaceholderData, refetch } = useScreen(screen, input);
    if (data)
        return data.empty || (has && !has(data)) ? (
            <QuietCard title={title} Icon={Icon}>
                {none}
            </QuietCard>
        ) : (
            children(data, isPlaceholderData)
        );
    if (error)
        return (
            <Card title={title}>
                <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read these numbers.')}</FailNote>
            </Card>
        );
    return <Coming title={title} shape={shape} />;
}
