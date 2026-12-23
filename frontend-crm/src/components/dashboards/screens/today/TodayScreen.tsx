'use client';

import { useState } from 'react';
import Link from 'next/link';
import AssignmentLateOutlinedIcon from '@mui/icons-material/AssignmentLateOutlined';
import AutorenewOutlinedIcon from '@mui/icons-material/AutorenewOutlined';
import ConfirmationNumberOutlinedIcon from '@mui/icons-material/ConfirmationNumberOutlined';
import EventOutlinedIcon from '@mui/icons-material/EventOutlined';
import FactCheckOutlinedIcon from '@mui/icons-material/FactCheckOutlined';
import WbSunnyOutlinedIcon from '@mui/icons-material/WbSunnyOutlined';
import { Box, Button } from '@mui/material';
import { primaryButtonSx } from '@/components/settings/form-customization/builderUi';
import { ROUTES } from '@/config/constants';
import { usePermissions } from '@/hooks/usePermissions';
import type { QueueRowDto, TodayScreenDto } from '@/types/dashboardScreens.types';
import { GAP, TileRow } from '../../kit/Layout';
import { EmptyNote, GhostCard } from '../../kit/States';
import { TickBar } from '../../kit/TickBar';
import { StatTile, type StatTileProps } from '../../kit/Tiles';
import { standingOf } from '../../records/standing';
import { useNow } from '../../records/useNow';
import { ScreenGate, type ScreenProps } from '../ScreenGate';
import { NextUpPanel, nextUp } from './NextUpPanel';
import { OwnGoalsPanel } from './OwnGoalsPanel';
import { QueuePanel } from './QueuePanel';
import type { QueuePart } from './todayQueue';
import { WeekPanel } from './WeekPanel';

/**
 * Today: what needs me?
 *
 * Layout: list and detail. Tiles that narrow the one list of the day beside what comes next, the viewer's own goals and
 * the week ahead. Always the viewer's own work, whoever the other dashboards are narrowed to.
 */
export function TodayScreen({ filters }: ScreenProps) {
    return (
        // The server only ever answers for the viewer; asking without people and period keeps one answer for every pick.
        <ScreenGate screen="today" input={filters && {}} ghost={<TodayGhost />} empty={<NothingYet />}>
            {(data, stale) => <Today data={data} stale={stale} />}
        </ScreenGate>
    );
}

function Today({ data, stale }: { data: TodayScreenDto; stale: boolean }) {
    const [part, setPart] = useState<QueuePart | null>(null);
    const now = useNow();
    const { late, today, tickets, approvals, renewals, queue, day } = data;
    /** How long the first row that `holds` has been late or waiting: rows of a kind come the longest first. */
    const oldest = (holds: (row: QueueRowDto) => boolean) => {
        const first = queue.find(holds);
        const standing = first && standingOf(first, now, day);
        return standing ? `oldest ${standing.text.replace(' late', '')}` : undefined;
    };
    const tiles: (Omit<StatTileProps, 'onPress' | 'pressed'> & { part: QueuePart })[] = [
        { part: 'late', label: 'Late', Icon: AssignmentLateOutlinedIcon, value: late, tone: late ? 'bad' : undefined, note: oldest((row) => row.group === 'late') ?? 'none late', tip: 'Activities and follow-ups due before today, and tickets past their deadline' },
        {
            part: 'today',
            label: 'Today',
            Icon: EventOutlinedIcon,
            value: today.total ? `${today.done} / ${today.total}` : 0,
            ...(today.total ? { children: <TickBar share={today.done / today.total} height={17} /> } : { note: 'nothing planned' }),
            tip: 'Done, of what your calendar holds for today',
        },
        ...(tickets ? [{ part: 'tickets' as const, label: 'Tickets', Icon: ConfirmationNumberOutlinedIcon, value: tickets.open, note: tickets.late ? `${tickets.late} late` : 'none late', tip: 'Open tickets assigned to you' }] : []),
        ...(approvals !== null ? [{ part: 'approvals' as const, label: 'Approvals', Icon: FactCheckOutlinedIcon, value: approvals, note: oldest((row) => row.module === 'approvals') ?? 'none waiting', tip: 'Requests that wait for your decision' }] : []),
        ...(renewals !== null ? [{ part: 'renewals' as const, label: 'Renewals', Icon: AutorenewOutlinedIcon, value: renewals, note: 'in 30 days', tip: 'Your contracts that end in the next 30 days' }] : []),
    ];
    const next = nextUp(data, now) !== null;
    const goals = data.goals.length > 0;
    return (
        <>
            <TileRow count={tiles.length} label="My day">
                {tiles.map(({ part: of, ...tile }) => (
                    <StatTile key={of} {...tile} pressed={part === of} onPress={() => setPart(part === of ? null : of)} />
                ))}
            </TileRow>
            <Box
                sx={{
                    display: 'grid',
                    gap: GAP,
                    alignItems: 'start',
                    gridTemplateColumns: { xs: 'minmax(0, 1fr)', md: 'repeat(2, minmax(0, 1fr))', lg: 'minmax(0, 8fr) minmax(0, 4fr)' },
                    // On a phone what comes next is the first thing to see; the list can be long.
                    gridTemplateAreas: {
                        xs: `${next ? '"next" ' : ''}"queue" ${goals ? '"goals" ' : ''}"week"`,
                        md: `${next ? '"next next" ' : ''}"queue queue" ${goals ? '"goals week"' : '"week week"'}`,
                        lg: `${next ? '"queue next" ' : ''}${goals ? '"queue goals" ' : ''}"queue week"`,
                    },
                    gridTemplateRows: { lg: `${next ? 'auto ' : ''}${goals ? 'auto ' : ''}1fr` },
                }}
            >
                <QueuePanel data={data} stale={stale} title="To do" part={part} onClear={() => setPart(null)} sx={{ gridArea: 'queue' }} />
                {next && <NextUpPanel data={data} stale={stale} sx={{ gridArea: 'next' }} />}
                {goals && <OwnGoalsPanel data={data} stale={stale} sx={{ gridArea: 'goals' }} />}
                <WeekPanel data={data} stale={stale} sx={{ gridArea: 'week' }} />
            </Box>
        </>
    );
}

const TodayGhost = () => (
    <>
        <TileRow count={4} label="Loading">
            {[0, 1, 2, 3].map((i) => (
                <GhostCard key={i} height={116} />
            ))}
        </TileRow>
        <Box sx={{ display: 'grid', gap: GAP, alignItems: 'start', gridTemplateColumns: { xs: 'minmax(0, 1fr)', lg: 'minmax(0, 8fr) minmax(0, 4fr)' } }}>
            <GhostCard height={600} rows={9} />
            <Box sx={{ display: 'grid', gap: GAP }}>
                <GhostCard height={150} />
                <GhostCard height={210} />
                <GhostCard height={200} />
            </Box>
        </Box>
    </>
);

function NothingYet() {
    const { can } = usePermissions();
    return (
        <EmptyNote Icon={WbSunnyOutlinedIcon} title="Your calls and meetings of the day, what is late, and what waits for you">
            {can('activities', 'create') && (
                <Button component={Link} href={ROUTES.ACTIVITY_NEW} variant="contained" sx={{ ...primaryButtonSx, minHeight: 36 }}>
                    Plan an activity
                </Button>
            )}
        </EmptyNote>
    );
}
