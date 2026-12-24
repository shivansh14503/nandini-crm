'use client';

import { useEffect, type ReactNode } from 'react';
import QueryStatsIcon from '@mui/icons-material/QueryStats';
import SyncProblemIcon from '@mui/icons-material/SyncProblem';
import { displayName } from '@/components/common/UserAvatar';
import { useAuth } from '@/context/AuthContext';
import { useScreen } from '@/hooks/queries/useDashboardScreens';
import type { DashboardDto, DashboardFilters, DashboardPeople } from '@/types/dashboard.types';
import type { ScreenDtos } from '@/types/dashboardScreens.types';
import { useBusinessToday } from '@/utils/userAvailability';
import { periodText } from '../filters/dashboardFilters';
import { failureText } from '../kit/failureText';
import { leaveFullscreen } from '../tv/tvScreen';
import { SalesWall } from './SalesWall';
import { SavedWall } from './SavedWall';
import { SupportWall } from './SupportWall';
import { TeamWall } from './TeamWall';
import { WallGhost } from './WallBody';
import { WallFrame } from './WallFrame';
import { NoteButton, WallNote } from './WallNote';
import { spanText, whoseText } from './wallWords';

export interface DashboardWallProps {
    name: string;
    /** A built-in tab hangs in its own wall layout; one the viewer set up themselves, or a saved dashboard, a screenful at a time. */
    board: DashboardDto;
    filters: DashboardFilters | null;
    people: DashboardPeople | undefined;
    onExit: () => void;
}

/** Once the wall is gone; React may take it down only to put it up again. */
const leaveFullscreenLater = () => void setTimeout(() => !document.querySelector('[data-wall]') && leaveFullscreen());

/** `Everyone · 1–22 Dec`. */
const captionOf = (...parts: string[]) => parts.filter(Boolean).join(' · ');

/**
 * A dashboard on an office screen, read from across the room in two seconds: are we fine? It covers the whole window,
 * keeps the display awake and its numbers fresh, and has nothing to press but the way out. The address keeps `tv=1`, so
 * the bookmark of a wall display opens straight into it.
 */
export function DashboardWall({ name, board, filters, people, onExit }: DashboardWallProps) {
    // The browser's own Back leads off the wall too, and the page that follows doesn't fill the display.
    useEffect(() => leaveFullscreenLater, []);
    const { user } = useAuth();
    const today = useBusinessToday();
    const whose = whoseText(filters, people, user ? displayName(user) : '');
    const tab = board.scope === 'screen' && !board.personalized ? board.id : null;
    // The period as it was picked: each dashlet works out its own days.
    if (!tab) return <SavedWall dashboard={board} name={name} caption={captionOf(whose, filters ? periodText(filters.period, today) : '')} filters={filters} onExit={onExit} />;
    const wall = { name, whose, filters, onExit };
    switch (tab) {
        case 'sales':
            return (
                <ScreenWall screen="sales" tiles={6} {...wall}>
                    {(data, stale) => <SalesWall data={data} stale={stale} />}
                </ScreenWall>
            );
        case 'support':
            return (
                <ScreenWall screen="support" tiles={6} {...wall}>
                    {(data, stale) => <SupportWall data={data} stale={stale} />}
                </ScreenWall>
            );
        case 'team':
            return (
                <ScreenWall screen="team" tiles={4} {...wall}>
                    {(data, stale) => <TeamWall data={data} stale={stale} />}
                </ScreenWall>
            );
        default:
            // Today and Renewals are lists to work through at a desk: the page offers no wall for them.
            return null;
    }
}

type WallScreen = 'sales' | 'support' | 'team';

interface ScreenWallProps<K extends WallScreen> {
    screen: K;
    name: string;
    /** Whose records. */
    whose: string;
    filters: DashboardFilters | null;
    /** How many numbers its first picture leaves room for. */
    tiles: number;
    onExit: () => void;
    children: (data: ScreenDtos[K], stale: boolean) => ReactNode;
}

/** Reads a screen for its wall, again and again, and shows what there is to show until there are numbers. */
function ScreenWall<K extends WallScreen>({ screen, name, whose, filters, tiles, onExit, children }: ScreenWallProps<K>) {
    const { data, error, isPlaceholderData, refetch } = useScreen(screen, filters);
    const days = !data ? '' : filters?.period.preset === 'all' ? 'All time' : spanText(data.period, data.day);
    return (
        <WallFrame name={name} caption={captionOf(whose, days)} down={Boolean(error && !data)} onExit={onExit}>
            {data ? (
                data.empty ? (
                    <WallNote Icon={QueryStatsIcon} title="No numbers yet" />
                ) : (
                    children(data, isPlaceholderData)
                )
            ) : error ? (
                <WallNote Icon={SyncProblemIcon} title={failureText(error, 'Couldn’t read the numbers.')}>
                    <NoteButton onClick={() => void refetch()}>Try again</NoteButton>
                </WallNote>
            ) : (
                <WallGhost tiles={tiles} />
            )}
        </WallFrame>
    );
}
