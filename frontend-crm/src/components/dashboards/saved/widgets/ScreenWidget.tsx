'use client';

import type { ReactNode } from 'react';
import type { SvgIconComponent } from '@mui/icons-material';
import { useScreen } from '@/hooks/queries/useDashboardScreens';
import type { ScreenInput } from '@/services/dashboard.service';
import type { ScreenDtos, ScreenKey } from '@/types/dashboardScreens.types';
import { FailNote, GhostCard } from '../../kit/States';
import { failureText } from '../../screens/ScreenGate';
import { QuietCard, WidgetFrame } from './WidgetFrame';

export interface ScreenWidgetProps<K extends ScreenKey> {
    /** The screen the panel is a part of. */
    screen: K;
    /** What the screen is asked for; null = not yet. */
    input: ScreenInput | null;
    /** The card's heading while there is only a note on it. */
    title: string;
    /** Rows of the shape that is shown while it is read for the first time; none = one block, for a chart. */
    rows?: number;
    Icon: SvgIconComponent;
    /** What will show here once there is something to count. */
    none: string;
    /** Whether the answer holds what the panel draws; without it the note is shown. */
    has?: (data: ScreenDtos[K]) => boolean;
    /** The panel. `stale`: its numbers are still those of the people or period picked before. */
    children: (data: ScreenDtos[K], stale: boolean) => ReactNode;
}

/** A panel of a fixed screen on a saved dashboard. All panels of a screen share its one request, with the screen itself too: they can't disagree. */
export function ScreenWidget<K extends ScreenKey>({ screen, input, title, rows, Icon, none, has, children }: ScreenWidgetProps<K>) {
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
            <WidgetFrame title={title}>
                <FailNote onRetry={() => void refetch()}>{failureText(error, 'Couldn’t read these numbers.')}</FailNote>
            </WidgetFrame>
        );
    return <GhostCard rows={rows} sx={{ minHeight: rows ? undefined : 330 }} />;
}
